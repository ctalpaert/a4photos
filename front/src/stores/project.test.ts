import { IDBFactory } from "fake-indexeddb";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MAX_TRAY_PHOTOS } from "@/editor/constants";
import { DocumentPdfError } from "@/editor/export/document-pdf";
import { PageRenderError } from "@/editor/export/page-render";
import { PROJECT_LIMITS } from "@/editor/project-schema";
import type { Asset, Page, PhotoItem, TextItem } from "@/editor/types";
import { abortError } from "@/services/abort";
import { createAutosaveDb } from "@/services/autosave-db";
import type {
  AutosaveDb,
  AutosaveDocument,
  AutosaveResult
} from "@/services/autosave-db";
import { DocumentOutputError } from "@/services/document-output";
import type {
  DocumentOutput,
  PrintSheet,
  PrintStart
} from "@/services/document-output";
import { PdfWriterError } from "@/services/pdf-writer";
import type { PhotoSource } from "@/services/photo-sources";
import {
  projectArchiveBlob,
  readProjectArchive,
  writeProjectArchive
} from "@/services/project-archive";
import { ProjectFileError } from "@/services/project-files";
import type {
  ProjectFileRef,
  ProjectFiles,
  ProjectFileSource
} from "@/services/project-files";

import { useAssetStore } from "./assets";
import { useDocumentStore } from "./document";
import { useEditorUiStore } from "./editor-ui";
import { useLibraryStore } from "./library";
import { defineProjectStore } from "./project";
import type { PdfAssets, ProjectProgress, ProjectServices } from "./project";
import { useViewStore } from "./view";

// The package only resolves in the Capacitor project; the file service that
// imports it is never called here.
vi.mock("@capacitor/core", () => ({
  Capacitor: {
    getPlatform: () => "web",
    convertFileSrc: (path: string) => path
  },
  registerPlugin: () => ({})
}));

// The stores are the real ones, as are the archive and the autosave storage
// (over fake-indexeddb); only the decoding of images, which node has not,
// and the file dialogs are faked.

/** Quiet time before an autosave, shortened; the tests wait in real time. */
const DELAY_MS = 15;

class FakeBitmap {
  closed = false;

  constructor(
    readonly width: number,
    readonly height: number
  ) {
    bitmaps.push(this);
  }

  close(): void {
    this.closed = true;
  }
}

let bitmaps: FakeBitmap[];
let revoked: string[];
let urls: number;
/** Decodes of an image, by its name, that fail before one succeeds. */
let decodeFailures: Map<string, number>;
/** The size an image is decoded at instead of the one its bytes say. */
let decodedSizes: Map<string, { width: number; height: number }>;
let decodeGate: Promise<void> | null;
let decodes: string[];

function wait(ms = 0): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/** The bytes of a fake image say its size and its name: "640x480:name". */
function image(name: string, width = 640, height = 480): Blob {
  return new Blob([`${width}x${height}:${name}`], { type: "image/png" });
}

async function fakeCreateImageBitmap(
  source: Blob | FakeBitmap,
  options?: ImageBitmapOptions
): Promise<FakeBitmap> {
  await wait();
  if (source instanceof FakeBitmap) {
    return new FakeBitmap(
      options?.resizeWidth ?? source.width,
      options?.resizeHeight ?? source.height
    );
  }
  const match = /^(\d+)x(\d+):(.*)$/.exec(await source.text());
  if (!match) throw new Error("not an image");
  const name = match[3] ?? "";
  decodes.push(name);
  if (decodeGate) await decodeGate;
  const failures = decodeFailures.get(name) ?? 0;
  if (failures > 0) {
    decodeFailures.set(name, failures - 1);
    throw new Error("cannot decode");
  }
  const size = decodedSizes.get(name);
  return new FakeBitmap(
    size?.width ?? Number(match[1]),
    size?.height ?? Number(match[2])
  );
}

function fakeCanvas(): Record<string, unknown> {
  return {
    width: 0,
    height: 0,
    getContext: () => ({ fillRect() {}, drawImage() {} }),
    toBlob(callback: (blob: Blob | null) => void) {
      setTimeout(() => callback(new Blob(["thumbnail"])), 0);
    }
  };
}

function openBitmaps(): number {
  return bitmaps.filter(bitmap => !bitmap.closed).length;
}

// --- The storage, with a record of what was asked of it -----------------

type DbCall =
  | { op: "putAsset"; id: string }
  | { op: "deleteAssets"; ids: string[] }
  | { op: "putDocument"; document: AutosaveDocument }
  | { op: "replaceAll"; document: AutosaveDocument; ids: string[] }
  | { op: "clear" };

interface RecordingDb extends AutosaveDb {
  calls: DbCall[];
  /** Calls on their way at the same time, at most. */
  mostAtOnce: number;
  /** Every write from now on ends with this instead of being made. */
  failWith: AutosaveResult | null;
  /** The next replaceAll waits for this. */
  holdReplace: Promise<void> | null;
  persistenceAsked: number;
}

function recordingDb(factory: IDBFactory): RecordingDb {
  const real = createAutosaveDb({ factory });
  let running = 0;
  async function run(
    call: DbCall,
    write: () => Promise<AutosaveResult>
  ): Promise<AutosaveResult> {
    db.calls.push(call);
    running++;
    db.mostAtOnce = Math.max(db.mostAtOnce, running);
    try {
      if (call.op === "replaceAll" && db.holdReplace) {
        const held = db.holdReplace;
        db.holdReplace = null;
        await held;
      }
      return db.failWith ?? (await write());
    } finally {
      running--;
    }
  }
  const db: RecordingDb = {
    calls: [],
    mostAtOnce: 0,
    failWith: null,
    holdReplace: null,
    persistenceAsked: 0,
    load: () => real.load(),
    putAsset: asset =>
      run({ op: "putAsset", id: asset.id }, () => real.putAsset(asset)),
    deleteAssets: ids =>
      run({ op: "deleteAssets", ids: [...ids] }, () => real.deleteAssets(ids)),
    putDocument: document =>
      run({ op: "putDocument", document }, () => real.putDocument(document)),
    replaceAll: (document, assets) =>
      run(
        { op: "replaceAll", document, ids: assets.map(asset => asset.id) },
        () => real.replaceAll(document, assets)
      ),
    clear: () => run({ op: "clear" }, () => real.clear()),
    requestPersistence() {
      db.persistenceAsked++;
      return Promise.resolve(true);
    }
  };
  return db;
}

// --- The files ------------------------------------------------------------

interface FakeFiles extends ProjectFiles {
  canOverwrite: boolean;
  disk: Map<string, Blob>;
  calls: string[];
  /** The file the next "open" dialog gives; null: the user backs out. */
  pick: string | null;
  /** The file the next "save" dialog gives; null: the user backs out. */
  target: string | null;
  /** What the next call rejects with. */
  failNext: unknown;
  /** The next dialog stays open until this settles. */
  dialog: Promise<void> | null;
  suggested: string[];
}

function refOf(uri: string): ProjectFileRef {
  return { kind: "android", uri };
}

function uriOf(ref: ProjectFileRef | null): string | null {
  return ref?.kind === "android" ? ref.uri : null;
}

function fakeFiles(): FakeFiles {
  function fail(): void {
    const error = files.failNext;
    files.failNext = null;
    if (error) throw error;
  }
  async function write(
    uri: string,
    source: ProjectFileSource,
    signal?: AbortSignal
  ): Promise<void> {
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    for await (const chunk of source(signal)) {
      if (signal?.aborted) throw abortError();
      chunks.push(new Uint8Array(chunk));
    }
    // A failed write leaves the file as it was.
    fail();
    files.disk.set(uri, new Blob(chunks));
  }
  const files: FakeFiles = {
    canOverwrite: true,
    disk: new Map(),
    calls: [],
    pick: null,
    target: null,
    failNext: null,
    dialog: null,
    suggested: [],
    async pickAndRead(options) {
      files.calls.push(
        options?.incoming === true ? "pickAndRead:incoming" : "pickAndRead"
      );
      const dialog = files.dialog;
      files.dialog = null;
      if (dialog) await dialog;
      if (options?.signal?.aborted) throw abortError();
      fail();
      const uri = files.pick;
      if (uri === null) return null;
      const blob = files.disk.get(uri);
      if (!blob) throw new ProjectFileError("read-failed");
      return {
        ref: files.canOverwrite ? refOf(uri) : null,
        name: uri,
        blob
      };
    },
    async saveAs(source, suggestedName, options) {
      files.calls.push("saveAs");
      files.suggested.push(suggestedName);
      const dialog = files.dialog;
      files.dialog = null;
      if (dialog) await dialog;
      const uri = files.target;
      if (uri === null) return null;
      await write(uri, source, options?.signal);
      return { ref: files.canOverwrite ? refOf(uri) : null, name: uri };
    },
    async saveTo(ref, source, options) {
      const uri = uriOf(ref) ?? "";
      files.calls.push(`saveTo ${uri}`);
      if (!files.disk.has(uri)) throw new ProjectFileError("permission-lost");
      await write(uri, source, options?.signal);
      return { ref, name: uri };
    },
    forget(ref) {
      files.calls.push(`forget ${uriOf(ref) ?? ""}`);
      return Promise.resolve();
    }
  };
  return files;
}

// --- The PDF and where it goes --------------------------------------------

/** A stand-in for the PDF: one chunk of text per page, "[portrait:photo+text]". */
interface FakePdf {
  run: ProjectServices["pdf"];
  /** What each PDF was asked with. */
  calls: {
    pages: readonly Page[];
    assets: PdfAssets;
    title: string | undefined;
    creationDate: Date | undefined;
    portraitSheets: boolean | undefined;
  }[];
  /** The render of a page (from 1) waits for this. */
  gates: Map<number, Promise<void>>;
  /** The render of a page (from 1) fails with this. */
  failures: Map<number, unknown>;
  /** The progress of the store as each page starts, then as each is given. */
  seen: (ProjectProgress | null)[];
  /** Set by start(): reads the progress of the store. */
  progress: () => ProjectProgress | null;
}

function fakePdf(): FakePdf {
  const pdf: FakePdf = {
    calls: [],
    gates: new Map(),
    failures: new Map(),
    seen: [],
    progress: () => null,
    run: (pages, assets, options) => {
      pdf.calls.push({
        pages,
        assets,
        title: options.title,
        creationDate: options.creationDate,
        portraitSheets: options.portraitSheets
      });
      return (async function* () {
        for (const [index, page] of pages.entries()) {
          options.onPage?.(index + 1, pages.length);
          pdf.seen.push(pdf.progress());
          await wait();
          await pdf.gates.get(index + 1);
          if (options.signal?.aborted) throw abortError();
          if (pdf.failures.has(index + 1)) throw pdf.failures.get(index + 1);
          yield new TextEncoder().encode(`[${shape([page])[0] ?? ""}]`);
        }
      })();
    }
  };
  return pdf;
}

interface FakeOutput extends DocumentOutput {
  calls: string[];
  /** The name the "save" dialog gives; null: the user backs out. */
  target: string | null;
  downloaded: boolean;
  /** How the print starts. */
  printStart: PrintStart;
  /** What the print says of its paper: null as a browser, by default. */
  sheet: PrintSheet | null;
  /** The orientations printSheet was asked about. */
  sheetAsked: (readonly string[])[];
  /** The sheet each print was started with. */
  printedOn: (PrintSheet | null | undefined)[];
  /** The next dialog stays open until this settles. */
  dialog: Promise<void> | null;
  /** What the next call rejects with, before the PDF is asked for. */
  failNext: unknown;
  /** What the next call rejects with, once the whole PDF was taken. */
  failAfter: unknown;
  /** The PDFs that were taken whole. */
  written: string[];
  /** The progress of the store once the last page was taken. */
  finishing: (ProjectProgress | null)[];
  signals: (AbortSignal | undefined)[];
  progress: () => ProjectProgress | null;
}

