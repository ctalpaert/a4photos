import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DocumentPdfError, documentPdf } from "../editor/export/document-pdf";
import type { PageRenderer } from "../editor/export/document-pdf";
import { PageRenderError } from "../editor/export/page-render";
import type { Page } from "../editor/types";
import { abortError, isAbortError } from "./abort";
import {
  createNativeDocumentOutput,
  createWebDocumentOutput,
  DocumentOutputError,
  documentOutput,
  WEB_PRINT_LOAD_TIMEOUT_MS
} from "./document-output";
import { JPEG_COLOUR, JPEG_HEIGHT, JPEG_WIDTH } from "./pdf-writer.fixtures";
import {
  BRIDGE_CHUNK_BYTES,
  PDF_FILE_TYPE,
  ProjectFileError
} from "./project-files";
import type {
  ProjectFilePlugin,
  ProjectFiles,
  ProjectFileSource
} from "./project-files";

/** The platform, replaced for the tests. */
const platform = vi.hoisted(() => ({
  name: "web",
  registered: [] as string[],
  plugin: undefined as unknown
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: {
    getPlatform: () => platform.name,
    convertFileSrc: (path: string) => path
  },
  registerPlugin: (name: string) => {
    platform.registered.push(name);
    return platform.plugin;
  }
}));

function bytes(length: number, start = 0): Uint8Array<ArrayBuffer> {
  return Uint8Array.from({ length }, (_, index) => (start + index) % 251);
}

function sourceOf(...chunks: Uint8Array[]): ProjectFileSource {
  // oxlint-disable-next-line require-await
  return async function* () {
    yield* chunks;
  };
}

function nativeFailure(code: string): Error {
  return Object.assign(new Error(code), { code });
}

async function failure(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected a rejection");
}

async function failureKind(promise: Promise<unknown>): Promise<string> {
  const error = await failure(promise);
  if (!(error instanceof DocumentOutputError)) throw error;
  return error.kind;
}

/** Files whose `saveAs` is the test's. */
function fakeFiles(
  saveAs: ProjectFiles["saveAs"],
  canOverwrite = true
): ProjectFiles & { saveAs: ReturnType<typeof vi.fn<ProjectFiles["saveAs"]>> } {
  return {
    canOverwrite,
    pickAndRead: () => Promise.resolve(null),
    saveAs: vi.fn(saveAs),
    saveTo: () => Promise.reject(new Error("not used")),
    forget: () => Promise.resolve()
  };
}

/** The write sessions of the plugin, as far as the print uses them. */
function fakePlugin() {
  const calls: string[] = [];
  const state = {
    calls,
    chunks: [] as Buffer[],
    aborts: [] as Parameters<ProjectFilePlugin["abortWrite"]>[0][],
    printed: [] as Parameters<ProjectFilePlugin["printWritten"]>[0][]
  };
  const unused = (): Promise<never> => Promise.reject(new Error("not used"));
  const plugin = {
    addListener: vi.fn<ProjectFilePlugin["addListener"]>(),
    open: vi.fn<ProjectFilePlugin["open"]>(unused),
    release: vi.fn<ProjectFilePlugin["release"]>(unused),
    create: vi.fn<ProjectFilePlugin["create"]>(unused),
    beginWrite: vi.fn<ProjectFilePlugin["beginWrite"]>(unused),
    finishWrite: vi.fn<ProjectFilePlugin["finishWrite"]>(unused),
    forget: vi.fn<ProjectFilePlugin["forget"]>(unused),
    beginCacheWrite: vi.fn<ProjectFilePlugin["beginCacheWrite"]>(() => {
      calls.push("beginCacheWrite");
      return Promise.resolve({ session: "print-1" });
    }),
    writeChunk: vi.fn<ProjectFilePlugin["writeChunk"]>(({ session, data }) => {
      calls.push(`writeChunk ${session}`);
      state.chunks.push(Buffer.from(data, "base64"));
      return Promise.resolve();
    }),
    printWritten: vi.fn<ProjectFilePlugin["printWritten"]>(options => {
      calls.push("printWritten");
      state.printed.push(options);
      return Promise.resolve();
    }),
    abortWrite: vi.fn<ProjectFilePlugin["abortWrite"]>(options => {
      calls.push("abortWrite");
      state.aborts.push(options);
      return Promise.resolve();
    })
  } satisfies ProjectFilePlugin;
  return { plugin, state };
}

