import { defineStore } from "pinia";
import { computed, nextTick, ref, shallowRef, watch } from "vue";

import { browserPageRenderDeps } from "@/editor/export/browser-deps";
import {
  documentPdf,
  DocumentPdfError,
  pdfFileName,
  printJobName
} from "@/editor/export/document-pdf";
import type { DocumentPdfOptions } from "@/editor/export/document-pdf";
import { renderPageJpeg } from "@/editor/export/page-render";
import type { PhotoDecodePlan } from "@/editor/export/photo-decode";
import {
  buildProjectFile,
  PROJECT_EXTENSION,
  PROJECT_LIMITS,
  removeAssetItems,
  salvageProject,
  suggestedProjectName
} from "@/editor/project-schema";
import type { Asset, Page } from "@/editor/types";
import { isAbortError } from "@/services/abort";
import { autosaveDb } from "@/services/autosave-db";
import type {
  AutosaveDb,
  AutosaveDocument,
  AutosaveFailure,
  AutosaveResult
} from "@/services/autosave-db";
import {
  DocumentOutputError,
  documentOutput
} from "@/services/document-output";
import type { DocumentOutput, PrintSheet } from "@/services/document-output";
import { PdfWriterError } from "@/services/pdf-writer";
import {
  ProjectArchiveError,
  readProjectArchive,
  writeProjectArchive
} from "@/services/project-archive";
import {
  isProjectFileRef,
  ProjectFileError,
  projectFiles,
  sameProjectFile
} from "@/services/project-files";
import type {
  OpenedProjectFile,
  ProjectFileRef,
  ProjectFiles,
  ProjectFileSource,
  ProjectFileTarget
} from "@/services/project-files";

import { useAssetStore } from "./assets";
import type { PreparedAsset } from "./assets";
import { useDocumentStore } from "./document";
import { useEditorUiStore } from "./editor-ui";
import { useLibraryStore } from "./library";
import { useViewStore } from "./view";

export type ProjectActivity =
  | "restoring"
  | "opening"
  | "saving"
  | "exporting"
  | "printing";

/**
 * How far a long operation is. `total` 0: not known (the user is choosing a
 * file, the file is being read or finished). Restoring and opening count
 * photos; saving counts percent of 100; exporting and printing say the page
 * being prepared, from 1, of how many.
 */
export interface ProjectProgress {
  activity: ProjectActivity;
  done: number;
  total: number;
}

export type ProjectFailure =
  | "not-an-archive"
  | "unsupported-version"
  | "invalid"
  | "too-large"
  | "missing-image"
  /** An image of the file cannot be decoded, or is not the declared size. */
  | "unreadable-image"
  | "read-failed"
  | "write-failed"
  | "no-space"
  | "unknown";

/** `busy`: something else was running, nothing was done. */
export type OpenResult =
  | { kind: "opened"; name: string }
  | { kind: "cancelled" }
  | { kind: "busy" }
  | { kind: "failed"; reason: ProjectFailure };

/** `downloaded`: the file went to the downloads; there is none to write back to. */
export type SaveResult =
  | { kind: "saved"; name: string; downloaded: boolean }
  | { kind: "cancelled" }
  | { kind: "busy" }
  | { kind: "failed"; reason: ProjectFailure };

/** Why the PDF of the document could not be made, written or printed. */
export type OutputFailure =
  /** A photo of the page could not be read from its original. */
  | "photo-unreadable"
  /** The page could not be drawn or encoded: memory, mostly. */
  | "render-failed"
  | "no-space"
  | "write-failed"
  | "no-print-service"
  | "print-failed"
  | "unknown";

/** `page`: the page that could not be prepared, counted from 1. */
export type ExportResult =
  | { kind: "exported"; name: string; downloaded: boolean }
  | { kind: "cancelled" }
  | { kind: "busy" }
  | { kind: "failed"; reason: OutputFailure; page?: number };

/**
 * `started`: the print dialog of the system is there, and the rest is the
 * system's. `manual`: the browser would not print by itself; `open` shows
 * the PDF in a new tab, must be called from a click, and gives false when
 * the tab was blocked.
 */
export type PrintResult =
  | { kind: "started" }
  | { kind: "manual"; open(): boolean }
  | { kind: "cancelled" }
  | { kind: "busy" }
  | { kind: "failed"; reason: OutputFailure; page?: number };

/** The part of the asset store the pages are rendered from. */
export interface PdfAssets {
  get(id: string): Asset | undefined;
  exportBitmap(id: string, plan: PhotoDecodePlan): Promise<ImageBitmap>;
}

/**
 * `droppedPhotos`: photo items left out, because their photo could not be
 * decoded or was not there. `partial`: something else of the pages could
 * not be kept (see salvageProject). `failed`: what was kept could not be
 * read; the pages are empty, and the photos that could still be read are in
 * the tray.
 */
export type RestoreResult =
  | { kind: "restored"; droppedPhotos: number; partial?: boolean }
  | { kind: "empty" }
  | { kind: "failed" };