function fakeOutput(): FakeOutput {
  async function take(
    source: ProjectFileSource,
    signal: AbortSignal | undefined
  ): Promise<void> {
    output.signals.push(signal);
    const dialog = output.dialog;
    output.dialog = null;
    if (dialog) await dialog;
    if (signal?.aborted) throw abortError();
    const early = output.failNext;
    output.failNext = null;
    if (early) throw early;
    let text = "";
    for await (const chunk of source(signal)) {
      if (signal?.aborted) throw abortError();
      text += new TextDecoder().decode(chunk);
    }
    output.finishing.push(output.progress());
    const late = output.failAfter;
    output.failAfter = null;
    if (late) throw late;
    output.written.push(text);
  }
  const output: FakeOutput = {
    calls: [],
    target: "out.pdf",
    downloaded: false,
    printStart: { kind: "started" },
    sheet: null,
    sheetAsked: [],
    printedOn: [],
    dialog: null,
    failNext: null,
    failAfter: null,
    written: [],
    finishing: [],
    signals: [],
    progress: () => null,
    async savePdf(source, suggestedName, options) {
      output.calls.push(`savePdf ${suggestedName}`);
      if (output.target === null) {
        const dialog = output.dialog;
        output.dialog = null;
        if (dialog) await dialog;
        return null;
      }
      await take(source, options?.signal);
      return { name: output.target, downloaded: output.downloaded };
    },
    printSheet(orientations) {
      output.sheetAsked.push([...orientations]);
      return output.sheet;
    },
    async print(source, options) {
      output.calls.push(`print ${options.jobName} (${options.pageCount})`);
      output.printedOn.push(options.sheet);
      await take(source, options.signal);
      return output.printStart;
    }
  };
  return output;
}

// --- One run of the app ---------------------------------------------------

interface App {
  project: ReturnType<ReturnType<typeof defineProjectStore>>;
  documentStore: ReturnType<typeof useDocumentStore>;
  assets: ReturnType<typeof useAssetStore>;
  library: ReturnType<typeof useLibraryStore>;
  ui: ReturnType<typeof useEditorUiStore>;
  view: ReturnType<typeof useViewStore>;
  db: RecordingDb;
  files: FakeFiles;
  output: FakeOutput;
  pdf: FakePdf;
  services: ProjectServices;
}

let factory: IDBFactory;
let files: FakeFiles;

/** Starts the app over the storage and the files of the test. */
function start(overrides: Partial<ProjectServices> = {}): App {
  setActivePinia(createPinia());
  const db = recordingDb(factory);
  const output = fakeOutput();
  const pdf = fakePdf();
  const services: ProjectServices = {
    files,
    db,
    output,
    pdf: pdf.run,
    readArchive: readProjectArchive,
    writeArchive: writeProjectArchive,
    now: () => new Date(2026, 11, 27, 10, 0, 0).getTime(),
    autosaveDelayMs: DELAY_MS,
    ...overrides
  };
  const project = defineProjectStore(services)();
  output.progress = () => project.progress;
  pdf.progress = () => project.progress;
  return {
    project,
    documentStore: useDocumentStore(),
    assets: useAssetStore(),
    library: useLibraryStore(),
    ui: useEditorUiStore(),
    view: useViewStore(),
    db,
    files,
    output,
    pdf,
    services
  };
}

async function started(overrides: Partial<ProjectServices> = {}): Promise<App> {
  const app = start(overrides);
  await app.project.restore();
  await app.project.flush();
  return app;
}

/** Lets the autosave of what was just done reach the storage. */
async function autosaved(app: App): Promise<void> {
  await wait(DELAY_MS * 3);
  await app.project.flush();
}

function sourceOf(...blobs: Blob[]): PhotoSource {
  return {
    id: "device",
    pick: () =>
      Promise.resolve(
        blobs.map((blob, index) => ({
          name: `photo-${index}.png`,
          load: () => Promise.resolve(blob)
        }))
      )
  };
}

/** Imports photos into the tray and returns their assets, in order. */
async function importPhotos(app: App, ...names: string[]): Promise<Asset[]> {
  const before = new Set(app.assets.assets.map(asset => asset.id));
  // Two at least: a single photo would go onto the page.
  const blobs = names.map(name => image(name));
  if (blobs.length === 1) blobs.push(image(`${names[0] ?? ""}-spare`));
  await app.library.importFrom(sourceOf(...blobs));
  const added = app.assets.assets.filter(asset => !before.has(asset.id));
  if (names.length === 1) {
    const spare = added.pop();
    if (spare) app.library.remove(spare.id);
  }
  return added;
}

/**
 * Three pages of mixed orientations: a photo and a text on the first, a
 * photo on the second (shown), nothing on the third; "tray" is on no page.
 */
async function threePages(app: App): Promise<{
  a: Asset;
  b: Asset;
  tray: Asset;
}> {
  const [a, b, tray] = await importPhotos(app, "a", "b", "tray");
  if (!a || !b || !tray) throw new Error("the photos were not imported");
  app.library.place(a.id);
  app.documentStore.addText("Hello");
  app.documentStore.addPage("landscape");
  app.library.place(b.id);
  app.documentStore.addPage("portrait");
  app.documentStore.goToPage(1);
  return { a, b, tray };
}

function shape(pages: readonly Page[]): string[] {
  return pages.map(
    page => `${page.orientation}:${page.items.map(item => item.type).join("+")}`
  );
}

function trayNames(app: App): Promise<string[]> {
  return Promise.all(
    app.library.photos.map(async photo =>
      (await photo.asset.blob.text()).replace(/^.*:/, "")
    )
  );
}

async function storedState(app: App): Promise<{
  document: AutosaveDocument | null;
  assetIds: string[];
}> {
  await app.project.flush();
  const loaded = await createAutosaveDb({ factory }).load();
  if (!loaded.ok) throw new Error(`storage: ${loaded.reason}`);
  return {
    document: loaded.value?.document ?? null,
    assetIds: (loaded.value?.assets ?? []).map(asset => asset.id).sort()
  };
}

function ids(assets: readonly Asset[]): string[] {
  return assets.map(asset => asset.id).sort();
}

/** What a failed open or a refused action must leave untouched. */
function state(app: App): unknown {
  return {
    pages: JSON.stringify(app.documentStore.pages),
    page: app.documentStore.currentPageIndex,
    canUndo: app.documentStore.canUndo,
    assets: app.assets.assets.map(asset => asset.id),
    thumbnails: app.library.photos.map(photo => photo.thumbnailUrl),
    fileName: app.project.fileName,
    file: uriOf(app.project.fileRef),
    dirty: app.project.dirty
  };
}