describe("savePdf", () => {
  it("asks the files for a PDF that is kept no hold on", async () => {
    const files = fakeFiles(() =>
      Promise.resolve({ ref: null, name: "Album (1).pdf" })
    );
    const output = createNativeDocumentOutput(fakePlugin().plugin, files);
    const source = sourceOf(bytes(3));
    const controller = new AbortController();

    const saved = await output.savePdf(source, "Album.pdf", {
      signal: controller.signal
    });

    expect(files.saveAs).toHaveBeenCalledWith(source, "Album.pdf", {
      signal: controller.signal,
      type: PDF_FILE_TYPE,
      transient: true
    });
    // The name the provider gave, not the one proposed.
    expect(saved).toEqual({ name: "Album (1).pdf", downloaded: false });
  });

  it("is null when the user backs out", async () => {
    const files = fakeFiles(() => Promise.resolve(null));
    const output = createWebDocumentOutput(files);
    expect(await output.savePdf(sourceOf(), "a.pdf")).toBeNull();
    expect(files.saveAs).toHaveBeenCalledWith(expect.anything(), "a.pdf", {
      type: PDF_FILE_TYPE,
      transient: true
    });
  });

  it("says when the file went to the downloads", async () => {
    const files = fakeFiles(
      () => Promise.resolve({ ref: null, name: "a.pdf" }),
      false
    );
    const output = createWebDocumentOutput(files);
    expect(await output.savePdf(sourceOf(), "a.pdf")).toEqual({
      name: "a.pdf",
      downloaded: true
    });
  });

  it.each([
    ["no-space", "no-space"],
    ["busy", "busy"],
    ["write-failed", "write-failed"],
    ["permission-lost", "write-failed"],
    ["read-failed", "write-failed"]
  ] as const)("maps the files' %s to %s", async (kind, expected) => {
    const cause = new ProjectFileError(kind, "why");
    const files = fakeFiles(() => Promise.reject(cause));
    const output = createNativeDocumentOutput(fakePlugin().plugin, files);
    const error = await failure(output.savePdf(sourceOf(), "a.pdf"));
    expect(error).toBeInstanceOf(DocumentOutputError);
    expect((error as DocumentOutputError).kind).toBe(expected);
    expect((error as DocumentOutputError).cause).toBe(cause);
  });

  it("passes on what the source threw, and an abort", async () => {
    const broken = new Error("page 3 could not be rendered");
    const output = createNativeDocumentOutput(
      fakePlugin().plugin,
      fakeFiles(() => Promise.reject(broken))
    );
    expect(await failure(output.savePdf(sourceOf(), "a.pdf"))).toBe(broken);

    const stopped = createNativeDocumentOutput(
      fakePlugin().plugin,
      fakeFiles(() => Promise.reject(abortError()))
    );
    expect(
      isAbortError(await failure(stopped.savePdf(sourceOf(), "a.pdf")))
    ).toBe(true);
  });

  it("ends as an abort when it was stopped, whatever failed then", async () => {
    const controller = new AbortController();
    const output = createNativeDocumentOutput(
      fakePlugin().plugin,
      fakeFiles(() => {
        controller.abort();
        return Promise.reject(new ProjectFileError("write-failed"));
      })
    );
    const error = await failure(
      output.savePdf(sourceOf(), "a.pdf", { signal: controller.signal })
    );
    expect(isAbortError(error)).toBe(true);
  });
});