/** What the store works with; faked in the tests. */
export interface ProjectServices {
  files: ProjectFiles;
  db: AutosaveDb;
  readArchive: typeof readProjectArchive;
  writeArchive: typeof writeProjectArchive;
  /** Where the PDF of the document goes: a file, or the print dialog. */
  output: DocumentOutput;
  /** The PDF of pages, each rendered when its bytes are asked for. */
  pdf(
    pages: readonly Page[],
    assets: PdfAssets,
    options: DocumentPdfOptions
  ): AsyncIterable<Uint8Array>;
  now: () => number;
  /** For tests: AUTOSAVE_DELAY_MS otherwise. */
  autosaveDelayMs?: number;
}

/** Quiet time after a change before the document is written to the autosave. */
export const AUTOSAVE_DELAY_MS = 1000;

/** What a saved asset says of itself, before its image is decoded. */
type AssetRecord = Asset;

interface Replacement {
  pages: Page[];
  pageIndex: number;
  /** The pages are not those of the file, if any. */
  modified: boolean;
  /** Registered in this order, which is the order of the tray. */
  prepared: readonly PreparedAsset[];
  file: { name: string; ref: ProjectFileRef | null } | null;
  /** The tray as it was last saved; the one just loaded when left out. */
  savedTray?: readonly string[];
}