beforeEach(() => {
  bitmaps = [];
  revoked = [];
  urls = 0;
  decodeFailures = new Map();
  decodedSizes = new Map();
  decodeGate = null;
  decodes = [];
  factory = new IDBFactory();
  files = fakeFiles();
  vi.stubGlobal("createImageBitmap", fakeCreateImageBitmap);
  vi.stubGlobal("document", { createElement: fakeCanvas, activeElement: null });
  vi.stubGlobal("HTMLElement", class {});
  vi.spyOn(URL, "createObjectURL").mockImplementation(
    () => `blob:test/${++urls}`
  );
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(url => {
    revoked.push(url);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("at the start", () => {
  it("is busy restoring, with the library locked, until the restore is over", async () => {
    const app = start();

    expect(app.project.ready).toBe(false);
    expect(app.project.busy).toBe(true);
    expect(app.project.progress).toEqual({
      activity: "restoring",
      done: 0,
      total: 0
    });
    expect(app.project.canReplace).toBe(false);
    expect(app.library.busy).toBe(true);
    expect(app.project.restored).toBeNull();
    // Nothing can be done to a document that is about to be replaced.
    expect(await app.project.open()).toEqual({ kind: "busy" });
    expect(await app.project.save()).toEqual({ kind: "busy" });
    expect(await app.project.newDocument()).toBe(false);
    const report = await app.library.importFrom(sourceOf(image("early")));
    expect(report.cancelled).toBe(true);
    expect(app.files.calls).toEqual([]);

    expect(await app.project.restore()).toEqual({ kind: "empty" });
    expect(app.project.ready).toBe(true);
    expect(app.project.restored).toEqual({ kind: "empty" });
    expect(app.project.busy).toBe(false);
    expect(app.project.progress).toBeNull();
    expect(app.project.canReplace).toBe(true);
    expect(app.library.busy).toBe(false);
    expect(app.project.dirty).toBe(false);
    expect(app.project.fileName).toBeNull();
    expect(app.db.persistenceAsked).toBe(1);
  });

  it("writes nothing to the autosave before the restore is over", async () => {
    const first = await started();
    await threePages(first);
    await autosaved(first);
    const before = await storedState(first);

    const app = start();
    // The empty document of the start must not take the place of the work.
    app.documentStore.addText("too early");
    await wait(DELAY_MS * 3);
    await app.project.flush();
    expect(app.db.calls).toEqual([]);
    expect(await storedState(first)).toEqual(before);
  });

  it("gives the same answer when asked to restore twice", async () => {
    const app = start();
    const load = vi.spyOn(app.db, "load");
    const [first, second] = await Promise.all([
      app.project.restore(),
      app.project.restore()
    ]);
    expect(second).toBe(first);
    expect(await app.project.restore()).toBe(first);
    expect(load).toHaveBeenCalledTimes(1);
    expect(app.db.persistenceAsked).toBe(1);
  });

  it("starts a record at once, so that a first photo is never an unknown one", async () => {
    const app = await started();
    expect(app.db.calls.map(call => call.op)).toEqual(["replaceAll"]);
    expect((await storedState(app)).document).toMatchObject({
      version: 1,
      tray: [],
      file: null,
      dirty: false
    });
  });
});

describe("autosave", () => {
  it("writes an image when it comes in, before the document that names it", async () => {
    const app = await started();
    app.db.calls = [];
    const [a, b] = await importPhotos(app, "a", "b");
    // At once: no quiet time is waited for an image.
    expect(app.db.calls.slice(0, 2)).toEqual([
      { op: "putAsset", id: a?.id },
      { op: "putAsset", id: b?.id }
    ]);
    await autosaved(app);

    const ops = app.db.calls.map(call => call.op);
    expect(ops).toEqual(["putAsset", "putAsset", "putDocument"]);
    const stored = await storedState(app);
    expect(stored.assetIds).toEqual(ids([a, b] as Asset[]));
    expect(stored.document?.tray).toEqual([a?.id, b?.id]);
    expect(stored.document?.dirty).toBe(true);
  });

  it("waits for a quiet moment, and writes one record for many changes", async () => {
    const app = await started();
    app.db.calls = [];
    const id = app.documentStore.addText("one");
    app.documentStore.updateItem(id, { x: 20 });
    app.documentStore.updateItem(id, { x: 30 });
    await wait();
    expect(app.db.calls).toEqual([]);
    await wait(DELAY_MS * 3);

    expect(app.db.calls.map(call => call.op)).toEqual(["putDocument"]);
    const stored = await storedState(app);
    expect(stored.document?.pages[0]?.items[0]).toMatchObject({ x: 30 });
  });

  it("writes at once when flushed, and nothing when nothing changed", async () => {
    const app = await started();
    app.db.calls = [];
    app.documentStore.addText("going to the background");
    await app.project.flush();
    expect(app.db.calls.map(call => call.op)).toEqual(["putDocument"]);

    await app.project.flush();
    await wait(DELAY_MS * 3);
    expect(app.db.calls).toHaveLength(1);
  });

  it("keeps a gesture in progress and the page shown", async () => {
    const app = await started();
    const id = app.documentStore.addText("moved");
    app.documentStore.addPage("landscape");
    app.documentStore.goToPage(0);
    await autosaved(app);
    app.documentStore.updateItem(id, { x: 77 }, { transient: true });
    await app.project.flush();

    const stored = await storedState(app);
    expect(stored.document?.pages[0]?.items[0]).toMatchObject({ x: 77 });
    expect(stored.document?.currentPageIndex).toBe(0);
    expect(shape(stored.document?.pages ?? [])).toEqual([
      "portrait:text",
      "landscape:"
    ]);
  });

  it("writes the page shown when only that changed", async () => {
    const app = await started();
    app.documentStore.addPage();
    await autosaved(app);
    app.db.calls = [];
    app.documentStore.goToPage(0);
    await autosaved(app);

    expect(app.db.calls.map(call => call.op)).toEqual(["putDocument"]);
    expect((await storedState(app)).document?.currentPageIndex).toBe(0);
  });

  it("deletes the image of a photo that is gone for good, and keeps one undo can bring back", async () => {
    const app = await started();
    const [a, b] = await importPhotos(app, "a", "b");
    if (!a || !b) throw new Error("no photos");
    const item = app.library.place(a.id) ?? "";
    app.documentStore.removeItem(item);
    // Undo can put the photo back on the page: its image is kept.
    expect(app.library.remove(a.id)).toBe(true);
    expect(app.library.remove(b.id)).toBe(true);
    await autosaved(app);

    const stored = await storedState(app);
    expect(stored.assetIds).toEqual([a.id]);
    expect(stored.document?.tray).toEqual([]);
    expect(stored.document?.hidden).toEqual([a.id]);
    expect(app.db.calls).toContainEqual({ op: "deleteAssets", ids: [b.id] });
  });

  it("tells of a failure once and lets the editing go on", async () => {
    const app = await started();
    expect(app.project.storedWorkUnread).toBe(false);
    app.db.failWith = { ok: false, reason: "quota" };
    const [a] = await importPhotos(app, "a", "b");
    await autosaved(app);
    expect(app.project.autosaveFailure).toBe("quota");

    app.db.failWith = { ok: false, reason: "failed" };
    app.library.place(a?.id ?? "");
    await autosaved(app);
    expect(app.project.autosaveFailure).toBe("quota");
    expect(app.documentStore.currentPage.items).toHaveLength(1);
    expect(app.library.photos).toHaveLength(2);
  });

  it("survives a storage that throws", async () => {
    const app = await started();
    app.db.putDocument = () => Promise.reject(new Error("broken"));
    app.documentStore.addText("still editing");
    await autosaved(app);
    expect(app.project.autosaveFailure).toBe("failed");
  });

  it("never has two writes on their way at once", async () => {
    const app = await started();
    await threePages(app);
    void app.project.flush();
    app.documentStore.addText("more");
    void app.project.flush();
    await autosaved(app);
    expect(app.db.mostAtOnce).toBe(1);
  });
});

describe("save", () => {
  it("asks where the first time, and writes back to the same file after", async () => {
    const app = await started();
    await threePages(app);
    expect(app.project.dirty).toBe(true);
    app.files.target = "album.a4p";

    expect(await app.project.save()).toEqual({
      kind: "saved",
      name: "album.a4p",
      downloaded: false
    });
    expect(app.files.suggested).toEqual(["A4 Photos 2026-12-27.a4p"]);
    expect(app.project.fileName).toBe("album.a4p");
    expect(uriOf(app.project.fileRef)).toBe("album.a4p");
    expect(app.project.dirty).toBe(false);
    expect(app.project.busy).toBe(false);

    app.documentStore.addText("again");
    expect(app.project.dirty).toBe(true);
    // No dialog can answer: the file is known.
    app.files.target = null;
    expect(await app.project.save()).toMatchObject({ kind: "saved" });
    expect(app.files.calls).toEqual(["saveAs", "saveTo album.a4p"]);
    expect(app.project.dirty).toBe(false);
  });

  it("keeps the name it had when the file service cannot tell one", async () => {
    const app = await started();
    app.files.target = "album.a4p";
    await app.project.save();
    const saveTo = app.files.saveTo.bind(app.files);
    app.files.saveTo = async (ref, source, options) => ({
      ...(await saveTo(ref, source, options)),
      name: ""
    });

    app.documentStore.addText("again");
    expect(await app.project.save()).toMatchObject({
      kind: "saved",
      name: "album.a4p"
    });
    expect(app.project.fileName).toBe("album.a4p");
  });

  it("writes every page, the tray and the page shown", async () => {
    const app = await started();
    const { a, b, tray } = await threePages(app);
    app.files.target = "album.a4p";
    await app.project.save();

    const file = app.files.disk.get("album.a4p");
    if (!file) throw new Error("nothing was written");
    const content = await readProjectArchive(file);
    expect(shape(content.pages)).toEqual([
      "portrait:photo+text",
      "landscape:photo",
      "portrait:"
    ]);
    expect(content.pages).toEqual(app.documentStore.toProject().pages);
    expect(content.currentPageIndex).toBe(1);
    expect(content.assets.map(asset => asset.id)).toEqual([
      a.id,
      b.id,
      tray.id
    ]);
    expect(await content.assets[2]?.blob.text()).toBe("640x480:tray");
  });

  it("leaves out a photo removed from the tray that undo could bring back", async () => {
    const app = await started();
    const [a, b] = await importPhotos(app, "a", "b");
    if (!a || !b) throw new Error("no photos");
    app.documentStore.removeItem(app.library.place(a.id) ?? "");
    app.library.remove(a.id);
    app.files.target = "album.a4p";
    await app.project.save();

    const file = app.files.disk.get("album.a4p");
    if (!file) throw new Error("nothing was written");
    const content = await readProjectArchive(file);
    expect(content.assets.map(asset => asset.id)).toEqual([b.id]);
  });

  it("includes a gesture in progress and ends what is being edited", async () => {
    const app = await started();
    const [a] = await importPhotos(app, "a", "b");
    const item = app.library.place(a?.id ?? "") ?? "";
    app.ui.startCrop(item);
    const settle = vi.spyOn(app.ui, "settleEdits");
    app.documentStore.updateItem(item, { x: 33 }, { transient: true });
    app.files.target = "album.a4p";
    await app.project.save();

    expect(settle).toHaveBeenCalled();
    expect(app.ui.cropItemId).toBeNull();
    const file = app.files.disk.get("album.a4p");
    if (!file) throw new Error("nothing was written");
    const content = await readProjectArchive(file);
    expect(content.pages[0]?.items[0]).toMatchObject({ x: 33 });
    // The gesture became a step, and the saved document is clean.
    expect(app.project.dirty).toBe(false);
    app.documentStore.undo();
    expect(app.documentStore.currentPage.items[0]?.x).not.toBe(33);
    expect(app.project.dirty).toBe(true);
    app.documentStore.redo();
    expect(app.project.dirty).toBe(false);
  });

  it("calls the file service before anything is awaited", async () => {
    const app = await started();
    app.files.target = "album.a4p";
    const saving = app.project.save();
    // A browser only shows its dialog during the click.
    expect(app.files.calls).toEqual(["saveAs"]);
    expect(app.project.progress).toEqual({
      activity: "saving",
      done: 0,
      total: 100
    });
    expect(app.project.busy).toBe(true);
    expect(await app.project.save()).toEqual({ kind: "busy" });
    await saving;
  });

  it("tells how far it is and ends with no progress", async () => {
    const app = await started();
    await threePages(app);
    app.files.target = "album.a4p";
    const seen: number[] = [];
    const saving = app.project.save();
    const poll = setInterval(() => {
      if (app.project.progress) seen.push(app.project.progress.done);
    }, 0);
    await saving;
    clearInterval(poll);

    expect(seen.every(done => done >= 0 && done <= 100)).toBe(true);
    expect([...seen].sort((x, y) => x - y)).toEqual(seen);
    expect(app.project.progress).toBeNull();
  });

  it("changes nothing when the user backs out of the dialog", async () => {
    const app = await started();
    await threePages(app);
    const before = state(app);
    app.files.target = null;

    expect(await app.project.save()).toEqual({ kind: "cancelled" });
    expect(state(app)).toEqual(before);
    expect(app.project.busy).toBe(false);
  });

  it("can be cancelled while it writes", async () => {
    const app = await started();
    await threePages(app);
    app.files.target = "album.a4p";
    let release = (): void => undefined;
    app.files.dialog = new Promise(resolve => {
      release = resolve;
    });
    const saving = app.project.save();
    app.project.cancel();
    release();

    expect(await saving).toEqual({ kind: "cancelled" });
    expect(app.files.disk.has("album.a4p")).toBe(false);
    expect(app.project.dirty).toBe(true);
    expect(app.project.fileName).toBeNull();
    expect(app.project.busy).toBe(false);
  });

  it.each([
    ["no-space", "no-space"],
    ["write-failed", "write-failed"],
    ["too-large", "write-failed"]
  ] as const)(
    "reports a %s failure and stays modified",
    async (kind, reason) => {
      const app = await started();
      await threePages(app);
      app.files.target = "album.a4p";
      app.files.failNext = new ProjectFileError(kind);

      expect(await app.project.save()).toEqual({ kind: "failed", reason });
      expect(app.project.dirty).toBe(true);
      expect(app.project.fileName).toBeNull();
      expect(app.project.busy).toBe(false);
    }
  );

  it("reports a document that cannot be written as a file", async () => {
    const app = await started();
    const id = app.documentStore.addText("x");
    // Nothing in the app makes such a text; a file would not open again.
    app.documentStore.updateItem(id, { color: "red" });
    app.files.target = "album.a4p";

    expect(await app.project.save()).toEqual({
      kind: "failed",
      reason: "invalid"
    });
    expect(app.project.dirty).toBe(true);
  });

  it("reports an unknown failure of the file service", async () => {
    const app = await started();
    app.files.target = "album.a4p";
    app.files.failNext = new Error("what");
    expect(await app.project.save()).toEqual({
      kind: "failed",
      reason: "unknown"
    });
  });

  it("asks where again when the file is gone, and takes the new one", async () => {
    const app = await started();
    await threePages(app);
    app.files.target = "album.a4p";
    await app.project.save();
    // Deleted in the Files app, or the permission was taken back.
    app.files.disk.delete("album.a4p");
    app.documentStore.addText("later");
    app.files.target = "elsewhere.a4p";

    expect(await app.project.save()).toEqual({
      kind: "saved",
      name: "elsewhere.a4p",
      downloaded: false
    });
    expect(app.files.calls).toEqual([
      "saveAs",
      "saveTo album.a4p",
      "saveAs",
      "forget album.a4p"
    ]);
    // The name the document had is the one proposed.
    expect(app.files.suggested[1]).toBe("album.a4p");
    expect(uriOf(app.project.fileRef)).toBe("elsewhere.a4p");
    expect(app.project.fileName).toBe("elsewhere.a4p");
    expect(app.files.disk.has("elsewhere.a4p")).toBe(true);
    expect(app.project.dirty).toBe(false);

    app.files.target = null;
    await app.project.save();
    expect(app.files.calls.at(-1)).toBe("saveTo elsewhere.a4p");
  });

  it("keeps the file it had when the user backs out of that second dialog", async () => {
    const app = await started();
    app.files.target = "album.a4p";
    await app.project.save();
    app.files.disk.delete("album.a4p");
    app.documentStore.addText("later");
    app.files.target = null;

    expect(await app.project.save()).toEqual({ kind: "cancelled" });
    expect(uriOf(app.project.fileRef)).toBe("album.a4p");
    expect(app.project.dirty).toBe(true);
    expect(app.files.calls).not.toContain("forget album.a4p");
  });

  it("does not fall back to the dialog for another failure", async () => {
    const app = await started();
    app.files.target = "album.a4p";
    await app.project.save();
    app.documentStore.addText("later");
    app.files.failNext = new ProjectFileError("no-space");

    expect(await app.project.save()).toEqual({
      kind: "failed",
      reason: "no-space"
    });
    expect(app.files.calls).toEqual(["saveAs", "saveTo album.a4p"]);
    // The file of before the failed save is whole.
    const file = app.files.disk.get("album.a4p");
    expect((await readProjectArchive(file ?? new Blob())).pages).toHaveLength(
      1
    );
  });

  it("takes a document whose save failed for one that is in no file, even without changes", async () => {
    const app = await started();
    await threePages(app);
    app.files.target = "album.a4p";
    await app.project.save();
    expect(app.project.dirty).toBe(false);
    // Android empties the file before it writes it again: after a failure
    // there, the file no longer holds the document.
    app.files.failNext = new ProjectFileError("write-failed");

    expect(await app.project.save()).toEqual({
      kind: "failed",
      reason: "write-failed"
    });
    // New and Open now ask first.
    expect(app.project.dirty).toBe(true);
    expect(app.project.fileName).toBe("album.a4p");
    expect((await storedState(app)).document).toMatchObject({ dirty: true });

    // The next save that works makes it clean again.
    expect(await app.project.save()).toMatchObject({ kind: "saved" });
    expect(app.project.dirty).toBe(false);
    expect((await storedState(app)).document).toMatchObject({ dirty: false });
  });

  it("stays clean when the user backs out, or when the save could not start", async () => {
    const app = await started();
    app.files.target = "album.a4p";
    await app.project.save();
    app.files.disk.delete("album.a4p");
    app.files.target = null;
    expect(await app.project.save()).toEqual({ kind: "cancelled" });
    expect(app.project.dirty).toBe(false);

    app.files.failNext = new ProjectFileError("busy");
    app.files.target = "album.a4p";
    expect(await app.project.save()).toEqual({ kind: "busy" });
    expect(app.project.dirty).toBe(false);
    expect((await storedState(app)).document).toMatchObject({ dirty: false });
  });

  it("records the document as unsaved for as long as its file is being written", async () => {
    const app = await started();
    app.files.target = "album.a4p";
    await app.project.save();
    await app.project.flush();
    app.db.calls = [];
    let release!: () => void;
    app.files.dialog = new Promise<void>(resolve => {
      release = resolve;
    });
    app.files.disk.delete("album.a4p");

    // The file is gone: the save asks where, and waits in the dialog.
    const saving = app.project.save();
    await app.project.flush();
    // Should the app die now, the next start takes the work for unsaved.
    expect((await storedState(app)).document).toMatchObject({ dirty: true });

    release();
    expect(await saving).toMatchObject({ kind: "saved" });
    expect((await storedState(app)).document).toMatchObject({ dirty: false });
    expect(
      app.db.calls.flatMap(call =>
        call.op === "putDocument" ? call.document.dirty : []
      )
    ).toEqual([true, false]);
  });

  it("downloads where no file can be written back to, each time", async () => {
    const app = await started();
    app.files.canOverwrite = false;
    app.files.target = "A4 Photos 2026-12-27.a4p";
    app.documentStore.addText("x");

    expect(await app.project.save()).toEqual({
      kind: "saved",
      name: "A4 Photos 2026-12-27.a4p",
      downloaded: true
    });
    expect(app.project.fileRef).toBeNull();
    expect(app.project.fileName).toBe("A4 Photos 2026-12-27.a4p");
    expect(app.project.dirty).toBe(false);

    await app.project.save();
    expect(app.files.calls).toEqual(["saveAs", "saveAs"]);
    expect(app.files.suggested[1]).toBe("A4 Photos 2026-12-27.a4p");
  });

  it("writes the file and its clean state to the autosave", async () => {
    const app = await started();
    await threePages(app);
    await autosaved(app);
    expect((await storedState(app)).document).toMatchObject({
      file: null,
      dirty: true
    });
    app.files.target = "album.a4p";
    await app.project.save();

    expect((await storedState(app)).document).toMatchObject({
      file: { name: "album.a4p", ref: { kind: "android", uri: "album.a4p" } },
      dirty: false
    });
  });

  describe("during an import", () => {
    it("writes the photos that are in so far, and stays modified for the rest", async () => {
      const app = await started();
      await importPhotos(app, "a", "b");
      let release = (): void => undefined;
      const late: PhotoSource = {
        id: "device",
        pick: () =>
          Promise.resolve([
            {
              name: "late-1.png",
              load: () =>
                new Promise<Blob>(resolve => {
                  release = () => resolve(image("late-1"));
                })
            },
            {
              name: "late-2.png",
              load: () => Promise.resolve(image("late-2"))
            }
          ])
      };
      const importing = app.library.importFrom(late);
      await wait();
      expect(app.library.busy).toBe(true);
      // A new document or another one would lose what is on its way.
      expect(app.project.canReplace).toBe(false);

      app.files.target = "album.a4p";
      let written = (): void => undefined;
      app.files.dialog = new Promise(resolve => {
        written = resolve;
      });
      const saving = app.project.save();
      release();
      await importing;
      written();

      expect(await saving).toMatchObject({ kind: "saved" });
      const file = app.files.disk.get("album.a4p");
      const content = await readProjectArchive(file ?? new Blob());
      expect(content.assets).toHaveLength(2);
      expect(app.library.photos).toHaveLength(4);
      // The two photos that came in after are in no file yet.
      expect(app.project.dirty).toBe(true);
    });

    it("keeps as saved the pages that were written when a photo lands on the page meanwhile", async () => {
      const app = await started();
      app.documentStore.addText("written");
      app.files.target = "album.a4p";
      let written = (): void => undefined;
      app.files.dialog = new Promise(resolve => {
        written = resolve;
      });
      const saving = app.project.save();
      // A single photo goes onto the page.
      await app.library.importFrom(sourceOf(image("single")));
      written();
      await saving;

      expect(app.project.dirty).toBe(true);
      app.documentStore.undo();
      app.library.remove(app.assets.assets[0]?.id ?? "");
      expect(app.project.dirty).toBe(false);
    });
  });
});

describe("open", () => {
  /** A file with three pages, saved by another run of the app. */
  async function albumFile(name = "album.a4p"): Promise<Blob> {
    const other = await started();
    await threePages(other);
    other.files.target = name;
    await other.project.save();
    factory = new IDBFactory();
    files.calls = [];
    files.suggested = [];
    const file = files.disk.get(name);
    if (!file) throw new Error("the file was not written");
    return file;
  }

  it("opens the document another app sent, without a dialog", async () => {
    await albumFile();
    const app = await started();
    app.files.pick = "album.a4p";

    expect(await app.project.open({ incoming: true })).toEqual({
      kind: "opened",
      name: "album.a4p"
    });
    expect(app.files.calls).toContain("pickAndRead:incoming");
    expect(app.files.calls).not.toContain("pickAndRead");
    expect(app.project.fileName).toBe("album.a4p");
  });

  it("brings back every page, the tray in its order and the page shown", async () => {
    await albumFile();
    const app = await started();
    app.files.pick = "album.a4p";

    expect(await app.project.open()).toEqual({
      kind: "opened",
      name: "album.a4p"
    });
    expect(shape(app.documentStore.pages)).toEqual([
      "portrait:photo+text",
      "landscape:photo",
      "portrait:"
    ]);
    expect(app.documentStore.currentPageIndex).toBe(1);
    expect(await trayNames(app)).toEqual(["a", "b", "tray"]);
    expect(app.library.photos.map(photo => photo.usage)).toEqual([1, 1, 0]);
    expect(app.project.fileName).toBe("album.a4p");
    expect(uriOf(app.project.fileRef)).toBe("album.a4p");
    expect(app.project.dirty).toBe(false);
    expect(app.documentStore.canUndo).toBe(false);
    expect(app.project.busy).toBe(false);
    expect(app.library.busy).toBe(false);
    // Every photo item finds its image.
    for (const page of app.documentStore.pages) {
      for (const item of page.items) {
        if (item.type !== "photo") continue;
        expect(app.assets.get(item.assetId)).toBeDefined();
      }
    }
  });

  it("gives a name to a file whose name the file service cannot tell", async () => {
    await albumFile();
    const app = await started();
    app.files.pick = "album.a4p";
    const pickAndRead = app.files.pickAndRead.bind(app.files);
    app.files.pickAndRead = async options => {
      const opened = await pickAndRead(options);
      return opened && { ...opened, name: "" };
    };

    expect(await app.project.open()).toEqual({
      kind: "opened",
      name: "A4 Photos.a4p"
    });
    expect(app.project.fileName).toBe("A4 Photos.a4p");
    expect(uriOf(app.project.fileRef)).toBe("album.a4p");
  });

  it("decodes the photos of the page shown first, with their display bitmap", async () => {
    await albumFile();
    const app = await started();
    app.files.pick = "album.a4p";
    decodes = [];
    await app.project.open();

    expect(decodes).toEqual(["b", "a", "tray"]);
    // Only the bitmap the page shown is drawn from is left open.
    expect(openBitmaps()).toBe(1);
    const shown = app.documentStore.currentPage.items[0] as PhotoItem;
    const before = bitmaps.length;
    await app.assets.display(shown.assetId);
    expect(bitmaps).toHaveLength(before);
  });

  it("is clean, and stays clean when the canvas writes a measured height back", async () => {
    await albumFile();
    const app = await started();
    app.files.pick = "album.a4p";
    await app.project.open();
    app.documentStore.goToPage(0);
    const text = app.documentStore.currentPage.items.find(
      (item): item is TextItem => item.type === "text"
    );
    app.documentStore.updateItem(
      text?.id ?? "",
      { height: 42 },
      { derived: true }
    );

    expect(app.documentStore.currentPage.items[1]).toMatchObject({
      height: 42
    });
    expect(app.project.dirty).toBe(false);
    expect(app.documentStore.canUndo).toBe(false);
    // A change of the user's still shows, and undoing it is clean again.
    app.documentStore.updateItem(text?.id ?? "", { bold: true });
    expect(app.project.dirty).toBe(true);
    app.documentStore.undo();
    expect(app.project.dirty).toBe(false);
  });

  it("calls the file dialog before anything is awaited, and shows a progress", async () => {
    await albumFile();
    const app = await started();
    app.files.pick = "album.a4p";
    const opening = app.project.open();
    expect(app.files.calls).toEqual(["pickAndRead"]);
    expect(app.project.progress).toEqual({
      activity: "opening",
      done: 0,
      total: 0
    });
    const seen = new Set<string>();
    const poll = setInterval(() => {
      const now = app.project.progress;
      if (now) seen.add(`${now.activity} ${now.done}/${now.total}`);
    }, 0);
    await opening;
    clearInterval(poll);
    expect([...seen]).toContain("opening 1/3");
    expect(app.project.progress).toBeNull();
  });

  it("frees the document it replaces and rewrites the autosave", async () => {
    await albumFile();
    const app = await started();
    const old = await importPhotos(app, "old-1", "old-2");
    app.library.place(old[0]?.id ?? "");
    await app.assets.display(old[0]?.id ?? "");
    await autosaved(app);
    const oldUrls = app.library.photos.map(photo => photo.thumbnailUrl);
    expect(openBitmaps()).toBe(1);
    app.files.pick = "album.a4p";
    await app.project.open();

    expect(revoked).toEqual(expect.arrayContaining(oldUrls));
    // The old bitmap is closed; the one left is of the page now shown.
    expect(bitmaps.filter(bitmap => !bitmap.closed)).toHaveLength(1);
    expect(app.assets.get(old[0]?.id ?? "")).toBeUndefined();
    const stored = await storedState(app);
    expect(stored.assetIds).toEqual(ids(app.assets.assets));
    expect(stored.assetIds).toHaveLength(3);
    expect(stored.document).toMatchObject({
      currentPageIndex: 1,
      dirty: false,
      hidden: [],
      file: { name: "album.a4p", ref: { kind: "android", uri: "album.a4p" } }
    });
    expect(shape(stored.document?.pages ?? [])).toEqual([
      "portrait:photo+text",
      "landscape:photo",
      "portrait:"
    ]);
  });

  it("resets the view and ends a crop", async () => {
    await albumFile();
    const app = await started();
    const [a] = await importPhotos(app, "a", "b");
    const item = app.library.place(a?.id ?? "") ?? "";
    app.ui.startCrop(item);
    app.view.setFrame({
      container: { width: 800, height: 600 },
      page: { width: 210, height: 297 }
    } as Parameters<typeof app.view.setFrame>[0]);
    app.view.zoomBy(3);
    expect(app.view.pageZoom).not.toBeNull();
    app.files.pick = "album.a4p";
    await app.project.open();

    expect(app.view.pageZoom).toBeNull();
    expect(app.ui.cropItemId).toBeNull();
    expect(app.documentStore.selectedId).toBeNull();
  });

  it("opens a file with more photos than an import may bring in", async () => {
    const count = MAX_TRAY_PHOTOS + 3;
    const assets: Asset[] = Array.from({ length: count }, (_, index) => ({
      id: `asset-${index}`,
      blob: image(`n${index}`, 8, 8),
      width: 8,
      height: 8,
      name: `n${index}.png`,
      source: "device"
    }));
    files.disk.set(
      "big.a4p",
      await projectArchiveBlob({
        pages: [{ id: "p", orientation: "portrait", items: [] }],
        assets,
        currentPageIndex: 0
      })
    );
    const app = await started();
    app.files.pick = "big.a4p";

    expect(await app.project.open()).toMatchObject({ kind: "opened" });
    expect(app.library.photos).toHaveLength(count);
    expect(app.library.freeSlots).toBe(0);
  });

  describe("that fails", () => {
    async function withWork(): Promise<{ app: App; before: unknown }> {
      const app = await started();
      await threePages(app);
      app.files.target = "mine.a4p";
      await app.project.save();
      app.documentStore.addText("not saved yet");
      await autosaved(app);
      app.files.calls = [];
      return { app, before: state(app) };
    }

    async function expectUntouched(app: App, before: unknown): Promise<void> {
      expect(state(app)).toEqual(before);
      expect(app.project.busy).toBe(false);
      expect(app.project.progress).toBeNull();
      expect(app.library.busy).toBe(false);
      expect(app.documentStore.canUndo).toBe(true);
      // The autosave still holds the work that is open.
      const stored = await storedState(app);
      expect(stored.assetIds).toEqual(ids(app.assets.assets));
      expect(stored.document?.file).toMatchObject({ name: "mine.a4p" });
      expect(JSON.stringify(stored.document?.pages)).toBe(
        JSON.stringify(app.documentStore.pages)
      );
      expect(revoked).toEqual([]);
    }

    it("leaves everything as it was when the user backs out", async () => {
      const { app, before } = await withWork();
      app.files.pick = null;
      expect(await app.project.open()).toEqual({ kind: "cancelled" });
      await expectUntouched(app, before);
    });

    it("leaves everything as it was for a file that is not a document", async () => {
      const { app, before } = await withWork();
      app.files.disk.set("notes.txt", new Blob(["hello"]));
      app.files.pick = "notes.txt";

      expect(await app.project.open()).toEqual({
        kind: "failed",
        reason: "not-an-archive"
      });
      await expectUntouched(app, before);
      // The permission taken on the file is given back.
      expect(app.files.calls).toEqual(["pickAndRead", "forget notes.txt"]);
    });

    it.each([
      ["read-failed", "read-failed"],
      ["too-large", "too-large"],
      ["write-failed", "read-failed"]
    ] as const)("reports a %s failure of the read", async (kind, reason) => {
      const { app, before } = await withWork();
      app.files.pick = "mine.a4p";
      app.files.failNext = new ProjectFileError(kind);
      expect(await app.project.open()).toEqual({ kind: "failed", reason });
      await expectUntouched(app, before);
    });

    it("tells a device without room for the file from a file that cannot be read", async () => {
      const { app, before } = await withWork();
      app.files.pick = "album.a4p";
      app.files.failNext = new ProjectFileError("no-space");
      expect(await app.project.open()).toEqual({
        kind: "failed",
        reason: "no-space"
      });
      expect(state(app)).toEqual(before);
    });

    it("reports a dialog that is still open as busy", async () => {
      const { app, before } = await withWork();
      app.files.failNext = new ProjectFileError("busy");
      expect(await app.project.open()).toEqual({ kind: "busy" });
      await expectUntouched(app, before);
    });

    it("reports a document of a newer version", async () => {
      const { app, before } = await withWork();
      app.files.pick = "new.a4p";
      // Through the real reader: a hand-made archive of version 2.
      const { default: JSZip } = await import("jszip");
      const zip = new JSZip();
      zip.file(
        "project.json",
        JSON.stringify({ format: "a4photos", version: 2 })
      );
      app.files.disk.set("new.a4p", await zip.generateAsync({ type: "blob" }));

      expect(await app.project.open()).toEqual({
        kind: "failed",
        reason: "unsupported-version"
      });
      await expectUntouched(app, before);
    });

    it("leaves everything as it was when one image cannot be decoded", async () => {
      await albumFile();
      const { app, before } = await withWork();
      app.files.pick = "album.a4p";
      // The last of three: two were decoded before it.
      decodeFailures.set("tray", 1);
      const open = openBitmaps();

      expect(await app.project.open()).toEqual({
        kind: "failed",
        reason: "unreadable-image"
      });
      await expectUntouched(app, before);
      // What was decoded for nothing is closed.
      expect(openBitmaps()).toBe(open);
      expect(app.files.calls).toEqual(["pickAndRead", "forget album.a4p"]);
    });

    it("refuses an image that is not the size the file says", async () => {
      await albumFile();
      const { app, before } = await withWork();
      app.files.pick = "album.a4p";
      // Its crop would show another part of the photo.
      decodedSizes.set("a", { width: 480, height: 640 });
      const open = openBitmaps();

      expect(await app.project.open()).toEqual({
        kind: "failed",
        reason: "unreadable-image"
      });
      await expectUntouched(app, before);
      expect(openBitmaps()).toBe(open);
    });

    it("keeps the permission when the file that failed is the one that is open", async () => {
      const { app, before } = await withWork();
      app.files.pick = "mine.a4p";
      decodeFailures.set("b", 1);
      expect(await app.project.open()).toMatchObject({ kind: "failed" });
      await expectUntouched(app, before);
      expect(app.files.calls).toEqual(["pickAndRead"]);
    });

    it("can be cancelled while the user chooses", async () => {
      const { app, before } = await withWork();
      app.files.pick = "mine.a4p";
      let release = (): void => undefined;
      app.files.dialog = new Promise(resolve => {
        release = resolve;
      });
      const opening = app.project.open();
      app.project.cancel();
      release();
      expect(await opening).toEqual({ kind: "cancelled" });
      await expectUntouched(app, before);
    });

    it("can be cancelled while the photos are decoded", async () => {
      await albumFile();
      const { app, before } = await withWork();
      app.files.pick = "album.a4p";
      let release = (): void => undefined;
      decodeGate = new Promise(resolve => {
        release = resolve;
      });
      const open = openBitmaps();
      const opening = app.project.open();
      while (decodes.at(-1) !== "b") await wait();
      app.project.cancel();
      decodeGate = null;
      release();

      expect(await opening).toEqual({ kind: "cancelled" });
      await expectUntouched(app, before);
      expect(openBitmaps()).toBe(open);
      expect(app.files.calls).toEqual(["pickAndRead", "forget album.a4p"]);
    });
  });

  it("gives back the permission on the file it replaces, not on the same file opened again", async () => {
    await albumFile("one.a4p");
    await albumFile("two.a4p");
    const app = await started();
    app.files.pick = "one.a4p";
    await app.project.open();
    await app.project.open();
    expect(app.files.calls).toEqual(["pickAndRead", "pickAndRead"]);
    // The same ids took the place of the same ids.
    expect(await trayNames(app)).toEqual(["a", "b", "tray"]);
    expect(openBitmaps()).toBe(1);
    expect((await storedState(app)).assetIds).toEqual(ids(app.assets.assets));

    app.files.pick = "two.a4p";
    await app.project.open();
    expect(app.files.calls).toEqual([
      "pickAndRead",
      "pickAndRead",
      "pickAndRead",
      "forget one.a4p"
    ]);
    expect(uriOf(app.project.fileRef)).toBe("two.a4p");
  });

  it("is refused while an import or a visit to Google Photos is running", async () => {
    await albumFile();
    const app = await started();
    let release = (): void => undefined;
    const importing = app.library.importFrom({
      id: "google",
      // The user is still choosing in the picker.
      pick: () =>
        new Promise(resolve => {
          release = () => resolve(null);
        })
    });
    app.files.pick = "album.a4p";
    const before = state(app);

    expect(app.project.canReplace).toBe(false);
    expect(await app.project.open()).toEqual({ kind: "busy" });
    expect(await app.project.newDocument()).toBe(false);
    expect(app.files.calls).toEqual([]);
    expect(state(app)).toEqual(before);

    release();
    await importing;
    expect(app.project.canReplace).toBe(true);
    expect(await app.project.open()).toMatchObject({ kind: "opened" });
  });

  it("lets no import start while it runs", async () => {
    await albumFile();
    const app = await started();
    app.files.pick = "album.a4p";
    let release = (): void => undefined;
    app.files.dialog = new Promise(resolve => {
      release = resolve;
    });
    const opening = app.project.open();
    expect(app.library.busy).toBe(true);
    const report = await app.library.importFrom(sourceOf(image("stray")));
    expect(report.cancelled).toBe(true);
    expect(await app.project.open()).toEqual({ kind: "busy" });
    expect(await app.project.save()).toEqual({ kind: "busy" });
    release();
    await opening;

    expect(await trayNames(app)).toEqual(["a", "b", "tray"]);
    expect(app.library.busy).toBe(false);
  });
});

describe.each([
  ["exportPdf", "exporting"],
  ["print", "printing"]
] as const)("%s", (action, activity) => {
  const THREE = "[portrait:photo+text][landscape:photo][portrait:]";

  function gate(): { held: Promise<void>; release: () => void } {
    let release = (): void => undefined;
    const held = new Promise<void>(resolve => {
      release = resolve;
    });
    return { held, release };
  }

  it("sends every page of the document, in order, whichever page is shown", async () => {
    const app = await started();
    await threePages(app);

    const result = await app.project[action]();

    expect(result).toEqual(
      action === "exportPdf"
        ? { kind: "exported", name: "out.pdf", downloaded: false }
        : { kind: "started" }
    );
    expect(app.output.written).toEqual([THREE]);
    expect(app.pdf.calls).toHaveLength(1);
    expect(app.pdf.calls[0]?.pages).toEqual(
      app.documentStore.toProject().pages
    );
    expect(app.project.progress).toBeNull();
    expect(app.project.busy).toBe(false);
    expect(app.library.busy).toBe(false);
    expect(app.project.canReplace).toBe(true);
  });

  it("sends an empty document as its one white page", async () => {
    const app = await started();

    await app.project[action]();

    expect(app.output.written).toEqual(["[portrait:]"]);
  });

  it("names the output after the document, or after the day for one never saved", async () => {
    const app = await started();
    await threePages(app);

    await app.project[action]();
    app.files.target = "Summer.a4p";
    await app.project.save();
    await app.project[action]();

    expect(app.output.calls).toEqual(
      action === "exportPdf"
        ? ["savePdf A4 Photos 2026-12-27.pdf", "savePdf Summer.pdf"]
        : ["print A4 Photos 2026-12-27 (3)", "print Summer (3)"]
    );
    expect(app.pdf.calls.map(call => call.title)).toEqual([
      "A4 Photos 2026-12-27",
      "Summer"
    ]);
    expect(app.pdf.calls[0]?.creationDate).toEqual(
      new Date(2026, 11, 27, 10, 0, 0)
    );
  });

  it("calls the output before anything is awaited, and blocks everything else", async () => {
    const app = await started();
    await threePages(app);
    const dialog = gate();
    app.output.dialog = dialog.held;

    const running = app.project[action]();

    // A browser only shows its file dialog during the click.
    expect(app.output.calls).toHaveLength(1);
    expect(app.project.progress).toEqual({ activity, done: 0, total: 0 });
    expect(app.project.busy).toBe(true);
    expect(app.project.canReplace).toBe(false);
    expect(app.library.busy).toBe(true);
    // No page before the user has said where the file goes.
    expect(app.pdf.calls).toEqual([]);

    expect(await app.project.exportPdf()).toEqual({ kind: "busy" });
    expect(await app.project.print()).toEqual({ kind: "busy" });
    expect(await app.project.save()).toEqual({ kind: "busy" });
    expect(await app.project.open()).toEqual({ kind: "busy" });
    expect(await app.project.newDocument()).toBe(false);
    const report = await app.library.importFrom(sourceOf(image("stray")));
    expect(report).toMatchObject({ cancelled: true, added: 0 });
    expect(app.output.calls).toHaveLength(1);
    expect(app.files.calls).toEqual([]);

    dialog.release();
    await running;
    expect(app.output.written).toEqual([THREE]);
  });

  it("does not start while a document is saved", async () => {
    const app = await started();
    await threePages(app);
    app.files.target = "album.a4p";
    const dialog = gate();
    app.files.dialog = dialog.held;
    const saving = app.project.save();

    expect(await app.project[action]()).toEqual({ kind: "busy" });
    expect(app.output.calls).toEqual([]);
    expect(app.project.progress?.activity).toBe("saving");

    dialog.release();
    expect(await saving).toMatchObject({ kind: "saved" });
  });

  it("does not start while photos are imported, and leaves the import alone", async () => {
    const app = await started();
    const pick = gate();
    const importing = app.library.importFrom({
      id: "device",
      pick: async () => {
        await pick.held;
        return [
          { name: "late.png", load: () => Promise.resolve(image("late")) }
        ];
      }
    });
    expect(app.project.canReplace).toBe(false);

    expect(await app.project[action]()).toEqual({ kind: "busy" });
    expect(app.output.calls).toEqual([]);
    expect(app.library.busy).toBe(true);

    pick.release();
    expect((await importing).added).toBe(1);
  });

  it("applies a text being typed and a gesture in progress first", async () => {
    const app = await started();
    const [a] = await importPhotos(app, "a", "b");
    const item = app.library.place(a?.id ?? "") ?? "";
    app.ui.startCrop(item);
    const settle = vi.spyOn(app.ui, "settleEdits");
    app.documentStore.updateItem(item, { x: 33 }, { transient: true });

    await app.project[action]();

    expect(settle).toHaveBeenCalled();
    expect(app.ui.cropItemId).toBeNull();
    expect(app.pdf.calls[0]?.pages[0]?.items[0]).toMatchObject({ x: 33 });
    // The gesture became a step of the history, as for a save.
    app.documentStore.undo();
    expect(app.documentStore.currentPage.items[0]?.x).not.toBe(33);
  });

  it("renders the pages as they were when it started", async () => {
    const app = await started();
    await threePages(app);
    const dialog = gate();
    app.output.dialog = dialog.held;
    const running = app.project[action]();
    const snapshot = JSON.stringify(app.pdf.calls[0]?.pages ?? null);

    // Nothing in the app does this meanwhile; the copy holds all the same.
    app.documentStore.addText("late");
    dialog.release();
    await running;

    expect(snapshot).toBe("null");
    expect(app.output.written).toEqual([THREE]);
    expect(app.pdf.calls[0]?.pages[1]?.items).toHaveLength(1);
  });

  it("tells the page being prepared, then that the file is being finished", async () => {
    const app = await started();
    await threePages(app);

    await app.project[action]();

    expect(app.pdf.seen).toEqual([
      { activity, done: 1, total: 3 },
      { activity, done: 2, total: 3 },
      { activity, done: 3, total: 3 }
    ]);
    expect(app.output.finishing).toEqual([{ activity, done: 0, total: 0 }]);
    expect(app.project.progress).toBeNull();
  });

  it("gives the renderer the assets of the document, and frees the display bitmaps no page shows", async () => {
    const app = await started();
    const { a, b } = await threePages(app);
    const trim = vi.spyOn(app.assets, "trimDisplay");

    await app.project[action]();

    expect(trim).toHaveBeenCalledTimes(1);
    // Page 2 is shown: its photo stays, and nothing is kept in spare.
    expect(trim).toHaveBeenCalledWith(new Set([b.id]), 0);
    expect(app.pdf.calls[0]?.assets).toBe(app.assets);
    expect(app.pdf.calls[0]?.assets.get(a.id)).toBe(app.assets.get(a.id));
  });

  it("leaves the document, its file, its changes and the autosave as they were", async () => {
    const app = await started();
    await threePages(app);
    await autosaved(app);
    const before = state(app);
    const revision = app.documentStore.revision;
    const writes = app.db.calls.length;
    expect(app.project.dirty).toBe(true);

    await app.project[action]();
    await autosaved(app);

    expect(state(app)).toEqual(before);
    expect(app.documentStore.revision).toBe(revision);
    expect(app.db.calls).toHaveLength(writes);
    expect(app.files.calls).toEqual([]);

    // A document that is in its file stays so.
    app.files.target = "album.a4p";
    await app.project.save();
    await autosaved(app);
    const saved = state(app);
    const savedWrites = app.db.calls.length;

    await app.project[action]();
    await autosaved(app);

    expect(app.project.dirty).toBe(false);
    expect(state(app)).toEqual(saved);
    expect(app.db.calls).toHaveLength(savedWrites);
    expect(app.files.calls).toEqual(["saveAs"]);
  });

  it("can be cancelled while the dialog is open", async () => {
    const app = await started();
    await threePages(app);
    const dialog = gate();
    app.output.dialog = dialog.held;

    const running = app.project[action]();
    app.project.cancel();
    dialog.release();

    expect(await running).toEqual({ kind: "cancelled" });
    expect(app.output.signals[0]?.aborted).toBe(true);
    expect(app.pdf.calls).toEqual([]);
    expect(app.output.written).toEqual([]);
    expect(app.project.busy).toBe(false);
    expect(app.library.busy).toBe(false);
  });

  it("can be cancelled while a page is prepared, and prepares no other", async () => {
    const app = await started();
    await threePages(app);
    const second = gate();
    app.pdf.gates.set(2, second.held);

    const running = app.project[action]();
    while (app.project.progress?.done !== 2) await wait();
    app.project.cancel();
    second.release();

    expect(await running).toEqual({ kind: "cancelled" });
    expect(app.pdf.seen).toHaveLength(2);
    expect(app.output.written).toEqual([]);
    expect(app.project.progress).toBeNull();
    expect(app.project.busy).toBe(false);
    expect(app.library.busy).toBe(false);
    // The next one starts from the first page.
    expect(await app.project[action]()).not.toMatchObject({
      kind: "cancelled"
    });
    expect(app.output.written).toEqual([THREE]);
  });

  it("is cancelled, not failed, when the output fails because it was stopped", async () => {
    const app = await started();
    const dialog = gate();
    app.output.dialog = dialog.held;
    app.output.failNext = abortError();

    const running = app.project[action]();
    dialog.release();

    expect(await running).toEqual({ kind: "cancelled" });
  });

  it("does not bring a progress back once it is over", async () => {
    const app = await started();
    await threePages(app);
    const second = gate();
    app.pdf.gates.set(2, second.held);
    let late: ((page: number, total: number) => void) | undefined;
    const run = app.pdf.run;
    app.services.pdf = (pages, assets, options) => {
      late = (page, total) => options.onPage?.(page, total);
      return run(pages, assets, options);
    };

    const running = app.project[action]();
    while (app.project.progress?.done !== 2) await wait();
    app.project.cancel();
    second.release();
    await running;
    late?.(3, 3);

    expect(app.project.progress).toBeNull();
  });

  it.each([
    ["photo-missing", "photo-unreadable"],
    ["photo-unreadable", "photo-unreadable"],
    ["canvas", "render-failed"],
    ["encode", "render-failed"]
  ] as const)(
    "names the page that could not be prepared (%s)",
    async (kind, reason) => {
      const app = await started();
      await threePages(app);
      const before = state(app);
      app.pdf.failures.set(
        2,
        new DocumentPdfError(2, new PageRenderError(kind, { itemId: "x" }))
      );

      expect(await app.project[action]()).toEqual({
        kind: "failed",
        reason,
        page: 2
      });
      expect(app.pdf.seen).toHaveLength(2);
      expect(app.output.written).toEqual([]);
      expect(state(app)).toEqual(before);
      expect(app.project.busy).toBe(false);
      expect(app.library.busy).toBe(false);
    }
  );

  it.each([
    ["no-space", "no-space"],
    ["write-failed", "write-failed"],
    ["no-print-service", "no-print-service"],
    ["print-failed", "print-failed"]
  ] as const)("tells why the output failed (%s)", async (kind, reason) => {
    const app = await started();
    await threePages(app);
    app.output.failAfter = new DocumentOutputError(kind);

    expect(await app.project[action]()).toEqual({ kind: "failed", reason });
    expect(app.project.progress).toBeNull();
    expect(app.library.busy).toBe(false);
  });

  it("fails before any page when the output cannot start", async () => {
    const app = await started();
    await threePages(app);
    app.output.failNext = new DocumentOutputError("no-space");

    expect(await app.project[action]()).toEqual({
      kind: "failed",
      reason: "no-space"
    });
    expect(app.pdf.calls).toEqual([]);
  });

  it("is busy, not failed, when the file service has something else on its way", async () => {
    const app = await started();
    app.output.failNext = new DocumentOutputError("busy");

    expect(await app.project[action]()).toEqual({ kind: "busy" });
  });

  it("takes an image the PDF cannot hold for a page that could not be prepared", async () => {
    const app = await started();
    await threePages(app);
    app.pdf.failures.set(3, new PdfWriterError("invalid-jpeg", "bad", 3));

    expect(await app.project[action]()).toEqual({
      kind: "failed",
      reason: "render-failed",
      page: 3
    });
  });

  it("never rejects, whatever fails", async () => {
    const app = await started();
    app.pdf.failures.set(1, new Error("boom"));

    expect(await app.project[action]()).toEqual({
      kind: "failed",
      reason: "unknown"
    });

    app.output.failNext = "not even an error";
    expect(await app.project[action]()).toEqual({
      kind: "failed",
      reason: "unknown"
    });
    expect(app.project.busy).toBe(false);
  });
});

describe("exportPdf", () => {
  it("names the file as the provider did, and says a download for what it is", async () => {
    const app = await started();
    app.output.target = "out (1).pdf";
    app.output.downloaded = true;

    expect(await app.project.exportPdf()).toEqual({
      kind: "exported",
      name: "out (1).pdf",
      downloaded: true
    });
  });

  it("names the file as it was proposed when the provider cannot tell", async () => {
    const app = await started();
    app.output.target = "";

    expect(await app.project.exportPdf()).toEqual({
      kind: "exported",
      name: "A4 Photos 2026-12-27.pdf",
      downloaded: false
    });
  });

  it("is cancelled when the user backs out of the dialog, with no page prepared", async () => {
    const app = await started();
    await threePages(app);
    const before = state(app);
    app.output.target = null;

    expect(await app.project.exportPdf()).toEqual({ kind: "cancelled" });
    expect(app.pdf.calls).toEqual([]);
    expect(state(app)).toEqual(before);
    expect(app.project.busy).toBe(false);
  });

  it("keeps every page turned as it is, whatever paper a print would want", async () => {
    const app = await started();
    await threePages(app);
    app.output.sheet = "portrait";

    await app.project.exportPdf();

    expect(app.output.sheetAsked).toEqual([]);
    expect(app.pdf.calls[0]?.portraitSheets).toBeUndefined();
  });
});

describe("print", () => {
  it("writes portrait sheets for an output that prints on one paper", async () => {
    const app = await started();
    await threePages(app);
    app.output.sheet = "portrait";

    await app.project.print();

    expect(app.output.sheetAsked).toEqual([
      ["portrait", "landscape", "portrait"]
    ]);
    expect(app.pdf.calls[0]?.portraitSheets).toBe(true);
    expect(app.output.printedOn).toEqual(["portrait"]);
  });

  it("leaves the pages as they are for a landscape paper, and says so to the output", async () => {
    const app = await started();
    await threePages(app);
    app.output.sheet = "landscape";

    await app.project.print();

    expect(app.pdf.calls[0]?.portraitSheets).toBeUndefined();
    expect(app.output.printedOn).toEqual(["landscape"]);
  });

  it("leaves the pages as they are for an output that turns each sheet", async () => {
    const app = await started();
    await threePages(app);

    await app.project.print();

    expect(app.pdf.calls[0]?.portraitSheets).toBeUndefined();
    expect(app.output.printedOn).toEqual([null]);
  });

  it("hands over the way to open the PDF when the browser does not print by itself", async () => {
    const app = await started();
    const open = vi.fn(() => true);
    app.output.printStart = { kind: "manual", open };

    const result = await app.project.print();

    expect(result.kind).toBe("manual");
    if (result.kind !== "manual") throw new Error("not manual");
    expect(open).not.toHaveBeenCalled();
    expect(result.open()).toBe(true);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("tells the output how many pages the document has", async () => {
    const app = await started();
    app.documentStore.addPage("landscape");

    await app.project.print();

    expect(app.output.calls).toEqual(["print A4 Photos 2026-12-27 (2)"]);
  });
});

describe("new document", () => {
  it("empties the document, the tray, the file and the autosave", async () => {
    const app = await started();
    const { a } = await threePages(app);
    await app.assets.display(a.id);
    app.files.target = "album.a4p";
    await app.project.save();
    app.documentStore.addText("unsaved");
    await autosaved(app);
    const oldUrls = app.library.photos.map(photo => photo.thumbnailUrl);

    expect(await app.project.newDocument()).toBe(true);
    expect(shape(app.documentStore.pages)).toEqual(["portrait:"]);
    expect(app.documentStore.currentPageIndex).toBe(0);
    expect(app.documentStore.canUndo).toBe(false);
    expect(app.library.photos).toEqual([]);
    expect(app.assets.assets).toEqual([]);
    expect(app.project.fileName).toBeNull();
    expect(app.project.fileRef).toBeNull();
    expect(app.project.dirty).toBe(false);
    expect(app.project.busy).toBe(false);
    expect(app.library.busy).toBe(false);
    expect(openBitmaps()).toBe(0);
    expect(revoked).toEqual(expect.arrayContaining(oldUrls));
    expect(app.files.calls.at(-1)).toBe("forget album.a4p");
    const stored = await storedState(app);
    expect(stored.assetIds).toEqual([]);
    expect(stored.document).toMatchObject({
      tray: [],
      file: null,
      dirty: false
    });
    expect(shape(stored.document?.pages ?? [])).toEqual(["portrait:"]);

    // The next save asks where.
    app.files.target = "second.a4p";
    await app.project.save();
    expect(app.files.calls.at(-1)).toBe("saveAs");
  });

  it("is busy while it runs", async () => {
    const app = await started();
    const making = app.project.newDocument();
    expect(app.project.busy).toBe(true);
    expect(app.project.canReplace).toBe(false);
    expect(app.library.busy).toBe(true);
    expect(await app.project.newDocument()).toBe(false);
    expect(await making).toBe(true);
    expect(app.project.busy).toBe(false);
  });
});

describe("restore", () => {
  it("brings back the pages, the tray, the page shown and the file, as dirty as they were", async () => {
    const first = await started();
    const { a, b, tray } = await threePages(first);
    first.files.target = "album.a4p";
    await first.project.save();
    await autosaved(first);

    const clean = start();
    const seen = new Set<string>();
    const poll = setInterval(() => {
      const now = clean.project.progress;
      if (now) seen.add(`${now.activity} ${now.done}/${now.total}`);
    }, 0);
    expect(await clean.project.restore()).toEqual({
      kind: "restored",
      droppedPhotos: 0
    });
    clearInterval(poll);
    expect([...seen]).toContain("restoring 2/3");
    expect(shape(clean.documentStore.pages)).toEqual([
      "portrait:photo+text",
      "landscape:photo",
      "portrait:"
    ]);
    expect(clean.documentStore.pages).toEqual(first.documentStore.pages);
    expect(clean.documentStore.currentPageIndex).toBe(1);
    expect(clean.library.photos.map(photo => photo.asset.id)).toEqual([
      a.id,
      b.id,
      tray.id
    ]);
    expect(clean.project.fileName).toBe("album.a4p");
    expect(uriOf(clean.project.fileRef)).toBe("album.a4p");
    expect(clean.project.dirty).toBe(false);
    expect(clean.documentStore.canUndo).toBe(false);
    expect(clean.project.busy).toBe(false);
    expect(clean.library.busy).toBe(false);
    // The images are in the storage already: none is written again.
    await clean.project.flush();
    expect(clean.db.calls.map(call => call.op)).toEqual(["putDocument"]);
    // Save writes back to the file, without a dialog.
    clean.documentStore.addText("after the restart");
    clean.files.target = null;
    expect(await clean.project.save()).toMatchObject({ kind: "saved" });
    expect(clean.files.calls.at(-1)).toBe("saveTo album.a4p");

    await autosaved(clean);
    clean.documentStore.goToPage(2);
    clean.documentStore.addText("unsaved");
    await autosaved(clean);
    const dirty = await started();
    expect(dirty.project.dirty).toBe(true);
    expect(dirty.documentStore.currentPageIndex).toBe(2);
    expect(dirty.documentStore.currentPage.items).toHaveLength(1);
    // What it differs from is not known: only a save makes it clean.
    dirty.documentStore.removeItem(
      dirty.documentStore.currentPage.items[0]?.id ?? ""
    );
    expect(dirty.project.dirty).toBe(true);
    await dirty.project.save();
    expect(dirty.project.dirty).toBe(false);
  });

  it("brings back a document that was never saved to a file", async () => {
    const first = await started();
    await threePages(first);
    await autosaved(first);

    const app = await started();
    expect(app.project.restored).toEqual({
      kind: "restored",
      droppedPhotos: 0
    });
    expect(app.project.fileName).toBeNull();
    expect(app.project.dirty).toBe(true);
    expect(await trayNames(app)).toEqual(["a", "b", "tray"]);
  });

  it("puts a photo imported just before the end at the end of the tray", async () => {
    const first = await started();
    await importPhotos(first, "a", "b");
    first.files.target = "album.a4p";
    await first.project.save();
    await autosaved(first);
    // Its image is written at once, the document a moment later: too late.
    await first.library.importFrom(sourceOf(image("late-1"), image("late-2")));
    await wait();

    const app = await started();
    // The storage does not know in which order the two came in.
    const names = await trayNames(app);
    expect(names.slice(0, 2)).toEqual(["a", "b"]);
    expect(names.slice(2).sort()).toEqual(["late-1", "late-2"]);
    expect(app.project.dirty).toBe(true);
  });

  it("does not bring back a photo removed from the tray, and deletes its image", async () => {
    const first = await started();
    const [a, b] = await importPhotos(first, "a", "b");
    if (!a || !b) throw new Error("no photos");
    first.documentStore.removeItem(first.library.place(a.id) ?? "");
    first.library.remove(a.id);
    await autosaved(first);
    expect((await storedState(first)).assetIds).toEqual(ids([a, b]));

    const app = await started();
    expect(app.library.photos.map(photo => photo.asset.id)).toEqual([b.id]);
    expect(app.assets.get(a.id)).toBeUndefined();
    const stored = await storedState(app);
    expect(stored.assetIds).toEqual([b.id]);
    expect(stored.document?.hidden).toEqual([]);
  });

  it("tries an image twice", async () => {
    const first = await started();
    await threePages(first);
    await autosaved(first);
    decodeFailures.set("a", 1);

    const app = await started();
    expect(app.project.restored).toEqual({
      kind: "restored",
      droppedPhotos: 0
    });
    expect(await trayNames(app)).toEqual(["a", "b", "tray"]);
  });

  it("leaves out an image that cannot be decoded, with the items that show it", async () => {
    const first = await started();
    const { a } = await threePages(first);
    first.files.target = "album.a4p";
    await first.project.save();
    await autosaved(first);
    decodeFailures.set("a", 2);

    const app = await started();
    expect(app.project.restored).toEqual({
      kind: "restored",
      droppedPhotos: 1
    });
    expect(shape(app.documentStore.pages)).toEqual([
      "portrait:text",
      "landscape:photo",
      "portrait:"
    ]);
    expect(await trayNames(app)).toEqual(["b", "tray"]);
    // It is no longer what the file holds.
    expect(app.project.dirty).toBe(true);
    expect(openBitmaps()).toBe(1);
    const stored = await storedState(app);
    expect(stored.assetIds).not.toContain(a.id);
    expect(shape(stored.document?.pages ?? [])).toEqual([
      "portrait:text",
      "landscape:photo",
      "portrait:"
    ]);
  });

  it("keeps the name and not the file of a document that came back with less", async () => {
    const first = await started();
    await threePages(first);
    first.files.target = "album.a4p";
    await first.project.save();
    await autosaved(first);
    const whole = first.files.disk.get("album.a4p");
    decodeFailures.set("a", 2);

    const app = await started();
    expect(app.project.restored).toMatchObject({ droppedPhotos: 1 });
    expect(app.project.fileName).toBe("album.a4p");
    expect(app.project.fileRef).toBeNull();
    // The permission stays: the user may well choose that file again.
    expect(app.files.calls.filter(call => call.startsWith("forget"))).toEqual(
      []
    );
    expect((await storedState(app)).document?.file).toEqual({
      name: "album.a4p",
      ref: null
    });

    // "Save" asks where, instead of writing what is left over the one
    // whole copy of the document.
    app.files.calls = [];
    app.files.target = null;
    expect(await app.project.save()).toEqual({ kind: "cancelled" });
    expect(app.files.calls).toEqual(["saveAs"]);
    expect(app.files.suggested.at(-1)).toBe("album.a4p");
    expect(app.files.disk.get("album.a4p")).toBe(whole);
  });

  /** Replaces the pages of the record that is stored. */
  async function rewritePages(
    change: (pages: Page[]) => unknown[]
  ): Promise<void> {
    const raw = createAutosaveDb({ factory });
    const loaded = await raw.load();
    if (!loaded.ok || !loaded.value) throw new Error("nothing stored");
    await raw.putDocument({
      ...loaded.value.document,
      pages: change(loaded.value.document.pages) as Page[]
    });
  }

  it("keeps the pages of a work that holds a text no file may hold, cut to what one may", async () => {
    const first = await started();
    await threePages(first);
    first.files.target = "album.a4p";
    await first.project.save();
    await autosaved(first);
    // A text an earlier version let in.
    await rewritePages(pages => {
      const text = pages[0]?.items[1];
      if (text?.type === "text") {
        text.text = "x".repeat(PROJECT_LIMITS.textLength + 1);
      }
      return pages;
    });

    const app = await started();
    expect(app.project.restored).toEqual({
      kind: "restored",
      droppedPhotos: 0,
      partial: true
    });
    expect(shape(app.documentStore.pages)).toEqual([
      "portrait:photo+text",
      "landscape:photo",
      "portrait:"
    ]);
    expect(app.documentStore.currentPageIndex).toBe(1);
    expect(await trayNames(app)).toEqual(["a", "b", "tray"]);
    const text = app.documentStore.pages[0]?.items[1];
    expect(text?.type === "text" && text.text.length).toBe(
      PROJECT_LIMITS.textLength
    );
    expect(app.project.dirty).toBe(true);
    expect(app.project.fileRef).toBeNull();
    // The record still holds the work, and the document can be saved.
    expect(shape((await storedState(app)).document?.pages ?? [])).toEqual([
      "portrait:photo+text",
      "landscape:photo",
      "portrait:"
    ]);
    app.files.target = "cut.a4p";
    expect(await app.project.save()).toMatchObject({ kind: "saved" });
  });

  it("keeps the first pages of a work that has more than a file may hold", async () => {
    const first = await started();
    await threePages(first);
    await autosaved(first);
    await rewritePages(pages => [
      ...pages,
      ...Array.from({ length: PROJECT_LIMITS.pages }, (_, index) => ({
        id: `extra-${index}`,
        orientation: "portrait",
        items: []
      }))
    ]);

    const app = await started();
    expect(app.project.restored).toMatchObject({
      kind: "restored",
      partial: true
    });
    expect(app.documentStore.pageCount).toBe(PROJECT_LIMITS.pages);
    expect(shape(app.documentStore.pages).slice(0, 3)).toEqual([
      "portrait:photo+text",
      "landscape:photo",
      "portrait:"
    ]);
    expect(app.documentStore.canAddPage).toBe(false);
  });

  it("leaves out the items whose image never reached the storage", async () => {
    const first = await started();
    const { a } = await threePages(first);
    await autosaved(first);
    await createAutosaveDb({ factory }).deleteAssets([a.id]);

    const app = await started();
    expect(app.project.restored).toEqual({
      kind: "restored",
      droppedPhotos: 1
    });
    expect(shape(app.documentStore.pages)[0]).toBe("portrait:text");
    expect(await trayNames(app)).toEqual(["b", "tray"]);
  });

  it("keeps the photos when the pages cannot be read", async () => {
    const first = await started();
    await threePages(first);
    await autosaved(first);
    const raw = createAutosaveDb({ factory });
    const loaded = await raw.load();
    if (!loaded.ok || !loaded.value) throw new Error("nothing stored");
    await raw.putDocument({
      ...loaded.value.document,
      pages: [{ id: "bad id!", orientation: "portrait", items: [] }]
    });

    const app = await started();
    expect(app.project.restored).toEqual({ kind: "failed" });
    expect(shape(app.documentStore.pages)).toEqual(["portrait:"]);
    expect(await trayNames(app)).toEqual(["a", "b", "tray"]);
    expect(app.project.dirty).toBe(true);
    expect(app.project.busy).toBe(false);
  });

  it("leaves in the storage a record it could not read, until the user changes the document", async () => {
    const first = await started();
    await threePages(first);
    await autosaved(first);
    const raw = createAutosaveDb({ factory });
    const loaded = await raw.load();
    if (!loaded.ok || !loaded.value) throw new Error("nothing stored");
    await raw.putDocument({
      ...loaded.value.document,
      pages: "what another version made of them" as unknown as Page[]
    });

    // Neither the start nor the app going to the background writes.
    const app = await started();
    expect(app.project.restored).toEqual({ kind: "failed" });
    await autosaved(app);
    expect(app.db.calls).toEqual([]);
    expect((await storedState(app)).document?.pages).toBe(
      "what another version made of them"
    );

    app.documentStore.addText("a new start");
    await autosaved(app);
    expect(shape((await storedState(app)).document?.pages ?? [])).toEqual([
      "portrait:text"
    ]);
  });

  it("leaves that record alone when a save is backed out of, and replaces it when the save is made", async () => {
    const first = await started();
    await threePages(first);
    await autosaved(first);
    const raw = createAutosaveDb({ factory });
    const loaded = await raw.load();
    if (!loaded.ok || !loaded.value) throw new Error("nothing stored");
    await raw.putDocument({
      ...loaded.value.document,
      pages: "what another version made of them" as unknown as Page[]
    });

    const app = await started();
    expect(app.project.restored).toEqual({ kind: "failed" });
    // The dialog is left without a file.
    app.files.target = null;
    expect(await app.project.save()).toEqual({ kind: "cancelled" });
    await autosaved(app);
    expect(app.db.calls).toEqual([]);
    expect((await storedState(app)).document?.pages).toBe(
      "what another version made of them"
    );

    // Saved for good: the document is in a file, and the record says so.
    app.files.target = "start.a4p";
    expect(await app.project.save()).toMatchObject({ kind: "saved" });
    await autosaved(app);
    expect((await storedState(app)).document).toMatchObject({
      file: { name: "start.a4p" },
      dirty: false
    });
    // From then on a save is a save like any other.
    app.db.calls = [];
    expect(await app.project.save()).toMatchObject({ kind: "saved" });
    await app.project.flush();
    expect(
      app.db.calls.flatMap(call =>
        call.op === "putDocument" ? call.document.dirty : []
      )
    ).toEqual([true, false]);
  });

  it("starts empty and says so when the storage cannot be read", async () => {
    const app = start();
    app.db.load = () => Promise.resolve({ ok: false, reason: "unavailable" });
    expect(await app.project.restore()).toEqual({ kind: "failed" });
    expect(app.project.autosaveFailure).toBe("unavailable");
    // No storage at all: no work of an earlier run can be in it.
    expect(app.project.storedWorkUnread).toBe(false);
    expect(app.project.ready).toBe(true);
    expect(app.project.busy).toBe(false);
    expect(app.library.busy).toBe(false);
    // The app works without its autosave.
    app.files.target = "album.a4p";
    app.documentStore.addText("x");
    expect(await app.project.save()).toMatchObject({ kind: "saved" });
  });

  it.each(["failed", "blocked", "quota"] as const)(
    "says that kept work may be unread when the storage answers %s",
    async reason => {
      const app = start();
      app.db.load = () => Promise.resolve({ ok: false, reason });
      expect(await app.project.restore()).toEqual({ kind: "failed" });
      expect(app.project.autosaveFailure).toBe(reason);
      // The storage exists: an earlier work may be in it, not shown.
      expect(app.project.storedWorkUnread).toBe(true);
      expect(app.project.ready).toBe(true);
    }
  );

  it("starts empty when the storage throws", async () => {
    const app = start();
    app.db.load = () => Promise.reject(new Error("broken"));
    expect(await app.project.restore()).toEqual({ kind: "failed" });
    expect(app.project.ready).toBe(true);
    expect(app.project.busy).toBe(false);
    // The work is not kept from here on: the user is told, and told that
    // what the storage holds is not shown.
    expect(app.project.autosaveFailure).toBe("failed");
    expect(app.project.storedWorkUnread).toBe(true);
  });

  it.each([
    [
      "answers that it failed",
      (): ReturnType<AutosaveDb["load"]> =>
        Promise.resolve({ ok: false, reason: "failed" })
    ],
    [
      "throws",
      (): ReturnType<AutosaveDb["load"]> => Promise.reject(new Error("broken"))
    ]
  ])(
    "writes nothing over a work it could not read, when the storage %s",
    async (_how, load) => {
      const first = await started();
      const { a } = await threePages(first);
      await autosaved(first);

      const app = start();
      app.db.load = load;
      expect(await app.project.restore()).toEqual({ kind: "failed" });
      // The app goes to the background, the user edits and imports.
      await app.project.flush();
      app.documentStore.addText("meanwhile");
      await importPhotos(app, "new-1", "new-2");
      app.files.target = "other.a4p";
      await app.project.save();
      await autosaved(app);
      expect(app.db.calls).toEqual([]);

      // The storage reads again at the next start: the work is there.
      const next = await started();
      expect(next.project.restored).toEqual({
        kind: "restored",
        droppedPhotos: 0
      });
      expect(shape(next.documentStore.pages)).toEqual([
        "portrait:photo+text",
        "landscape:photo",
        "portrait:"
      ]);
      expect(next.assets.get(a.id)).toBeDefined();
      expect(await trayNames(next)).toEqual(["a", "b", "tray"]);
    }
  );

  it("keeps a work again once a new document has been written whole", async () => {
    const first = await started();
    await threePages(first);
    await autosaved(first);

    const app = start();
    app.db.load = () => Promise.resolve({ ok: false, reason: "failed" });
    await app.project.restore();
    await app.project.newDocument();
    app.documentStore.addText("kept");
    await autosaved(app);

    expect(app.db.calls.map(call => call.op)).toEqual([
      "replaceAll",
      "putDocument"
    ]);
    const next = await started();
    expect(shape(next.documentStore.pages)).toEqual(["portrait:text"]);
  });

  it("drops a file reference it cannot make sense of, and keeps the name", async () => {
    const first = await started();
    first.files.target = "album.a4p";
    await first.project.save();
    const raw = createAutosaveDb({ factory });
    const loaded = await raw.load();
    if (!loaded.ok || !loaded.value) throw new Error("nothing stored");
    await raw.putDocument({
      ...loaded.value.document,
      file: { name: "album.a4p", ref: { kind: "ios" } }
    });

    const app = await started();
    expect(app.project.fileName).toBe("album.a4p");
    expect(app.project.fileRef).toBeNull();
    app.files.target = "album.a4p";
    await app.project.save();
    expect(app.files.calls.at(-1)).toBe("saveAs");
    expect(app.files.suggested.at(-1)).toBe("album.a4p");
  });
});

describe("the autosave and a swap", () => {
  async function albumFile(): Promise<void> {
    const other = await started();
    await threePages(other);
    other.files.target = "album.a4p";
    await other.project.save();
    factory = new IDBFactory();
    files.calls = [];
  }

  it("writes what was pending of the old document before the new one, and nothing of it after", async () => {
    await albumFile();
    const app = await started();
    const old = await importPhotos(app, "old-1", "old-2");
    app.documentStore.addText("old");
    // Asked for, not written yet.
    void app.project.flush();
    app.documentStore.addText("old, on the timer");
    app.db.calls = [];
    app.files.pick = "album.a4p";
    await app.project.open();
    await wait(DELAY_MS * 4);
    await app.project.flush();

    const swap = app.db.calls.findIndex(call => call.op === "replaceAll");
    expect(swap).toBeGreaterThanOrEqual(0);
    const oldIds = new Set(old.map(asset => asset.id));
    for (const call of app.db.calls.slice(swap)) {
      if (call.op === "putAsset") expect(oldIds.has(call.id)).toBe(false);
      if (call.op === "deleteAssets") {
        throw new Error("the swap itself removes the old images");
      }
      if (call.op === "putDocument" || call.op === "replaceAll") {
        expect(call.document.file?.name).toBe("album.a4p");
        expect(call.document.pages).toHaveLength(3);
      }
    }
    const replaced = app.db.calls[swap];
    expect(replaced).toMatchObject({ ids: app.assets.assets.map(a => a.id) });
    expect(app.db.mostAtOnce).toBe(1);
    const stored = await storedState(app);
    expect(stored.assetIds).toEqual(ids(app.assets.assets));
    expect(stored.document?.pages).toHaveLength(3);
  });

  describe("when the storage cannot take the document that was opened", () => {
    /** Work in the storage, then album.a4p opened over it, unstored. */
    async function openedUnstored(): Promise<App> {
      await albumFile();
      const app = await started();
      const [x, y] = await importPhotos(app, "x", "y");
      app.library.place(x?.id ?? "");
      app.library.place(y?.id ?? "");
      await autosaved(app);
      const replaceAll = app.db.replaceAll.bind(app.db);
      // One transaction with every image of the file: no room for it, and
      // the storage is left as it was.
      app.db.replaceAll = () => Promise.resolve({ ok: false, reason: "quota" });
      app.files.pick = "album.a4p";
      expect(await app.project.open()).toMatchObject({ kind: "opened" });
      await app.project.flush();
      app.db.replaceAll = replaceAll;
      return app;
    }

    it("tells the user, and leaves nothing of the old document under the name of the new one", async () => {
      const app = await openedUnstored();
      expect(app.project.autosaveFailure).toBe("quota");
      expect(app.db.calls.at(-1)).toEqual({ op: "clear" });

      // Whatever is done next writes nothing: a record of this document
      // over the images of the other one would come back as pages without
      // their photos, with the file of this one to save them to.
      app.db.calls = [];
      app.documentStore.goToPage(2);
      app.documentStore.addText("more");
      await importPhotos(app, "late-1", "late-2");
      await autosaved(app);
      expect(app.db.calls).toEqual([]);
      expect(await storedState(app)).toEqual({ document: null, assetIds: [] });

      const next = await started();
      expect(next.project.restored).toEqual({ kind: "empty" });
      expect(next.project.fileRef).toBeNull();
      expect(next.library.photos).toEqual([]);
    });

    it("keeps the work again from the next document that is written whole", async () => {
      const app = await openedUnstored();
      await app.project.newDocument();
      app.documentStore.addText("kept");
      await autosaved(app);

      const next = await started();
      expect(shape(next.documentStore.pages)).toEqual(["portrait:text"]);
    });
  });

  it("writes nothing while the document is being swapped", async () => {
    await albumFile();
    const app = await started();
    await importPhotos(app, "old-1", "old-2");
    await autosaved(app);
    app.db.calls = [];
    app.files.pick = "album.a4p";
    const opening = app.project.open();
    // Flushed again and again, as a page that is being hidden would.
    const poll = setInterval(() => void app.project.flush(), 0);
    await opening;
    clearInterval(poll);
    await autosaved(app);

    // No record of the blank document shown between the two, and no image
    // written or deleted one by one.
    expect(app.db.calls.map(call => call.op)).toEqual(["replaceAll"]);
  });

  it("writes a photo imported right after a swap behind the swap", async () => {
    await albumFile();
    const app = await started();
    let release = (): void => undefined;
    app.db.holdReplace = new Promise(resolve => {
      release = resolve;
    });
    app.db.calls = [];
    app.files.pick = "album.a4p";
    // The editing does not wait for the storage.
    expect(await app.project.open()).toMatchObject({ kind: "opened" });
    expect(app.project.busy).toBe(false);
    const [added] = await importPhotos(app, "new-1", "new-2");
    await wait(DELAY_MS * 3);
    expect(app.db.calls.map(call => call.op)).toEqual(["replaceAll"]);
    release();
    await autosaved(app);

    expect(app.db.calls.map(call => call.op)).toEqual([
      "replaceAll",
      "putAsset",
      "putAsset",
      "putDocument"
    ]);
    const stored = await storedState(app);
    expect(stored.assetIds).toContain(added?.id);
    expect(stored.assetIds).toHaveLength(5);
    expect(stored.document?.tray).toHaveLength(5);
  });

  it("drops the write that was on the timer when a new document starts", async () => {
    const app = await started();
    await importPhotos(app, "old-1", "old-2");
    await autosaved(app);
    app.documentStore.addText("on the timer");
    app.db.calls = [];
    await app.project.newDocument();
    await autosaved(app);

    expect(app.db.calls.map(call => call.op)).toEqual(["replaceAll"]);
    expect((await storedState(app)).document?.pages[0]?.items).toEqual([]);
  });
});