describe("native print", () => {
  let fake: ReturnType<typeof fakePlugin>;
  let output: ReturnType<typeof createNativeDocumentOutput>;

  beforeEach(() => {
    fake = fakePlugin();
    output = createNativeDocumentOutput(
      fake.plugin,
      fakeFiles(() => Promise.reject(new Error("not used")))
    );
  });

  it("writes the PDF to a cache session, then starts the print", async () => {
    const content = bytes(BRIDGE_CHUNK_BYTES + 500);
    const seen: (AbortSignal | undefined)[] = [];
    const controller = new AbortController();
    const source: ProjectFileSource = signal => {
      seen.push(signal);
      return sourceOf(content.subarray(0, 1000), content.subarray(1000))();
    };

    const started = await output.print(source, {
      jobName: "Album",
      pageCount: 12,
      signal: controller.signal
    });

    expect(started).toEqual({ kind: "started" });
    expect(fake.state.calls).toEqual([
      "beginCacheWrite",
      "writeChunk print-1",
      "writeChunk print-1",
      "printWritten"
    ]);
    expect(fake.state.chunks.map(chunk => chunk.length)).toEqual([
      BRIDGE_CHUNK_BYTES,
      500
    ]);
    expect(Buffer.concat(fake.state.chunks)).toEqual(Buffer.from(content));
    expect(fake.state.printed).toEqual([
      { session: "print-1", jobName: "Album", pageCount: 12, landscape: false }
    ]);
    expect(seen).toEqual([controller.signal]);
    // The file never goes to a document, and is not sent a second time.
    expect(fake.plugin.finishWrite).not.toHaveBeenCalled();
    expect(fake.plugin.create).not.toHaveBeenCalled();
    expect(fake.plugin.abortWrite).not.toHaveBeenCalled();
  });

  it("wants portrait sheets, or a landscape paper for a document that is all landscape", () => {
    expect(output.printSheet(["portrait"])).toBe("portrait");
    expect(output.printSheet(["portrait", "landscape"])).toBe("portrait");
    expect(output.printSheet(["landscape", "portrait"])).toBe("portrait");
    expect(output.printSheet(["landscape", "landscape"])).toBe("landscape");
    expect(output.printSheet([])).toBe("portrait");
  });

  it.each([
    ["landscape", true],
    ["portrait", false],
    [null, false]
  ] as const)("opens the dialog for a %s sheet", async (sheet, landscape) => {
    await output.print(sourceOf(bytes(3)), {
      jobName: "Album",
      pageCount: 2,
      sheet
    });

    expect(fake.state.printed).toEqual([
      { session: "print-1", jobName: "Album", pageCount: 2, landscape }
    ]);
  });

  it("does not call the source before the session is open", async () => {
    fake.plugin.beginCacheWrite.mockRejectedValue(nativeFailure("BUSY"));
    const source = vi.fn(sourceOf(bytes(1)));
    expect(
      await failureKind(output.print(source, { jobName: "a", pageCount: 1 }))
    ).toBe("busy");
    expect(source).not.toHaveBeenCalled();
    expect(fake.plugin.abortWrite).not.toHaveBeenCalled();
  });

  it("gives the file up when stopped between chunks, and never prints", async () => {
    const controller = new AbortController();
    const source: ProjectFileSource = async function* () {
      yield bytes(BRIDGE_CHUNK_BYTES);
      await Promise.resolve();
      controller.abort();
      yield bytes(BRIDGE_CHUNK_BYTES);
    };

    const error = await failure(
      output.print(source, {
        jobName: "a",
        pageCount: 2,
        signal: controller.signal
      })
    );

    expect(isAbortError(error)).toBe(true);
    expect(fake.state.aborts).toEqual([{ session: "print-1" }]);
    expect(fake.plugin.printWritten).not.toHaveBeenCalled();
  });

  it("does nothing when already stopped", async () => {
    const error = await failure(
      output.print(sourceOf(bytes(1)), {
        jobName: "a",
        pageCount: 1,
        signal: AbortSignal.abort()
      })
    );
    expect(isAbortError(error)).toBe(true);
    expect(fake.state.calls).toEqual([]);
  });

  it("does not print when stopped as the last chunk is written", async () => {
    const controller = new AbortController();
    const write = fake.plugin.writeChunk.getMockImplementation()!;
    fake.plugin.writeChunk.mockImplementation(options => {
      controller.abort();
      return write(options);
    });
    const error = await failure(
      output.print(sourceOf(bytes(10)), {
        jobName: "a",
        pageCount: 1,
        signal: controller.signal
      })
    );
    expect(isAbortError(error)).toBe(true);
    expect(fake.plugin.printWritten).not.toHaveBeenCalled();
    expect(fake.state.aborts).toEqual([{ session: "print-1" }]);
  });

  it("passes on what the source threw, after giving the file up", async () => {
    const broken = new Error("page 2 could not be rendered");
    const source: ProjectFileSource = async function* () {
      yield bytes(10);
      await Promise.resolve();
      throw broken;
    };
    expect(
      await failure(output.print(source, { jobName: "a", pageCount: 2 }))
    ).toBe(broken);
    expect(fake.state.aborts).toEqual([{ session: "print-1" }]);
    expect(fake.plugin.printWritten).not.toHaveBeenCalled();
  });

  it.each([
    ["NO_SPACE", "no-space"],
    ["WRITE_FAILED", "write-failed"],
    ["BUSY", "busy"],
    ["SOMETHING_ELSE", "write-failed"]
  ])("maps %s at the opening of the session to %s", async (code, kind) => {
    fake.plugin.beginCacheWrite.mockRejectedValue(nativeFailure(code));
    expect(
      await failureKind(
        output.print(sourceOf(bytes(1)), { jobName: "a", pageCount: 1 })
      )
    ).toBe(kind);
  });

  it.each([
    ["NO_SPACE", "no-space"],
    ["WRITE_FAILED", "write-failed"],
    ["UNKNOWN_SESSION", "write-failed"]
  ])("maps %s on a chunk to %s", async (code, kind) => {
    fake.plugin.writeChunk.mockRejectedValue(nativeFailure(code));
    expect(
      await failureKind(
        output.print(sourceOf(bytes(1)), { jobName: "a", pageCount: 1 })
      )
    ).toBe(kind);
    expect(fake.state.aborts).toEqual([{ session: "print-1" }]);
    expect(fake.plugin.printWritten).not.toHaveBeenCalled();
  });

  it.each([
    ["NO_PRINT_SERVICE", "no-print-service"],
    ["PRINT_FAILED", "print-failed"],
    ["UNKNOWN_SESSION", "print-failed"],
    ["NO_SPACE", "no-space"]
  ])("maps %s at the print to %s", async (code, kind) => {
    fake.plugin.printWritten.mockRejectedValue(nativeFailure(code));
    expect(
      await failureKind(
        output.print(sourceOf(bytes(1)), { jobName: "a", pageCount: 1 })
      )
    ).toBe(kind);
  });

  it("fails as it would even when the cleanup fails too", async () => {
    fake.plugin.writeChunk.mockRejectedValue(nativeFailure("NO_SPACE"));
    fake.plugin.abortWrite.mockRejectedValue(new Error("gone"));
    expect(
      await failureKind(
        output.print(sourceOf(bytes(1)), { jobName: "a", pageCount: 1 })
      )
    ).toBe("no-space");
  });
});