function trayKeyOf(ids: readonly string[]): string {
  // Ids hold no comma (see project-schema).
  return ids.join(",");
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

/** Ids of the assets the photo items of pages that were not validated yet name. */
function namedAssets(pages: unknown): Set<string> {
  const ids = new Set<string>();
  if (!Array.isArray(pages)) return ids;
  for (const page of pages as unknown[]) {
    const items =
      typeof page === "object" && page !== null
        ? (page as { items?: unknown }).items
        : null;
    if (!Array.isArray(items)) continue;
    for (const item of items as unknown[]) {
      if (typeof item !== "object" || item === null) continue;
      const { type, assetId } = item as { type?: unknown; assetId?: unknown };
      if (type === "photo" && typeof assetId === "string") ids.add(assetId);
    }
  }
  return ids;
}

function isAssetRecord(value: unknown): value is AssetRecord {
  if (typeof value !== "object" || value === null) return false;
  const record = value as { id?: unknown; blob?: unknown };
  return typeof record.id === "string" && record.blob instanceof Blob;
}

function openFailure(error: unknown): ProjectFailure {
  if (error instanceof ProjectArchiveError) return error.kind;
  if (error instanceof ProjectFileError) {
    // no-space: the device has no room for the copy the file is read from.
    return error.kind === "too-large" || error.kind === "no-space"
      ? error.kind
      : "read-failed";
  }
  return "unknown";
}

function saveFailure(error: unknown): ProjectFailure {
  // What the document holds cannot be written as a file that opens again.
  if (error instanceof ProjectArchiveError) return error.kind;
  if (error instanceof ProjectFileError) {
    return error.kind === "no-space" ? "no-space" : "write-failed";
  }
  return "unknown";
}

function outputFailure(error: unknown): {
  reason: OutputFailure;
  page?: number;
} {
  if (error instanceof DocumentPdfError) {
    const { kind } = error.cause;
    return {
      // To the user a photo that is not there and one that cannot be read
      // are the same: the photo of that page has to go, or come again.
      reason:
        kind === "photo-missing" || kind === "photo-unreadable"
          ? "photo-unreadable"
          : "render-failed",
      page: error.page
    };
  }
  if (error instanceof DocumentOutputError) {
    // "busy" is told apart by the caller: nothing was done.
    return { reason: error.kind === "busy" ? "unknown" : error.kind };
  }
  // The image of a page is not one a PDF can hold: the encoder's doing.
  if (error instanceof PdfWriterError) {
    return {
      reason: "render-failed",
      ...(error.page !== undefined && { page: error.page })
    };
  }
  return { reason: "unknown" };
}

/**
 * The document as a whole: the file it belongs to, opening and saving it,
 * starting a new one, and the copy of the work in progress that survives
 * closing the app (autosave).
 *
 * No action asks about unsaved changes: the caller does, before.
 *
 * A function of the services so that the tests can fake them.
 */
export function defineProjectStore(services: ProjectServices) {
  return defineStore("project", () => {
    const { files, db } = services;
    const assetStore = useAssetStore();
    const documentStore = useDocumentStore();
    const editorUi = useEditorUiStore();
    const library = useLibraryStore();
    const view = useViewStore();

    /** Name of the file the document belongs to; null for one never saved. */
    const fileName = ref<string | null>(null);
    /** What "Save" writes back to, when the platform has such a thing. */
    const fileRef = shallowRef<ProjectFileRef | null>(null);

    // The store starts busy: until what was kept of the last run is back,
    // nothing may be edited, imported or written to the autosave, or the
    // empty document of the start would take the place of that work.
    const progress = ref<ProjectProgress | null>({
      activity: "restoring",
      done: 0,
      total: 0
    });
    /** A new document is being made: too short for a progress. */
    const working = ref(false);
    const busy = computed(() => progress.value !== null || working.value);
    library.lock();

    /** What was kept of the last run is back, or there was nothing. */
    const ready = ref(false);
    /** How the restore ended; null until it has. */
    const restored = shallowRef<RestoreResult | null>(null);

    /**
     * New and Open can start: not busy, and no import is reading photos (a
     * visit to Google Photos is one from its first moment). The library is
     * only locked while this store is busy.
     */
    const canReplace = computed(() => !busy.value && !library.busy);

    /** Set at the first autosave failure and never cleared: one notice. */
    const autosaveFailure = ref<AutosaveFailure | null>(null);
    /**
     * The autosave failed at the start, on a storage that is there and
     * could not be read: work of an earlier run may be in it, which is not
     * shown. Set before `autosaveFailure`, for the one notice to say it.
     */
    const storedWorkUnread = ref(false);

    const trayIds = computed(() => library.photos.map(photo => photo.asset.id));
    const trayKey = computed(() => trayKeyOf(trayIds.value));
    /** The tray at the last save, open or new. */
    const savedTrayKey = ref("");

    /**
     * The pages, or the photos of the tray and their order, are not those
     * of the last save to a file, the last open or the last "new".
     */
    const dirty = computed(
      () => documentStore.modified || trayKey.value !== savedTrayKey.value
    );

    /** Aborted to stop the open or the save in progress. */
    let stopping: AbortController | null = null;

    // --- Autosave -------------------------------------------------------

    /** The document is being swapped: nothing of it goes to the autosave. */
    let replacing = false;
    /** Assets the autosave holds, or is about to. */
    let stored = new Set<string>();
    let timer: ReturnType<typeof setTimeout> | null = null;
    /** The last document record handed to the autosave, without its date. */
    let lastWritten: string | null = null;
    // One chain for every write: an asset is there before the record that
    // names it, and what was asked before a swap is done before it.
    let chain: Promise<void> = Promise.resolve();
    /**
     * The storage does not hold this document, and nothing of it is written
     * there: what it holds could not be read (the first change would take
     * its place), or could not be replaced when the document was (a record
     * of this document over the images of the other one would come back as
     * pages without their photos). Until a new or an opened document is
     * written whole; the user was told that the work is no longer kept.
     */
    let detached = false;

    /**
     * What was kept was read, and nothing could be made of its pages: it
     * stays in the storage as it is until the user changes the document.
     */
    let keptUnread = false;

    /** Counts the rewrites: only the last one says whether it is detached. */
    let rewrites = 0;

    function enqueue(
      write: () => Promise<AutosaveResult<unknown>>,
      options: { whole?: boolean } = {}
    ): Promise<void> {
      chain = chain.then(async () => {
        // Looked at when its turn comes: a rewrite asked before may just
        // have failed.
        if (detached && options.whole !== true) return;
        let failure: AutosaveFailure | null = null;
        try {
          const result = await write();
          if (!result.ok) failure = result.reason;
        } catch {
          failure = "failed";
        }
        // Only the first failure is told: editing goes on without autosave.
        if (failure !== null && autosaveFailure.value === null) {
          autosaveFailure.value = failure;
        }
      });
      return chain;
    }

    function documentRecord(): AutosaveDocument {
      const name = fileName.value;
      return {
        version: 1,
        // A copy made of plain objects: a reactive proxy cannot be stored.
        pages: documentStore.toProject().pages,
        currentPageIndex: documentStore.currentPageIndex,
        tray: [...trayIds.value],
        hidden: [...library.hiddenIds],
        file: name === null ? null : { name, ref: fileRef.value },
        dirty: dirty.value,
        savedAt: services.now()
      };
    }

    function recordKey(record: AutosaveDocument): string {
      const { file } = record;
      return JSON.stringify([
        record.pages,
        record.currentPageIndex,
        record.tray,
        record.hidden,
        // A file handle has no JSON form: one handle is told from another
        // by the swap or the save that changes it, which write on their own.
        file === null ? null : [file.name, file.ref !== null],
        record.dirty
      ]);
    }

    function cancelTimer(): void {
      if (timer !== null) clearTimeout(timer);
      timer = null;
    }

    function writeDocument(force = false): void {
      cancelTimer();
      if (!ready.value || replacing || detached) return;
      const record = documentRecord();
      const key = recordKey(record);
      if (!force && key === lastWritten) return;
      lastWritten = key;
      keptUnread = false;
      void enqueue(() => db.putDocument(record));
    }

    function scheduleDocument(): void {
      if (!ready.value || replacing) return;
      cancelTimer();
      timer = setTimeout(() => {
        timer = null;
        writeDocument();
      }, services.autosaveDelayMs ?? AUTOSAVE_DELAY_MS);
    }

    /**
     * Writes the document record now, when it is not the one last written:
     * the app goes to the background, and may never come back. A gesture in
     * progress is written as it is. Resolves when every write asked so far
     * is over; never rejects.
     */
    function flush(): Promise<void> {
      writeDocument();
      return chain;
    }

    // An image is written when its asset shows up, once: it is large and
    // never changes. Synchronous, so that the write is asked before the one
    // of a document that names the asset.
    watch(
      () => assetStore.assets,
      assets => {
        if (!ready.value || replacing || detached) return;
        const present = new Set<string>();
        for (const asset of assets) {
          present.add(asset.id);
          if (stored.has(asset.id)) continue;
          stored.add(asset.id);
          void enqueue(() => db.putAsset(asset));
        }
        const gone = [...stored].filter(id => !present.has(id));
        if (gone.length === 0) return;
        for (const id of gone) stored.delete(id);
        void enqueue(() => db.deleteAssets(gone));
      },
      { flush: "sync" }
    );

    watch(
      [
        () => documentStore.revision,
        () => documentStore.currentPageIndex,
        trayKey,
        () => library.hiddenIds,
        fileName,
        dirty
      ],
      scheduleDocument
    );

    // --- Replacing the document -----------------------------------------

    /**
     * Puts another document in the place of the one that is open. Nothing
     * here can fail: whatever could (reading, validating, decoding) was done
     * before, so that a document is either swapped whole or left as it was.
     *
     * @returns the assets now registered
     */
    async function replace(next: Replacement): Promise<Asset[]> {
      replacing = true;
      // What was waiting to be written is of the document that goes.
      cancelTimer();
      try {
        editorUi.settleEdits();
        // The canvas must let go of its bitmaps before the asset store
        // closes them (a closed bitmap makes the Konva draw throw): it is
        // first shown a blank page, and given the time to render it.
        documentStore.loadProject({ version: 1, pages: [] });
        await nextTick();
        await nextTick();
        assetStore.replaceAll(next.prepared);
        library.reset();
        documentStore.loadProject(
          { version: 1, pages: next.pages },
          { pageIndex: next.pageIndex, modified: next.modified }
        );
        // The store does it when the page changes; said here as well, for
        // the page that has the id and the index of the one it replaces.
        view.zoomToFit();
        fileName.value = next.file?.name ?? null;
        fileRef.value = next.file?.ref ?? null;
        savedTrayKey.value =
          next.savedTray === undefined
            ? trayKey.value
            : trayKeyOf(next.savedTray);
        const assets = next.prepared.map(prepared => prepared.asset);
        stored = new Set(assets.map(asset => asset.id));
        return assets;
      } finally {
        replacing = false;
      }
    }

    /**
     * The whole autosave is rewritten: nothing is left of the old document.
     * When that fails (every image of a large file in one transaction: the
     * storage may have no room), the storage still holds the old document:
     * it is emptied, and left alone from then on (see `detached`).
     */
    function rewriteAutosave(assets: readonly Asset[]): void {
      const record = documentRecord();
      lastWritten = recordKey(record);
      keptUnread = false;
      const mine = ++rewrites;
      detached = false;
      void enqueue(
        async () => {
          let result: AutosaveResult<unknown>;
          try {
            result = await db.replaceAll(record, assets);
          } catch {
            result = { ok: false, reason: "failed" };
          }
          if (!result.ok) {
            // A later rewrite, already asked for, has its own say.
            if (mine === rewrites) detached = true;
            // Nothing at the next start, rather than the old document
            // under the name of this one.
            await db.clear().catch(() => undefined);
          }
          return result;
        },
        { whole: true }
      );
    }

    function forgetUnless(
      old: ProjectFileRef | null,
      kept: ProjectFileRef | null
    ): void {
      // The same file opened or saved again must keep the permission.
      if (old !== null && !sameProjectFile(old, kept)) void files.forget(old);
    }

    function discardAll(prepared: Iterable<PreparedAsset>): void {
      for (const one of prepared) assetStore.discard(one);
    }

    /**
     * Decodes the images of a document, one at a time, those of the page
     * shown first and with their display bitmap. An image that cannot be
     * decoded, or whose size is not the recorded one (its crops would be
     * wrong), is tried `attempts` times, then left out of the result.
     */
    async function prepareAll(
      records: readonly AssetRecord[],
      pages: readonly Page[],
      pageIndex: number,
      options: {
        activity: ProjectActivity;
        attempts: number;
        signal?: AbortSignal;
        /** Called with the image that could not be decoded; throws to stop. */
        onFailure: (record: AssetRecord) => void;
      }
    ): Promise<Map<string, PreparedAsset>> {
      const shown = new Set<string>();
      for (const item of pages[pageIndex]?.items ?? []) {
        if (item.type === "photo") shown.add(item.assetId);
      }
      const ordered = [
        ...records.filter(record => shown.has(record.id)),
        ...records.filter(record => !shown.has(record.id))
      ];
      const prepared = new Map<string, PreparedAsset>();
      const tell = (done: number): void => {
        progress.value = {
          activity: options.activity,
          done,
          total: ordered.length
        };
      };
      try {
        tell(0);
        for (const [index, record] of ordered.entries()) {
          let made: PreparedAsset | null = null;
          for (
            let attempt = 0;
            attempt < options.attempts && !made;
            attempt++
          ) {
            options.signal?.throwIfAborted();
            try {
              const one = await assetStore.prepare(
                record.blob,
                {
                  id: record.id,
                  name: record.name,
                  source: record.source,
                  ...(record.sourceId !== undefined && {
                    sourceId: record.sourceId
                  })
                },
                { prime: shown.has(record.id) }
              );
              if (
                one.asset.width === record.width &&
                one.asset.height === record.height
              ) {
                made = one;
              } else {
                assetStore.discard(one);
              }
            } catch {
              // Tried again, or told below.
            }
          }
          if (made) prepared.set(record.id, made);
          // Stopped while the image was being decoded.
          options.signal?.throwIfAborted();
          if (!made) options.onFailure(record);
          tell(index + 1);
        }
        return prepared;
      } catch (error) {
        discardAll(prepared.values());
        throw error;
      }
    }

    // --- Restore --------------------------------------------------------

    async function runRestore(): Promise<RestoreResult> {
      const loaded = await db.load();
      if (!loaded.ok) {
        // Nothing was read: what is there may be read at another start,
        // and must not be replaced by the empty document of this one.
        detached = true;
        // "unavailable" is a device with no storage at all, which never
        // kept anything. Any other reason is a storage that exists and
        // was not read: an earlier work may be in it.
        storedWorkUnread.value = loaded.reason !== "unavailable";
        autosaveFailure.value ??= loaded.reason;
        return { kind: "failed" };
      }
      if (loaded.value === null) return { kind: "empty" };

      // What comes back from the storage is no more trusted than a file.
      const { document: saved } = loaded.value;
      const records = new Map<string, AssetRecord>();
      for (const asset of loaded.value.assets as unknown[]) {
        if (isAssetRecord(asset)) records.set(asset.id, asset);
      }
      const tray = stringList(saved.tray);
      const hidden = new Set(stringList(saved.hidden));
      const inTray = new Set(tray);
      // A photo removed from the tray that no page shows is not brought
      // back (see below), and is not checked either: what is left of many
      // such photos must not count against the limits of a document.
      const named = namedAssets(saved.pages);
      const inputs = [...records.values()]
        .filter(({ id }) => inTray.has(id) || named.has(id) || !hidden.has(id))
        .map(({ blob, ...rest }) => ({ ...rest, type: blob.type }));

      let dropped = 0;
      let partial = false;
      let pages: Page[];
      let unreadable = false;
      try {
        // A page may name an image that never reached the storage (it was
        // full): the rest of the work is still worth having.
        const missing = new Set([...named].filter(id => !records.has(id)));
        const kept =
          missing.size > 0
            ? removeAssetItems(saved.pages, missing).pages
            : saved.pages;
        pages = buildProjectFile({
          pages: kept,
          currentPageIndex: 0,
          assets: inputs
        }).pages;
        dropped += missing.size;
      } catch {
        // Something of it is not what a document may hold (the editor let
        // it in, or another version wrote it): what is, is kept.
        const salvaged = salvageProject({ pages: saved.pages, assets: inputs });
        pages = salvaged.pages;
        dropped = salvaged.droppedPhotos;
        partial = salvaged.partial;
        // An image that no file could hold would make every save fail.
        for (const { id } of inputs) {
          if (!salvaged.assetIds.has(id)) records.delete(id);
        }
        if (pages.length === 0) {
          // The pages are lost; the photos are not, and come back in the
          // tray.
          unreadable = true;
          dropped = 0;
          partial = false;
        }
      }

      const used = namedAssets(pages);
      // The tray in its order, then what is in neither list: a photo
      // imported less than a second before the app was closed. A photo
      // removed from the tray that no page shows is not brought back: the
      // undo history it was kept for is gone.
      const wanted = [
        ...tray.filter(id => records.has(id)),
        ...[...records.keys()].filter(
          id => !inTray.has(id) && (used.has(id) || !hidden.has(id))
        )
      ];
      const order = [...new Set(wanted)];
      const pageIndex =
        Number.isInteger(saved.currentPageIndex) && pages.length > 0
          ? Math.min(Math.max(saved.currentPageIndex, 0), pages.length - 1)
          : 0;

      const failed = new Set<string>();
      const prepared = await prepareAll(
        order.flatMap(id => records.get(id) ?? []),
        pages,
        pageIndex,
        {
          activity: "restoring",
          attempts: 2,
          onFailure: record => failed.add(record.id)
        }
      );
      dropped += failed.size;
      if (failed.size > 0) pages = removeAssetItems(pages, failed).pages;

      // A document that came back with less than its file holds keeps the
      // name of the file and not the file: "Save" then asks where to write,
      // instead of writing what is left over the only whole copy. The
      // permission on the file is kept, for the user to choose it again.
      const whole = dropped === 0 && !partial && !unreadable;
      const file =
        typeof saved.file?.name === "string"
          ? {
              name: saved.file.name,
              ref:
                whole && isProjectFileRef(saved.file.ref)
                  ? saved.file.ref
                  : null
            }
          : null;
      const assets = await replace({
        pages,
        pageIndex,
        modified: saved.dirty !== false || !whole,
        prepared: order.flatMap(id => prepared.get(id) ?? []),
        file,
        savedTray: tray
      });

      // The images are in the storage already: only what was left out goes.
      if (unreadable) {
        keptUnread = true;
        return { kind: "failed" };
      }
      const kept = new Set(assets.map(asset => asset.id));
      const gone = [
        ...new Set([
          ...records.keys(),
          ...(loaded.value.assets as unknown[]).flatMap(asset =>
            isAssetRecord(asset) ? asset.id : []
          )
        ])
      ].filter(id => !kept.has(id));
      if (gone.length > 0) void enqueue(() => db.deleteAssets(gone));
      return {
        kind: "restored",
        droppedPhotos: dropped,
        ...(partial && { partial })
      };
    }

    let restoring: Promise<RestoreResult> | null = null;

    /**
     * Brings back what was kept of the last run. Called once, when the app
     * starts; called again, it gives the same answer. Never rejects.
     */
    function restore(): Promise<RestoreResult> {
      restoring ??= runRestore()
        .catch((): RestoreResult => {
          // Something that should never fail did, with what was kept still
          // in the storage: it is not replaced by the document of this
          // start, and the user is told that the work is not kept.
          detached = true;
          storedWorkUnread.value = true;
          autosaveFailure.value ??= "failed";
          return { kind: "failed" };
        })
        .then(result => {
          progress.value = null;
          library.unlock();
          ready.value = true;
          if (result.kind === "empty") {
            // A record from the first moment: a photo imported before the
            // first write of the document is then found at the next start.
            rewriteAutosave([]);
          } else if (keptUnread) {
            // Taken as written: neither now nor when the app goes to the
            // background does the empty document replace what could not
            // be read. The first change of the user does.
            lastWritten = recordKey(documentRecord());
          } else if (autosaveFailure.value === null) {
            writeDocument(true);
          }
          restored.value = result;
          void db.requestPersistence().catch(() => false);
          return result;
        });
      return restoring;
    }

    // --- New, open, save ------------------------------------------------

    /**
     * An empty document in the place of the one that is open; false when it
     * could not start (see canReplace).
     */
    async function newDocument(): Promise<boolean> {
      if (!canReplace.value) return false;
      working.value = true;
      library.lock();
      try {
        const old = fileRef.value;
        await replace({
          pages: [],
          pageIndex: 0,
          modified: false,
          prepared: [],
          file: null
        });
        rewriteAutosave([]);
        forgetUnless(old, null);
        return true;
      } finally {
        library.unlock();
        working.value = false;
      }
    }

    /**
     * Lets the user choose a file and opens it. The document that is open
     * stays exactly as it was unless the whole file could be read, checked
     * and decoded. Call it from the click or key handler itself: a browser
     * only shows its file dialog there.
     */
    /**
     * @param options.incoming the document another app asked the app to
     *   show, without a dialog (files.onIncoming); "cancelled" when there
     *   is none.
     */
    async function open(
      options: { incoming?: boolean } = {}
    ): Promise<OpenResult> {
      if (!canReplace.value) return { kind: "busy" };
      const stop = new AbortController();
      stopping = stop;
      progress.value = { activity: "opening", done: 0, total: 0 };
      library.lock();
      let opened: OpenedProjectFile | null = null;
      let swapped = false;
      try {
        // No await before this call: see above.
        opened = await files.pickAndRead({
          maxBytes: PROJECT_LIMITS.archiveBytes,
          signal: stop.signal,
          ...(options.incoming === true && { incoming: true })
        });
        if (!opened) return { kind: "cancelled" };
        const content = await services.readArchive(opened.blob, {
          signal: stop.signal
        });
        // The images were copied out of the file: its bytes need not stay
        // in memory while they are decoded.
        // A provider may not tell the name of its document.
        const name = opened.name || `A4 Photos${PROJECT_EXTENSION}`;
        opened = { ref: opened.ref, name, blob: new Blob([]) };
        const pageIndex = content.currentPageIndex;
        const prepared = await prepareAll(
          content.assets,
          content.pages,
          pageIndex,
          {
            activity: "opening",
            attempts: 1,
            signal: stop.signal,
            onFailure(record) {
              throw new ProjectArchiveUnreadable(record.id);
            }
          }
        );
        const old = fileRef.value;
        swapped = true;
        const assets = await replace({
          pages: content.pages,
          pageIndex,
          modified: false,
          // The order of the file is the order of the tray.
          prepared: content.assets.flatMap(
            asset => prepared.get(asset.id) ?? []
          ),
          file: { name, ref: opened.ref }
        });
        rewriteAutosave(assets);
        forgetUnless(old, opened.ref);
        return { kind: "opened", name };
      } catch (error) {
        // The permission taken on a file that was not opened is given back.
        if (opened && !swapped) forgetUnless(opened.ref, fileRef.value);
        if (isAbortError(error)) return { kind: "cancelled" };
        if (error instanceof ProjectFileError && error.kind === "busy") {
          return { kind: "busy" };
        }
        if (error instanceof ProjectArchiveUnreadable) {
          return { kind: "failed", reason: "unreadable-image" };
        }
        return { kind: "failed", reason: openFailure(error) };
      } finally {
        if (stopping === stop) stopping = null;
        progress.value = null;
        library.unlock();
      }
    }

    /**
     * Writes the document to its file, or to one the user chooses when it
     * has none, or when its file can no longer be written to. What is
     * written is the document as it is at the call, a text being typed and
     * a gesture in progress included. Call it from the click or key handler
     * itself: a browser only shows its file dialog there.
     *
     * An import may be running: the photos it has brought in so far are in
     * the file, and the ones that come after leave the document modified.
     */
    async function save(): Promise<SaveResult> {
      if (busy.value) return { kind: "busy" };
      editorUi.settleEdits();
      documentStore.commit();
      const content = {
        pages: documentStore.toProject().pages,
        assets: library.photos.map(photo => photo.asset),
        currentPageIndex: documentStore.currentPageIndex
      };
      const revision = documentStore.revision;
      const tray = trayKey.value;
      const old = fileRef.value;

      const stop = new AbortController();
      stopping = stop;
      const tell = (fraction: number): void => {
        // A word that comes after the end must not bring the progress back.
        if (stopping !== stop) return;
        progress.value = {
          activity: "saving",
          done: Math.min(Math.max(Math.round(fraction * 100), 0), 100),
          total: 100
        };
      };
      tell(0);
      const source: ProjectFileSource = signal =>
        services.writeArchive(content, {
          signal: signal ?? stop.signal,
          onProgress: tell
        });
      const ask = (): Promise<ProjectFileTarget | null> =>
        files.saveAs(
          source,
          fileName.value ?? suggestedProjectName(new Date(services.now())),
          { signal: stop.signal }
        );
      // The file is emptied before it is written again (Android has no
      // other way): should the app die meanwhile, the next start must not
      // take the document for one that is safe in its file. The record is
      // written again, as it really is, when the save is over.
      // Not over a record that could not be read and is still there: the
      // user has changed nothing yet, and a save they back out of is no
      // change either.
      const unread = keptUnread && recordKey(documentRecord()) === lastWritten;
      if (!unread) {
        const atRisk: AutosaveDocument = { ...documentRecord(), dirty: true };
        void enqueue(() => db.putDocument(atRisk));
      }
      try {
        // No await before the first call to the file service: see above.
        const target = await (old && files.canOverwrite
          ? files
              .saveTo(old, source, { signal: stop.signal })
              .catch((error: unknown) => {
                // The file is gone, or the permission is: the user says
                // where the document goes now.
                if (
                  error instanceof ProjectFileError &&
                  error.kind === "permission-lost"
                ) {
                  tell(0);
                  return ask();
                }
                throw error;
              })
          : ask());
        if (!target) return { kind: "cancelled" };
        // A provider may not tell the name of its document.
        const name =
          target.name ||
          fileName.value ||
          suggestedProjectName(new Date(services.now()));

        // The document may have changed while it was written (an import
        // that ended): what is saved is what was written.
        if (documentStore.revision === revision) documentStore.markSaved();
        else documentStore.markSaved(content.pages);
        savedTrayKey.value = tray;
        fileName.value = name;
        fileRef.value = target.ref;
        forgetUnless(old, target.ref);
        return {
          kind: "saved",
          name,
          downloaded: !files.canOverwrite
        };
      } catch (error) {
        if (isAbortError(error)) return { kind: "cancelled" };
        if (error instanceof ProjectFileError && error.kind === "busy") {
          return { kind: "busy" };
        }
        // The file may have been emptied and only partly written again:
        // the failure does not tell. The document is in no file for sure,
        // so that leaving it asks first, even if it had no change before.
        documentStore.markUnsaved();
        return { kind: "failed", reason: saveFailure(error) };
      } finally {
        if (stopping === stop) stopping = null;
        progress.value = null;
        // Not waited for: the file is written, or not, whatever the
        // autosave does. Over a record that could not be read, only if
        // the save changed something (a name, a file).
        writeDocument(!unread);
      }
    }

    // --- PDF and print -------------------------------------------------

    /**
     * Runs what makes the PDF of the whole document and sends it somewhere:
     * the document as it is at the call, a text being typed and a crop in
     * progress included. Nothing else may run meanwhile (the editor is
     * blocked, the library locked): a page at print size and the original
     * of a photo leave a phone no memory to share. The document, its file
     * and what the autosave holds are left as they are.
     *
     * Rejects as `send` does; false when it could not start.
     */
    async function output<T>(
      activity: "exporting" | "printing",
      send: (
        source: ProjectFileSource,
        pages: readonly Page[],
        signal: AbortSignal,
        sheet: PrintSheet | null
      ) => Promise<T>
    ): Promise<{ started: true; value: T } | { started: false }> {
      if (!canReplace.value) return { started: false };
      editorUi.settleEdits();
      documentStore.commit();
      // A copy: the pages rendered are those of this moment.
      const pages = documentStore.toProject().pages;
      const stop = new AbortController();
      stopping = stop;
      const tell = (done: number, total: number): void => {
        // A word that comes after the end must not bring the progress back.
        if (stopping !== stop) return;
        progress.value = { activity, done, total };
      };
      tell(0, 0);
      library.lock();
      // The display bitmaps no page shows are given back before the canvas
      // of a page (35 MB) and the originals are asked for.
      const shown = new Set<string>();
      for (const item of documentStore.currentPage.items) {
        if (item.type === "photo") shown.add(item.assetId);
      }
      assetStore.trimDisplay(shown, 0);
      const title = printJobName(fileName.value, new Date(services.now()));
      // Only a print may have one paper for all its pages; the pages of an
      // exported file are each turned as they are in the document.
      const sheet =
        activity === "printing"
          ? services.output.printSheet(pages.map(page => page.orientation))
          : null;
      const source: ProjectFileSource = async function* (signal) {
        yield* services.pdf(pages, assetStore, {
          signal: signal ?? stop.signal,
          onPage: tell,
          title,
          creationDate: new Date(services.now()),
          ...(sheet === "portrait" && { portraitSheets: true })
        });
        // Every page is made: what is left (the copy to the chosen file,
        // the print dialog) has no count.
        tell(0, 0);
      };
      try {
        // No await before this call: a browser only shows its file dialog
        // from the click or the key press itself.
        return {
          started: true,
          value: await send(source, pages, stop.signal, sheet)
        };
      } finally {
        if (stopping === stop) stopping = null;
        progress.value = null;
        library.unlock();
      }
    }

    function outputFailed(
      error: unknown
    ):
      | { kind: "cancelled" }
      | { kind: "busy" }
      | { kind: "failed"; reason: OutputFailure; page?: number } {
      if (isAbortError(error)) return { kind: "cancelled" };
      if (error instanceof DocumentOutputError && error.kind === "busy") {
        return { kind: "busy" };
      }
      return { kind: "failed", ...outputFailure(error) };
    }

    /**
     * Lets the user say where the PDF of the document goes, and writes it
     * there. Call it from the click or key handler itself: a browser only
     * shows its file dialog there. Never rejects.
     */
    async function exportPdf(): Promise<ExportResult> {
      try {
        const done = await output("exporting", (source, _pages, signal) =>
          services.output.savePdf(
            source,
            pdfFileName(fileName.value, new Date(services.now())),
            { signal }
          )
        );
        if (!done.started) return { kind: "busy" };
        if (done.value === null) return { kind: "cancelled" };
        const { name, downloaded } = done.value;
        return {
          kind: "exported",
          // A provider may not tell the name of its document.
          name: name || pdfFileName(fileName.value, new Date(services.now())),
          downloaded
        };
      } catch (error) {
        return outputFailed(error);
      }
    }

    /**
     * Makes the PDF of the document and hands it to the print dialog of the
     * system. Never rejects.
     */
    async function print(): Promise<PrintResult> {
      try {
        const done = await output("printing", (source, pages, signal, sheet) =>
          services.output.print(source, {
            jobName: printJobName(fileName.value, new Date(services.now())),
            pageCount: pages.length,
            sheet,
            signal
          })
        );
        return done.started ? done.value : { kind: "busy" };
      } catch (error) {
        return outputFailed(error);
      }
    }

    /**
     * Stops the open, the save, the export or the print in progress, as far
     * as it can be: a document that is being swapped in, or a file whose
     * last bytes are being written, goes to its end.
     */
    function cancel(): void {
      stopping?.abort();
    }

    return {
      fileName,
      fileRef,
      dirty,
      progress,
      busy,
      canReplace,
      autosaveFailure,
      storedWorkUnread,
      ready,
      restored,
      restore,
      newDocument,
      open,
      save,
      exportPdf,
      print,
      cancel,
      flush
    };
  });
}

/** An image of a file being opened could not be decoded. */
class ProjectArchiveUnreadable extends Error {
  constructor(assetId: string) {
    super(`unreadable image: ${assetId}`);
    this.name = "ProjectArchiveUnreadable";
  }
}

export const useProjectStore = defineProjectStore({
  files: projectFiles,
  db: autosaveDb,
  readArchive: readProjectArchive,
  writeArchive: writeProjectArchive,
  output: documentOutput,
  pdf: (pages, assets, options) =>
    documentPdf(
      pages,
      (page, render) =>
        renderPageJpeg(page, browserPageRenderDeps(assets), render),
      options
    ),
  now: () => Date.now()
});