// The whole chain a print goes through on Android, the page images and the
// plugin aside: the document as a PDF, cut to the size of the bridge writes.
describe("native print of a document", () => {
  const date = new Date(Date.UTC(2026, 11, 27, 12, 0, 0));
  const pages: Page[] = (["portrait", "landscape", "portrait"] as const).map(
    (orientation, index) => ({ id: `page-${index}`, orientation, items: [] })
  );
  /**
   * A page image of the weight of a real one, which is more than a bridge
   * write: the picture, then filler (what follows the end of a JPEG is
   * nobody's business here).
   */
  function pageImage(index: number): Uint8Array<ArrayBuffer> {
    const jpeg = new Uint8Array(JPEG_COLOUR.length + 1_500_000 + index);
    jpeg.set(JPEG_COLOUR);
    jpeg.set(
      bytes(jpeg.length - JPEG_COLOUR.length, index),
      JPEG_COLOUR.length
    );
    return jpeg;
  }

  it("sends the PDF as it is written, a page being made only once the one before has gone", async () => {
    const fake = fakePlugin();
    const output = createNativeDocumentOutput(
      fake.plugin,
      fakeFiles(() => Promise.reject(new Error("not used")))
    );
    /** Bytes the plugin had when the render of each page started. */
    const sentBefore: number[] = [];
    const render: PageRenderer = page => {
      sentBefore.push(
        fake.state.chunks.reduce((sum, chunk) => sum + chunk.length, 0)
      );
      const landscape = page.orientation === "landscape";
      return Promise.resolve({
        jpeg: pageImage(pages.indexOf(page)),
        width: JPEG_WIDTH,
        height: JPEG_HEIGHT,
        widthMm: landscape ? 297 : 210,
        heightMm: landscape ? 210 : 297
      });
    };
    const source: ProjectFileSource = signal =>
      documentPdf(pages, render, {
        ...(signal && { signal }),
        title: "Album",
        creationDate: date
      });

    const started = await output.print(source, {
      jobName: "Album",
      pageCount: pages.length
    });

    expect(started).toEqual({ kind: "started" });
    const expected: Buffer[] = [];
    for await (const chunk of documentPdf(pages, render, {
      title: "Album",
      creationDate: date
    })) {
      expected.push(Buffer.from(chunk));
    }
    const file = Buffer.concat(fake.state.chunks);
    expect(file.equals(Buffer.concat(expected))).toBe(true);
    expect(file.subarray(0, 8).toString("latin1")).toBe("%PDF-1.4");
    expect(file.subarray(-6).toString("latin1")).toBe("%%EOF\n");
    // Never more than a bridge write at a time, whatever a page weighs.
    const sizes = fake.state.chunks.map(chunk => chunk.length);
    expect(sizes.slice(0, -1).every(size => size === BRIDGE_CHUNK_BYTES)).toBe(
      true
    );
    expect(sizes.at(-1)).toBeLessThanOrEqual(BRIDGE_CHUNK_BYTES);
    // Nothing is rendered ahead: when a page is asked for, all of the pages
    // before it has been handed over, but for the write being filled.
    expect(sentBefore[0]).toBe(0);
    for (const [index, sent] of sentBefore.entries()) {
      const before = pages
        .slice(0, index)
        .reduce((sum, _page, at) => sum + pageImage(at).length, 0);
      expect(sent).toBeGreaterThan(before - BRIDGE_CHUNK_BYTES);
    }
    expect(fake.state.calls.at(-1)).toBe("printWritten");
    expect(fake.state.aborts).toEqual([]);
  });

  it("leaves no file when a page cannot be rendered, and says which", async () => {
    const fake = fakePlugin();
    const output = createNativeDocumentOutput(
      fake.plugin,
      fakeFiles(() => Promise.reject(new Error("not used")))
    );
    const render: PageRenderer = page =>
      page === pages[1]
        ? Promise.reject(new PageRenderError("photo-unreadable"))
        : Promise.resolve({
            jpeg: pageImage(0),
            width: JPEG_WIDTH,
            height: JPEG_HEIGHT,
            widthMm: 210,
            heightMm: 297
          });

    const error = await failure(
      output.print(() => documentPdf(pages, render), {
        jobName: "Album",
        pageCount: pages.length
      })
    );

    expect(error).toBeInstanceOf(DocumentPdfError);
    expect((error as DocumentPdfError).page).toBe(2);
    expect(fake.state.aborts).toEqual([{ session: "print-1" }]);
    expect(fake.plugin.printWritten).not.toHaveBeenCalled();
  });
});

describe("web print", () => {
  // Properties, not methods: the tests look at them on their own.
  type FakeView = { focus: () => void; print: () => void };

  class FakeFrame {
    style = { cssText: "" };
    src = "";
    attributes = new Map<string, string>();
    attached = false;
    removed = false;
    listeners = new Map<string, () => void>();
    view: FakeView | null = {
      focus: vi.fn(),
      print: vi.fn()
    };
    get contentWindow(): FakeView | null {
      return this.view;
    }
    setAttribute(name: string, value: string): void {
      this.attributes.set(name, value);
    }
    addEventListener(type: string, listener: () => void): void {
      this.listeners.set(type, listener);
    }
    remove(): void {
      this.attached = false;
      this.removed = true;
    }
    fire(type: string): void {
      this.listeners.get(type)?.();
    }
  }

  function setup() {
    const frames: FakeFrame[] = [];
    const blobs = new Map<string, Blob>();
    const revoked: string[] = [];
    const opened: [string, string][] = [];
    const page = { blocksPopups: false, tags: [] as string[] };
    const output = createWebDocumentOutput(
      fakeFiles(() => Promise.reject(new Error("not used"))),
      {
        document: {
          createElement: (tag: string) => {
            page.tags.push(tag);
            const frame = new FakeFrame();
            frames.push(frame);
            return frame;
          },
          body: {
            appendChild: (frame: FakeFrame) => {
              frame.attached = true;
              return frame;
            }
          }
        },
        createObjectURL: blob => {
          const url = `blob:${blobs.size + 1}`;
          blobs.set(url, blob);
          return url;
        },
        revokeObjectURL: url => {
          revoked.push(url);
        },
        open: (url, target) => {
          opened.push([url, target]);
          return page.blocksPopups ? null : {};
        }
      }
    );
    return { output, frames, blobs, revoked, opened, page };
  }

  /** Lets the source be read up to the frame. */
  async function settle(): Promise<void> {
    await vi.advanceTimersByTimeAsync(0);
  }

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("lets every page keep its own sheet", () => {
    const output = createWebDocumentOutput(
      fakeFiles(() => Promise.reject(new Error("not used")))
    );

    expect(output.printSheet(["landscape", "portrait"])).toBeNull();
    expect(output.printSheet(["landscape"])).toBeNull();
  });

  it("prints the PDF from a hidden frame", async () => {
    const { output, frames, blobs, revoked, opened, page } = setup();
    // The same buffer given twice, as a writer that reuses it would.
    const buffer = bytes(4);
    const source: ProjectFileSource = async function* () {
      yield buffer;
      await Promise.resolve();
      buffer.fill(9);
      yield buffer;
    };

    const pending = output.print(source, { jobName: "a", pageCount: 1 });
    await settle();
    const frame = frames[0]!;
    expect(page.tags).toEqual(["iframe"]);
    expect(frame.attached).toBe(true);
    // Laid out, or the browser prints nothing of it.
    expect(frame.style.cssText).toContain("visibility:hidden");
    expect(frame.style.cssText).not.toContain("display");
    expect(frame.view?.print).not.toHaveBeenCalled();
    frame.fire("load");

    expect(await pending).toEqual({ kind: "started" });
    expect(frame.view?.focus).toHaveBeenCalledTimes(1);
    expect(frame.view?.print).toHaveBeenCalledTimes(1);
    const blob = blobs.get(frame.src)!;
    expect(blob.type).toBe("application/pdf");
    expect([...new Uint8Array(await blob.arrayBuffer())]).toEqual([
      0, 1, 2, 3, 9, 9, 9, 9
    ]);
    // The print dialog reads them for as long as it is open.
    expect(frame.attached).toBe(true);
    expect(revoked).toEqual([]);
    expect(opened).toEqual([]);
  });

  it("drops the frame and the file of the previous print", async () => {
    const { output, frames, revoked } = setup();
    const first = output.print(sourceOf(bytes(1)), {
      jobName: "a",
      pageCount: 1
    });
    await settle();
    frames[0]!.fire("load");
    await first;

    const second = output.print(sourceOf(bytes(2)), {
      jobName: "a",
      pageCount: 1
    });
    await settle();
    expect(frames[0]!.removed).toBe(true);
    expect(revoked).toEqual(["blob:1"]);
    frames[1]!.fire("load");
    expect(await second).toEqual({ kind: "started" });
    expect(frames[1]!.attached).toBe(true);
  });

  it("offers the PDF in a tab when the frame cannot print", async () => {
    const { output, frames, opened, revoked, page } = setup();
    const pending = output.print(sourceOf(bytes(1)), {
      jobName: "a",
      pageCount: 1
    });
    await settle();
    const frame = frames[0]!;
    frame.view = {
      focus: vi.fn(),
      print: () => {
        throw new DOMException("cross-origin viewer", "SecurityError");
      }
    };
    frame.fire("load");

    const started = await pending;
    if (started.kind !== "manual") throw new Error("expected a manual print");
    expect(frame.removed).toBe(true);
    // The file is what the tab shows.
    expect(revoked).toEqual([]);
    expect(opened).toEqual([]);
    expect(started.open()).toBe(true);
    expect(opened).toEqual([["blob:1", "_blank"]]);
    page.blocksPopups = true;
    expect(started.open()).toBe(false);
  });

  it("offers the PDF in a tab when the frame has no window", async () => {
    const { output, frames } = setup();
    const pending = output.print(sourceOf(bytes(1)), {
      jobName: "a",
      pageCount: 1
    });
    await settle();
    frames[0]!.view = null;
    frames[0]!.fire("load");
    expect((await pending).kind).toBe("manual");
  });

  it("offers the PDF in a tab when the frame does not load in time", async () => {
    const { output, frames } = setup();
    const pending = output.print(sourceOf(bytes(1)), {
      jobName: "a",
      pageCount: 1
    });
    await settle();
    await vi.advanceTimersByTimeAsync(WEB_PRINT_LOAD_TIMEOUT_MS);
    const started = await pending;
    expect(started.kind).toBe("manual");
    // A frame that loads late must not open a print dialog over the notice.
    const print = frames[0]!.view!.print;
    frames[0]!.fire("load");
    expect(print).not.toHaveBeenCalled();
  });

  it("drops the file of a manual print at the next one", async () => {
    const { output, frames, revoked } = setup();
    const first = output.print(sourceOf(bytes(1)), {
      jobName: "a",
      pageCount: 1
    });
    await settle();
    frames[0]!.fire("error");
    expect((await first).kind).toBe("manual");

    const second = output.print(sourceOf(bytes(1)), {
      jobName: "a",
      pageCount: 1
    });
    await settle();
    expect(revoked).toEqual(["blob:1"]);
    frames[1]!.fire("load");
    await second;
  });

  it("makes no frame when the source fails or the print is stopped", async () => {
    const { output, frames, blobs } = setup();
    const broken = new Error("page 2 could not be rendered");
    const source: ProjectFileSource = async function* () {
      yield bytes(1);
      await Promise.resolve();
      throw broken;
    };
    expect(
      await failure(output.print(source, { jobName: "a", pageCount: 1 }))
    ).toBe(broken);
    const error = await failure(
      output.print(sourceOf(bytes(1)), {
        jobName: "a",
        pageCount: 1,
        signal: AbortSignal.abort()
      })
    );
    expect(isAbortError(error)).toBe(true);
    expect(frames).toEqual([]);
    expect(blobs.size).toBe(0);
  });

  it("gives up the frame and the file when stopped while it loads", async () => {
    const { output, frames, revoked } = setup();
    const controller = new AbortController();
    const pending = output.print(sourceOf(bytes(1)), {
      jobName: "a",
      pageCount: 1,
      signal: controller.signal
    });
    const caught = failure(pending);
    await settle();
    controller.abort();
    expect(isAbortError(await caught)).toBe(true);
    expect(frames[0]!.removed).toBe(true);
    expect(revoked).toEqual(["blob:1"]);
    frames[0]!.fire("load");
    expect(frames[0]!.view?.print).not.toHaveBeenCalled();
  });
});

describe("documentOutput", () => {
  it("is the plugin on Android, shared with the files", async () => {
    const fake = fakePlugin();
    platform.plugin = fake.plugin;
    platform.name = "android";
    try {
      expect(
        await documentOutput.print(sourceOf(bytes(3)), {
          jobName: "Album",
          pageCount: 1
        })
      ).toEqual({ kind: "started" });
      expect(fake.state.printed).toHaveLength(1);
      expect(documentOutput.printSheet(["landscape"])).toBe("landscape");

      fake.plugin.create.mockResolvedValue({ cancelled: true });
      expect(await documentOutput.savePdf(sourceOf(), "Album.pdf")).toBeNull();
      expect(fake.plugin.create).toHaveBeenCalledWith({
        suggestedName: "Album.pdf",
        mimeType: "application/pdf",
        persist: false
      });
      // One plugin for both: a write session is the plugin's, not the caller's.
      expect(platform.registered).toEqual(["ProjectFile"]);
    } finally {
      platform.name = "web";
    }
  });
});
