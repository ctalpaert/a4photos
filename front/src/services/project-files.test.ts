import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isAbortError } from "./abort";
import {
  BRIDGE_CHUNK_BYTES,
  bytesToBase64,
  createNativeProjectFiles,
  createWebProjectFiles,
  isProjectFileRef,
  PDF_FILE_TYPE,
  PROJECT_FILE_TYPE,
  ProjectFileError,
  projectFiles,
  rechunk,
  sameProjectFile,
  sendChunks
} from "./project-files";
import type {
  ProjectFilePlugin,
  ProjectFileRef,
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
    convertFileSrc: (path: string) =>
      `https://localhost/_capacitor_file_${path}`
  },
  registerPlugin: (name: string) => {
    platform.registered.push(name);
    return platform.plugin;
  }
}));

function bytes(length: number, start = 0): Uint8Array<ArrayBuffer> {
  return Uint8Array.from({ length }, (_, index) => (start + index) % 251);
}

/** A source that gives these chunks, at each call. */
function sourceOf(...chunks: Uint8Array[]): ProjectFileSource {
  // oxlint-disable-next-line require-await
  return async function* () {
    yield* chunks;
  };
}

async function collect(source: AsyncIterable<Uint8Array>): Promise<number[][]> {
  const chunks: number[][] = [];
  for await (const chunk of source) chunks.push([...chunk]);
  return chunks;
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
  if (!(error instanceof ProjectFileError)) throw error;
  return error.kind;
}

describe("bytesToBase64", () => {
  it("encodes as Buffer does, whatever the length", () => {
    for (const length of [0, 1, 2, 3, 4, 0x8000 - 1, 0x8000, 0x8000 + 1]) {
      const data = bytes(length, 7);
      expect(bytesToBase64(data)).toBe(Buffer.from(data).toString("base64"));
    }
  });

  it("encodes every byte value", () => {
    const data = Uint8Array.from({ length: 256 }, (_, index) => index);
    expect(bytesToBase64(data)).toBe(Buffer.from(data).toString("base64"));
  });

  it("encodes a whole bridge chunk without padding", () => {
    const encoded = bytesToBase64(bytes(BRIDGE_CHUNK_BYTES));
    expect(BRIDGE_CHUNK_BYTES % 3).toBe(0);
    expect(encoded).toHaveLength((BRIDGE_CHUNK_BYTES / 3) * 4);
    expect(encoded.endsWith("=")).toBe(false);
  });

  it("encodes a view of a larger buffer, not the buffer", () => {
    const view = bytes(10).subarray(2, 5);
    expect(bytesToBase64(view)).toBe(Buffer.from([2, 3, 4]).toString("base64"));
  });
});

describe("rechunk", () => {
  it("regroups small chunks, the last one shorter", async () => {
    const source = sourceOf(bytes(3), bytes(0), bytes(4, 3), bytes(3, 7))();
    expect(await collect(rechunk(source, 4))).toEqual([
      [0, 1, 2, 3],
      [4, 5, 6, 7],
      [8, 9]
    ]);
  });

  it("splits a large chunk", async () => {
    expect(await collect(rechunk(sourceOf(bytes(7))(), 3))).toEqual([
      [0, 1, 2],
      [3, 4, 5],
      [6]
    ]);
  });

  it("gives nothing for an empty source, and no empty last chunk", async () => {
    expect(await collect(rechunk(sourceOf()(), 4))).toEqual([]);
    expect(await collect(rechunk(sourceOf(bytes(8))(), 4))).toHaveLength(2);
  });

  it("gives chunks that do not share a buffer", async () => {
    const chunks: Uint8Array[] = [];
    for await (const chunk of rechunk(sourceOf(bytes(6))(), 2)) {
      chunks.push(chunk);
    }
    expect(new Set(chunks.map(chunk => chunk.buffer)).size).toBe(3);
  });

  it("refuses a size that makes no chunk", async () => {
    await expect(collect(rechunk(sourceOf(bytes(1))(), 0))).rejects.toThrow(
      RangeError
    );
  });

  it("passes on the error of its source", async () => {
    const broken: ProjectFileSource = async function* () {
      yield bytes(1);
      await Promise.resolve();
      throw new Error("broken source");
    };
    await expect(collect(rechunk(broken(), 4))).rejects.toThrow(
      "broken source"
    );
  });
});

/** A file handle of the File System Access API, in memory. */
class FakeHandle {
  readonly kind = "file";
  content: Uint8Array = new Uint8Array();
  permission: "granted" | "denied" | "prompt" = "granted";
  afterRequest: "granted" | "denied" = "granted";
  removed = false;
  aborted = false;
  /** Errors the next operations end with. */
  failCreateWritable: unknown;
  failWrite: unknown;
  failClose: unknown;
  requestPermission?: () => Promise<string>;

  constructor(
    readonly name: string,
    content?: Uint8Array
  ) {
    if (content) this.content = content;
    this.requestPermission = () => {
      this.permission = this.afterRequest;
      return Promise.resolve(this.permission);
    };
  }

  getFile(): Promise<File> {
    return Promise.resolve(new File([new Uint8Array(this.content)], this.name));
  }

  queryPermission(): Promise<string> {
    return Promise.resolve(this.permission);
  }

  remove(): Promise<void> {
    this.removed = true;
    return Promise.resolve();
  }

  createWritable(): Promise<unknown> {
    if (this.failCreateWritable !== undefined) {
      return Promise.reject(this.failCreateWritable);
    }
    const written: number[] = [];
    return Promise.resolve({
      write: (chunk: Uint8Array) => {
        if (this.failWrite !== undefined) return Promise.reject(this.failWrite);
        written.push(...chunk);
        return Promise.resolve();
      },
      // As the browser does: the file only changes when the stream closes.
      close: () => {
        if (this.failClose !== undefined) return Promise.reject(this.failClose);
        this.content = Uint8Array.from(written);
        return Promise.resolve();
      },
      abort: () => {
        this.aborted = true;
        return Promise.resolve();
      }
    });
  }

  get handle(): FileSystemFileHandle {
    return this as unknown as FileSystemFileHandle;
  }

  get ref(): ProjectFileRef {
    return { kind: "web", handle: this.handle };
  }
}

function domError(name: string): DOMException {
  return new DOMException(name, name);
}

describe("sendChunks", () => {
  it("sends whole bridge chunks in base64, in order", async () => {
    const content = bytes(BRIDGE_CHUNK_BYTES + 10);
    const sent: { session: string; data: string }[] = [];
    await sendChunks(
      {
        writeChunk: options => {
          sent.push(options);
          return Promise.resolve();
        }
      },
      "s1",
      sourceOf(content.subarray(0, 100), content.subarray(100))()
    );
    expect(sent.map(chunk => chunk.session)).toEqual(["s1", "s1"]);
    expect(
      Buffer.concat(sent.map(chunk => Buffer.from(chunk.data, "base64")))
    ).toEqual(Buffer.from(content));
    expect(Buffer.from(sent[0]!.data, "base64")).toHaveLength(
      BRIDGE_CHUNK_BYTES
    );
  });

  it("stops at the abort, before the next chunk is sent", async () => {
    const controller = new AbortController();
    const writeChunk = vi.fn(() => {
      controller.abort();
      return Promise.resolve();
    });
    const error = await failure(
      sendChunks(
        { writeChunk },
        "s1",
        sourceOf(bytes(BRIDGE_CHUNK_BYTES * 2))(),
        controller.signal
      )
    );
    expect(isAbortError(error)).toBe(true);
    expect(writeChunk).toHaveBeenCalledTimes(1);
  });

  it("makes a ProjectFileError of a chunk the plugin refuses", async () => {
    const writeChunk = (): Promise<void> =>
      Promise.reject(nativeFailure("NO_SPACE"));
    expect(
      await failureKind(sendChunks({ writeChunk }, "s1", sourceOf(bytes(1))()))
    ).toBe("no-space");
  });

  it("passes on what the source throws", async () => {
    const broken = new Error("page 3");
    const source: ProjectFileSource = async function* () {
      yield bytes(1);
      await Promise.resolve();
      throw broken;
    };
    const writeChunk = vi.fn(() => Promise.resolve());
    expect(await failure(sendChunks({ writeChunk }, "s1", source()))).toBe(
      broken
    );
    expect(writeChunk).not.toHaveBeenCalled();
  });
});

describe("isProjectFileRef", () => {
  it("accepts the two kinds of reference", () => {
    expect(isProjectFileRef({ kind: "android", uri: "content://a/1" })).toBe(
      true
    );
    expect(isProjectFileRef(new FakeHandle("a.a4p").ref)).toBe(true);
  });

  it("refuses anything else", () => {
    for (const value of [
      null,
      undefined,
      "content://a/1",
      {},
      { kind: "android" },
      { kind: "android", uri: "" },
      { kind: "android", uri: 3 },
      { kind: "web" },
      { kind: "web", handle: null },
      { kind: "web", handle: { kind: "directory", name: "a" } },
      { kind: "web", handle: { kind: "file", name: "a" } },
      { kind: "ios", uri: "file:///a" }
    ]) {
      expect(isProjectFileRef(value)).toBe(false);
    }
  });
});

describe("sameProjectFile", () => {
  it("compares URIs and handles", () => {
    const one = new FakeHandle("a.a4p");
    const other = new FakeHandle("a.a4p");
    expect(sameProjectFile(null, null)).toBe(true);
    expect(sameProjectFile(null, one.ref)).toBe(false);
    expect(sameProjectFile(one.ref, null)).toBe(false);
    expect(sameProjectFile(one.ref, one.ref)).toBe(true);
    expect(sameProjectFile(one.ref, other.ref)).toBe(false);
    expect(
      sameProjectFile(
        { kind: "android", uri: "content://a/1" },
        { kind: "android", uri: "content://a/1" }
      )
    ).toBe(true);
    expect(
      sameProjectFile(
        { kind: "android", uri: "content://a/1" },
        { kind: "android", uri: "content://a/2" }
      )
    ).toBe(false);
    expect(
      sameProjectFile({ kind: "android", uri: "content://a/1" }, one.ref)
    ).toBe(false);
  });
});

/** ProjectFilePlugin.java, in memory. */
function fakePlugin() {
  const state = {
    /** What each document holds; a document `create` made is there, empty. */
    documents: new Map<string, Uint8Array>(),
    names: new Map<string, string>(),
    /** Cache copies not released yet. */
    cache: new Set<string>(),
    /** Chunks of the sessions that are open. */
    sessions: new Map<string, { uri: string; chunks: string[] }>(),
    forgotten: [] as string[],
    deleted: [] as string[],
    aborts: [] as Parameters<ProjectFilePlugin["abortWrite"]>[0][],
    chunkSizes: [] as number[],
    next: 0
  };
  const plugin = {
    addListener: vi.fn<ProjectFilePlugin["addListener"]>(),
    open: vi.fn<ProjectFilePlugin["open"]>(),
    release: vi.fn<ProjectFilePlugin["release"]>(({ path }) => {
      state.cache.delete(path);
      return Promise.resolve();
    }),
    create: vi.fn<ProjectFilePlugin["create"]>(({ suggestedName }) => {
      const uri = `content://docs/${++state.next}`;
      state.documents.set(uri, new Uint8Array());
      state.names.set(uri, suggestedName);
      return Promise.resolve({ uri, name: suggestedName });
    }),
    beginWrite: vi.fn<ProjectFilePlugin["beginWrite"]>(({ uri }) => {
      const session = `session-${++state.next}`;
      state.sessions.set(session, { uri, chunks: [] });
      return Promise.resolve({ session });
    }),
    writeChunk: vi.fn<ProjectFilePlugin["writeChunk"]>(({ session, data }) => {
      const open = state.sessions.get(session);
      if (!open) return Promise.reject(nativeFailure("UNKNOWN_SESSION"));
      open.chunks.push(data);
      state.chunkSizes.push(Buffer.from(data, "base64").length);
      return Promise.resolve();
    }),
    finishWrite: vi.fn<ProjectFilePlugin["finishWrite"]>(({ session }) => {
      const open = state.sessions.get(session);
      if (!open) return Promise.reject(nativeFailure("UNKNOWN_SESSION"));
      state.sessions.delete(session);
      // Each chunk is decoded on its own, as the plugin does.
      const content = Buffer.concat(
        open.chunks.map(chunk => Buffer.from(chunk, "base64"))
      );
      state.documents.set(open.uri, new Uint8Array(content));
      return Promise.resolve({
        name: state.names.get(open.uri) ?? "",
        size: content.length
      });
    }),
    abortWrite: vi.fn<ProjectFilePlugin["abortWrite"]>(options => {
      state.aborts.push(options);
      if (options.session !== undefined) state.sessions.delete(options.session);
      if (options.deleteDocument && options.uri !== undefined) {
        state.documents.delete(options.uri);
        state.deleted.push(options.uri);
      }
      return Promise.resolve();
    }),
    forget: vi.fn<ProjectFilePlugin["forget"]>(({ uri }) => {
      state.forgotten.push(uri);
      return Promise.resolve();
    }),
    // The print has its own tests (document-output.test.ts).
    beginCacheWrite: vi.fn<ProjectFilePlugin["beginCacheWrite"]>(() =>
      Promise.reject(nativeFailure("WRITE_FAILED"))
    ),
    printWritten: vi.fn<ProjectFilePlugin["printWritten"]>(() =>
      Promise.reject(nativeFailure("UNKNOWN_SESSION"))
    )
  } satisfies ProjectFilePlugin;

  /** Makes `open` answer with a document copied into the cache. */
  function offer(
    uri: string,
    name: string,
    content: Uint8Array,
    known = false
  ): string {
    const path = `/cache/project-files/${++state.next}.a4p`;
    state.documents.set(uri, content);
    plugin.open.mockImplementation(() => {
      state.cache.add(path);
      return Promise.resolve({ uri, name, path, size: content.length, known });
    });
    return path;
  }

  const fetchBlob = vi.fn<
    (path: string, signal?: AbortSignal) => Promise<Blob>
  >(path => {
    if (!state.cache.has(path)) return Promise.reject(new Error("HTTP 404"));
    const uri = [...state.documents.keys()][0];
    const content = state.documents.get(uri ?? "") ?? new Uint8Array();
    return Promise.resolve(
      new Blob([new Uint8Array(content)], { type: "application/zip" })
    );
  });

  return { plugin, state, offer, fetchBlob };
}

describe("native project files", () => {
  let fake: ReturnType<typeof fakePlugin>;
  let files: ReturnType<typeof createNativeProjectFiles>;

  beforeEach(() => {
    fake = fakePlugin();
    files = createNativeProjectFiles(fake.plugin, {
      fetchBlob: fake.fetchBlob
    });
  });

  it("can write back to a file", () => {
    expect(files.canOverwrite).toBe(true);
  });

  describe("pickAndRead", () => {
    it("reads the cache copy, then has it deleted", async () => {
      const content = bytes(1000);
      const path = fake.offer("content://docs/a", "Album.a4p", content);

      const opened = await files.pickAndRead({ maxBytes: 5000 });

      expect(fake.plugin.open).toHaveBeenCalledWith({ maxBytes: 5000 });
      expect(fake.fetchBlob).toHaveBeenCalledWith(path, undefined);
      expect(opened?.ref).toEqual({ kind: "android", uri: "content://docs/a" });
      expect(opened?.name).toBe("Album.a4p");
      expect(opened?.blob.type).toBe("application/octet-stream");
      expect(new Uint8Array(await opened!.blob.arrayBuffer())).toEqual(content);
      expect(fake.plugin.release).toHaveBeenCalledWith({ path });
      expect(fake.state.cache.size).toBe(0);
      // The permission is the caller's now, with the ref.
      expect(fake.state.forgotten).toEqual([]);
    });

    it("asks for the document another app sent, without a dialog", async () => {
      fake.offer("content://docs/a", "Album.a4p", bytes(10));

      const opened = await files.pickAndRead({
        maxBytes: 5000,
        incoming: true
      });

      expect(fake.plugin.open).toHaveBeenCalledWith({
        maxBytes: 5000,
        incoming: true
      });
      expect(opened?.name).toBe("Album.a4p");
    });

    it("tells when another app sends a document", () => {
      const listener = vi.fn();
      files.onIncoming?.(listener);
      expect(fake.plugin.addListener).toHaveBeenCalledWith(
        "incoming",
        listener
      );
    });

    it("lives with a plugin that cannot listen", () => {
      fake.plugin.addListener.mockImplementation(() => {
        throw new Error("not implemented");
      });
      expect(() => files.onIncoming?.(vi.fn())).not.toThrow();
    });

    it("sets a limit of its own when given none", async () => {
      fake.offer("content://docs/a", "a.a4p", bytes(1));
      await files.pickAndRead();
      expect(fake.plugin.open).toHaveBeenCalledWith({ maxBytes: 2 ** 30 });
    });

    it("is null when the user backs out", async () => {
      fake.plugin.open.mockResolvedValue({ cancelled: true });
      expect(await files.pickAndRead()).toBeNull();
      expect(fake.fetchBlob).not.toHaveBeenCalled();
      expect(fake.plugin.release).not.toHaveBeenCalled();
    });

    it.each([
      ["TOO_LARGE", "too-large"],
      ["NO_SPACE", "no-space"],
      ["READ_FAILED", "read-failed"],
      ["BUSY", "busy"],
      ["PERMISSION_LOST", "permission-lost"],
      ["SOMETHING_ELSE", "read-failed"]
    ])("maps %s to %s", async (code, kind) => {
      fake.plugin.open.mockRejectedValue(nativeFailure(code));
      expect(await failureKind(files.pickAndRead())).toBe(kind);
    });

    it("deletes the cache copy when it cannot be fetched", async () => {
      fake.offer("content://docs/a", "a.a4p", bytes(10));
      fake.fetchBlob.mockRejectedValue(new Error("HTTP 500"));

      expect(await failureKind(files.pickAndRead())).toBe("read-failed");
      expect(fake.plugin.release).toHaveBeenCalledTimes(1);
      expect(fake.state.cache.size).toBe(0);
      // No ref reaches the caller: the permission is given back here.
      expect(fake.state.forgotten).toEqual(["content://docs/a"]);
    });

    it("refuses a copy that was not read whole", async () => {
      fake.offer("content://docs/a", "a.a4p", bytes(10));
      fake.fetchBlob.mockResolvedValue(new Blob([new Uint8Array(4)]));

      expect(await failureKind(files.pickAndRead())).toBe("read-failed");
      expect(fake.state.cache.size).toBe(0);
      expect(fake.state.forgotten).toEqual(["content://docs/a"]);
    });

    it("keeps the permission on a document the app already knew, whatever fails", async () => {
      // The document that is open, chosen again: "Save" relies on it.
      fake.offer("content://docs/a", "a.a4p", bytes(10), true);
      fake.fetchBlob.mockRejectedValue(new Error("HTTP 500"));
      expect(await failureKind(files.pickAndRead())).toBe("read-failed");

      const controller = new AbortController();
      fake.fetchBlob.mockImplementation(() => {
        controller.abort();
        return Promise.reject(new Error("aborted"));
      });
      await failure(files.pickAndRead({ signal: controller.signal }));

      expect(fake.state.forgotten).toEqual([]);
    });

    it("does not open the dialog when already aborted", async () => {
      const error = await failure(
        files.pickAndRead({ signal: AbortSignal.abort() })
      );
      expect(isAbortError(error)).toBe(true);
      expect(fake.plugin.open).not.toHaveBeenCalled();
    });

    it("gives up a dialog that is aborted, and deletes what it brings later", async () => {
      let answer!: (
        value: Awaited<ReturnType<ProjectFilePlugin["open"]>>
      ) => void;
      fake.plugin.open.mockReturnValue(
        new Promise(resolve => {
          answer = resolve;
        })
      );
      const controller = new AbortController();
      const pending = files.pickAndRead({ signal: controller.signal });
      controller.abort();

      expect(isAbortError(await failure(pending))).toBe(true);
      expect(fake.plugin.release).not.toHaveBeenCalled();

      answer({ uri: "content://docs/a", name: "a.a4p", path: "/c/1", size: 1 });
      await vi.waitFor(() =>
        expect(fake.plugin.release).toHaveBeenCalledWith({ path: "/c/1" })
      );
      expect(fake.fetchBlob).not.toHaveBeenCalled();
      // The plugin persisted a permission on a document nobody opens.
      expect(fake.state.forgotten).toEqual(["content://docs/a"]);
    });

    it("keeps the permission of a known document a late dialog brings", async () => {
      let answer!: (
        value: Awaited<ReturnType<ProjectFilePlugin["open"]>>
      ) => void;
      fake.plugin.open.mockReturnValue(
        new Promise(resolve => {
          answer = resolve;
        })
      );
      const controller = new AbortController();
      const pending = files.pickAndRead({ signal: controller.signal });
      controller.abort();
      await failure(pending);

      answer({
        uri: "content://docs/a",
        name: "a.a4p",
        path: "/c/1",
        size: 1,
        known: true
      });
      await vi.waitFor(() =>
        expect(fake.plugin.release).toHaveBeenCalledWith({ path: "/c/1" })
      );
      expect(fake.state.forgotten).toEqual([]);
    });

    it("ends as aborted when the fetch is aborted, the copy deleted", async () => {
      fake.offer("content://docs/a", "a.a4p", bytes(10));
      const controller = new AbortController();
      fake.fetchBlob.mockImplementation(() => {
        controller.abort();
        return Promise.reject(new Error("whatever the web view says"));
      });

      const error = await failure(
        files.pickAndRead({ signal: controller.signal })
      );
      expect(isAbortError(error)).toBe(true);
      expect(fake.state.cache.size).toBe(0);
      expect(fake.state.forgotten).toEqual(["content://docs/a"]);
    });
  });

  describe("saveAs", () => {
    it("creates the document, then sends it in whole bridge chunks", async () => {
      const content = bytes(BRIDGE_CHUNK_BYTES * 2 + 1234);
      // Chunks of any size, as the archive writer gives them.
      const source = sourceOf(
        content.subarray(0, 16_384),
        content.subarray(16_384, 16_385),
        content.subarray(16_385)
      );

      const target = await files.saveAs(source, "A4 Photos 2026-12-27.a4p");

      expect(fake.plugin.create).toHaveBeenCalledWith({
        suggestedName: "A4 Photos 2026-12-27.a4p"
      });
      expect(target).toEqual({
        ref: { kind: "android", uri: "content://docs/1" },
        name: "A4 Photos 2026-12-27.a4p"
      });
      expect(fake.state.chunkSizes).toEqual([
        BRIDGE_CHUNK_BYTES,
        BRIDGE_CHUNK_BYTES,
        1234
      ]);
      expect(fake.state.documents.get("content://docs/1")).toEqual(content);
      expect(fake.plugin.abortWrite).not.toHaveBeenCalled();
      expect(fake.state.sessions.size).toBe(0);
    });

    it("asks for a document of the given type", async () => {
      const target = await files.saveAs(sourceOf(bytes(5)), "Album.pdf", {
        type: PDF_FILE_TYPE
      });
      expect(fake.plugin.create).toHaveBeenCalledWith({
        suggestedName: "Album.pdf",
        mimeType: "application/pdf"
      });
      expect(target?.ref).toEqual({ kind: "android", uri: "content://docs/1" });
    });

    it("names the default type no differently than none", async () => {
      await files.saveAs(sourceOf(bytes(5)), "a.a4p", {
        type: PROJECT_FILE_TYPE
      });
      expect(fake.plugin.create).toHaveBeenCalledWith({
        suggestedName: "a.a4p"
      });
    });

    it("keeps nothing of an export: no ref, no persisted permission", async () => {
      const target = await files.saveAs(sourceOf(bytes(5)), "Album.pdf", {
        type: PDF_FILE_TYPE,
        transient: true
      });
      expect(fake.plugin.create).toHaveBeenCalledWith({
        suggestedName: "Album.pdf",
        mimeType: "application/pdf",
        persist: false
      });
      expect(target).toEqual({ ref: null, name: "Album.pdf" });
      expect(fake.state.documents.get("content://docs/1")).toEqual(bytes(5));
      expect(fake.plugin.forget).not.toHaveBeenCalled();
    });

    it("has the empty document of an export that is stopped deleted", async () => {
      const controller = new AbortController();
      const source: ProjectFileSource = async function* () {
        yield bytes(BRIDGE_CHUNK_BYTES);
        await Promise.resolve();
        controller.abort();
        yield bytes(BRIDGE_CHUNK_BYTES);
      };
      const error = await failure(
        files.saveAs(source, "Album.pdf", {
          signal: controller.signal,
          type: PDF_FILE_TYPE,
          transient: true
        })
      );
      expect(isAbortError(error)).toBe(true);
      expect(fake.plugin.finishWrite).not.toHaveBeenCalled();
      expect(fake.state.aborts).toEqual([
        {
          session: expect.any(String) as string,
          uri: "content://docs/1",
          deleteDocument: true
        }
      ]);
      expect(fake.state.deleted).toEqual(["content://docs/1"]);
    });

    it("sends one chunk at a time", async () => {
      let inFlight = 0;
      let most = 0;
      const write = fake.plugin.writeChunk.getMockImplementation()!;
      fake.plugin.writeChunk.mockImplementation(async options => {
        most = Math.max(most, ++inFlight);
        await new Promise(resolve => setTimeout(resolve, 1));
        inFlight--;
        return write(options);
      });

      await files.saveAs(sourceOf(bytes(BRIDGE_CHUNK_BYTES * 3)), "a.a4p");

      expect(fake.plugin.writeChunk).toHaveBeenCalledTimes(3);
      expect(most).toBe(1);
    });

    it("takes the name the provider really gave", async () => {
      fake.plugin.create.mockImplementation(() => {
        fake.state.names.set("content://docs/x", "a (1).a4p");
        return Promise.resolve({ uri: "content://docs/x", name: "a (1).a4p" });
      });
      const target = await files.saveAs(sourceOf(bytes(5)), "a.a4p");
      expect(target?.name).toBe("a (1).a4p");
    });

    it("is null when the user backs out, and writes nothing", async () => {
      fake.plugin.create.mockResolvedValue({ cancelled: true });
      expect(await files.saveAs(sourceOf(bytes(5)), "a.a4p")).toBeNull();
      expect(fake.plugin.beginWrite).not.toHaveBeenCalled();
      expect(fake.plugin.abortWrite).not.toHaveBeenCalled();
    });

    it("writes an empty document from an empty source", async () => {
      await files.saveAs(sourceOf(), "a.a4p");
      expect(fake.plugin.writeChunk).not.toHaveBeenCalled();
      expect(fake.state.documents.get("content://docs/1")).toHaveLength(0);
    });

    it.each([
      ["NO_SPACE", "no-space"],
      ["WRITE_FAILED", "write-failed"],
      ["UNKNOWN_SESSION", "write-failed"],
      ["PERMISSION_LOST", "permission-lost"]
    ])(
      "maps %s on a chunk to %s, and has the new document deleted",
      async (code, kind) => {
        fake.plugin.writeChunk.mockRejectedValue(nativeFailure(code));

        expect(
          await failureKind(files.saveAs(sourceOf(bytes(5)), "a.a4p"))
        ).toBe(kind);
        expect(fake.state.aborts).toEqual([
          {
            session: "session-2",
            uri: "content://docs/1",
            deleteDocument: true
          }
        ]);
        expect(fake.state.documents.has("content://docs/1")).toBe(false);
      }
    );

    it("has the new document deleted when the last step fails", async () => {
      fake.plugin.finishWrite.mockRejectedValue(nativeFailure("NOT_FOUND"));
      expect(await failureKind(files.saveAs(sourceOf(bytes(5)), "a.a4p"))).toBe(
        "permission-lost"
      );
      expect(fake.state.deleted).toEqual(["content://docs/1"]);
    });

    it("has the new document deleted when no session could start", async () => {
      fake.plugin.beginWrite.mockRejectedValue(nativeFailure("BUSY"));
      expect(await failureKind(files.saveAs(sourceOf(bytes(5)), "a.a4p"))).toBe(
        "busy"
      );
      expect(fake.state.aborts).toEqual([
        { uri: "content://docs/1", deleteDocument: true }
      ]);
    });

    it("rethrows the error of the source as it is, after cleaning up", async () => {
      const broken = new Error("archive failed");
      const source: ProjectFileSource = async function* () {
        yield bytes(BRIDGE_CHUNK_BYTES);
        await Promise.resolve();
        throw broken;
      };

      expect(await failure(files.saveAs(source, "a.a4p"))).toBe(broken);
      expect(fake.state.sessions.size).toBe(0);
      expect(fake.state.deleted).toEqual(["content://docs/1"]);
    });

    it("stops between chunks when aborted, and passes the signal to the source", async () => {
      const controller = new AbortController();
      const seen: (AbortSignal | undefined)[] = [];
      const source: ProjectFileSource = async function* (signal) {
        seen.push(signal);
        yield bytes(BRIDGE_CHUNK_BYTES);
        await Promise.resolve();
        controller.abort();
        yield bytes(BRIDGE_CHUNK_BYTES);
      };

      const error = await failure(
        files.saveAs(source, "a.a4p", { signal: controller.signal })
      );

      expect(isAbortError(error)).toBe(true);
      expect(seen).toEqual([controller.signal]);
      expect(fake.plugin.writeChunk).toHaveBeenCalledTimes(1);
      expect(fake.plugin.finishWrite).not.toHaveBeenCalled();
      expect(fake.state.deleted).toEqual(["content://docs/1"]);
    });

    it("deletes the new document when aborted while the dialog was open", async () => {
      const controller = new AbortController();
      const create = fake.plugin.create.getMockImplementation()!;
      fake.plugin.create.mockImplementation(options => {
        controller.abort();
        return create(options);
      });

      const error = await failure(
        files.saveAs(sourceOf(bytes(5)), "a.a4p", { signal: controller.signal })
      );

      expect(isAbortError(error)).toBe(true);
      expect(fake.plugin.beginWrite).not.toHaveBeenCalled();
      expect(fake.state.deleted).toEqual(["content://docs/1"]);
    });

    it("maps a dialog that cannot open", async () => {
      fake.plugin.create.mockRejectedValue(nativeFailure("BUSY"));
      expect(await failureKind(files.saveAs(sourceOf(), "a.a4p"))).toBe("busy");
      fake.plugin.create.mockRejectedValue(new Error("no activity"));
      expect(await failureKind(files.saveAs(sourceOf(), "a.a4p"))).toBe(
        "write-failed"
      );
    });
  });

  describe("saveTo", () => {
    const ref: ProjectFileRef = { kind: "android", uri: "content://docs/a" };

    beforeEach(() => {
      fake.state.documents.set(ref.uri, bytes(50));
      fake.state.names.set(ref.uri, "Album.a4p");
    });

    it("replaces the content without a dialog", async () => {
      const content = bytes(20, 9);
      const target = await files.saveTo(ref, sourceOf(content));

      expect(fake.plugin.create).not.toHaveBeenCalled();
      expect(fake.plugin.beginWrite).toHaveBeenCalledWith({ uri: ref.uri });
      expect(target).toEqual({ ref, name: "Album.a4p" });
      expect(fake.state.documents.get(ref.uri)).toEqual(content);
    });

    it.each([
      ["PERMISSION_LOST", "permission-lost"],
      ["NOT_FOUND", "permission-lost"],
      ["NO_SPACE", "no-space"],
      ["BUSY", "busy"],
      ["WRITE_FAILED", "write-failed"]
    ])("maps %s at the start to %s", async (code, kind) => {
      fake.plugin.beginWrite.mockRejectedValue(nativeFailure(code));
      expect(await failureKind(files.saveTo(ref, sourceOf(bytes(5))))).toBe(
        kind
      );
    });

    it("never asks for the document to be deleted", async () => {
      fake.plugin.writeChunk.mockRejectedValue(nativeFailure("NO_SPACE"));

      expect(await failureKind(files.saveTo(ref, sourceOf(bytes(5))))).toBe(
        "no-space"
      );
      expect(fake.state.aborts).toEqual([
        { session: "session-1", uri: ref.uri, deleteDocument: false }
      ]);
      expect(fake.state.documents.get(ref.uri)).toEqual(bytes(50));
    });

    it("leaves the document alone when aborted", async () => {
      const controller = new AbortController();
      const source: ProjectFileSource = async function* () {
        yield bytes(BRIDGE_CHUNK_BYTES);
        await Promise.resolve();
        controller.abort();
        yield bytes(1);
      };

      const error = await failure(
        files.saveTo(ref, source, { signal: controller.signal })
      );

      expect(isAbortError(error)).toBe(true);
      expect(fake.state.documents.get(ref.uri)).toEqual(bytes(50));
      expect(fake.state.sessions.size).toBe(0);
    });

    it("asks the source again at each attempt", async () => {
      const source = vi.fn(sourceOf(bytes(5)));
      await files.saveTo(ref, source);
      await files.saveTo(ref, source);
      expect(source).toHaveBeenCalledTimes(2);
      expect(fake.state.documents.get(ref.uri)).toEqual(bytes(5));
    });

    it("cannot write to a file of the browser", async () => {
      const web = new FakeHandle("a.a4p").ref;
      expect(await failureKind(files.saveTo(web, sourceOf()))).toBe(
        "permission-lost"
      );
      expect(fake.plugin.beginWrite).not.toHaveBeenCalled();
    });
  });

  describe("forget", () => {
    it("gives the permission back", async () => {
      await files.forget({ kind: "android", uri: "content://docs/a" });
      expect(fake.state.forgotten).toEqual(["content://docs/a"]);
    });

    it("never rejects", async () => {
      fake.plugin.forget.mockRejectedValue(new Error("no"));
      await expect(
        files.forget({ kind: "android", uri: "content://docs/a" })
      ).resolves.toBeUndefined();
      await expect(
        files.forget(new FakeHandle("a.a4p").ref)
      ).resolves.toBeUndefined();
      expect(fake.plugin.forget).toHaveBeenCalledTimes(1);
    });
  });
});

describe("web project files, with the File System Access API", () => {
  function setup(picked?: FakeHandle) {
    const showOpenFilePicker = vi.fn(() =>
      Promise.resolve(picked ? [picked.handle] : [])
    );
    const showSaveFilePicker = vi.fn((options?: { suggestedName?: string }) => {
      const handle = picked ?? new FakeHandle(options?.suggestedName ?? "");
      created.push(handle);
      return Promise.resolve(handle.handle);
    });
    const created: FakeHandle[] = [];
    const files = createWebProjectFiles({
      showOpenFilePicker,
      showSaveFilePicker
    });
    return { files, showOpenFilePicker, showSaveFilePicker, created };
  }

  const pickerTypes = [
    {
      description: "A4 Photos",
      accept: { "application/octet-stream": [".a4p"] }
    }
  ];

  it("can write back to a file", () => {
    expect(setup().files.canOverwrite).toBe(true);
  });

  describe("pickAndRead", () => {
    it("gives the file and its handle", async () => {
      const handle = new FakeHandle("Album.a4p", bytes(30));
      const { files, showOpenFilePicker } = setup(handle);

      const opened = await files.pickAndRead();

      expect(showOpenFilePicker).toHaveBeenCalledWith({
        types: pickerTypes,
        multiple: false
      });
      expect(opened?.name).toBe("Album.a4p");
      expect(opened?.ref).toEqual({ kind: "web", handle });
      expect(new Uint8Array(await opened!.blob.arrayBuffer())).toEqual(
        bytes(30)
      );
    });

    it("is null when the picker is closed", async () => {
      const { files, showOpenFilePicker } = setup();
      showOpenFilePicker.mockRejectedValue(domError("AbortError"));
      expect(await files.pickAndRead()).toBeNull();
    });

    // Asked too long after the click (a save came first): no dialog was
    // shown, so no file failed to be read.
    it.each(["SecurityError", "NotAllowedError"])(
      "is null when the browser refuses to show the picker (%s)",
      async name => {
        const { files, showOpenFilePicker } = setup();
        showOpenFilePicker.mockRejectedValue(domError(name));
        expect(await files.pickAndRead()).toBeNull();
      }
    );

    it("fails when the picker fails for another reason", async () => {
      const { files, showOpenFilePicker } = setup();
      showOpenFilePicker.mockRejectedValue(domError("TypeError"));
      expect(await failureKind(files.pickAndRead())).toBe("read-failed");
    });

    it("refuses a file above the limit", async () => {
      const { files } = setup(new FakeHandle("a.a4p", bytes(30)));
      expect(await failureKind(files.pickAndRead({ maxBytes: 29 }))).toBe(
        "too-large"
      );
    });

    it("fails when the file cannot be read", async () => {
      const handle = new FakeHandle("a.a4p");
      handle.getFile = () => Promise.reject(domError("NotFoundError"));
      const { files } = setup(handle);
      expect(await failureKind(files.pickAndRead())).toBe("read-failed");
    });
  });

  describe("saveAs", () => {
    it("writes to the file the user named", async () => {
      const { files, showSaveFilePicker, created } = setup();

      const target = await files.saveAs(
        sourceOf(bytes(3), bytes(4, 3)),
        "A4 Photos 2026-12-27.a4p"
      );

      expect(showSaveFilePicker).toHaveBeenCalledWith({
        suggestedName: "A4 Photos 2026-12-27.a4p",
        types: pickerTypes
      });
      expect(target).toEqual({
        ref: { kind: "web", handle: created[0] },
        name: "A4 Photos 2026-12-27.a4p"
      });
      expect(created[0]?.content).toEqual(bytes(7));
    });

    it("asks for the given type, and gives no ref for an export", async () => {
      const { files, showSaveFilePicker, created } = setup();

      const target = await files.saveAs(sourceOf(bytes(7)), "Album.pdf", {
        type: PDF_FILE_TYPE,
        transient: true
      });

      expect(showSaveFilePicker).toHaveBeenCalledWith({
        suggestedName: "Album.pdf",
        types: [{ description: "PDF", accept: { "application/pdf": [".pdf"] } }]
      });
      expect(target).toEqual({ ref: null, name: "Album.pdf" });
      expect(created[0]?.content).toEqual(bytes(7));
    });

    it("is null when the picker is closed", async () => {
      const { files, showSaveFilePicker } = setup();
      showSaveFilePicker.mockRejectedValue(domError("AbortError"));
      expect(await files.saveAs(sourceOf(bytes(1)), "a.a4p")).toBeNull();
    });

    it("removes the file it created when the write fails", async () => {
      const { files, created } = setup();
      const pending = files.saveAs(sourceOf(bytes(1)), "a.a4p");
      await vi.waitFor(() => expect(created).toHaveLength(1));
      created[0]!.failWrite = domError("QuotaExceededError");

      expect(await failureKind(pending)).toBe("no-space");
      expect(created[0]?.aborted).toBe(true);
      expect(created[0]?.removed).toBe(true);
    });

    it("keeps a file that existed when the write fails", async () => {
      const existing = new FakeHandle("a.a4p", bytes(40));
      existing.failClose = new Error("disk error");
      const { files } = setup(existing);

      expect(await failureKind(files.saveAs(sourceOf(bytes(1)), "a.a4p"))).toBe(
        "write-failed"
      );
      expect(existing.removed).toBe(false);
      expect(existing.content).toEqual(bytes(40));
    });

    it("rethrows the error of the source, the write given up", async () => {
      const broken = new Error("archive failed");
      const source: ProjectFileSource = async function* () {
        yield bytes(2);
        await Promise.resolve();
        throw broken;
      };
      const { files, created } = setup();

      expect(await failure(files.saveAs(source, "a.a4p"))).toBe(broken);
      expect(created[0]?.aborted).toBe(true);
      expect(created[0]?.content).toHaveLength(0);
    });

    it("gives up the write when aborted", async () => {
      const controller = new AbortController();
      const source: ProjectFileSource = async function* () {
        yield bytes(2);
        await Promise.resolve();
        controller.abort();
        yield bytes(2);
      };
      const { files, created } = setup();

      const error = await failure(
        files.saveAs(source, "a.a4p", { signal: controller.signal })
      );
      expect(isAbortError(error)).toBe(true);
      expect(created[0]?.aborted).toBe(true);
      expect(created[0]?.removed).toBe(true);
    });
  });

  describe("saveTo", () => {
    it("replaces the content", async () => {
      const handle = new FakeHandle("Album.a4p", bytes(40));
      const { files, showSaveFilePicker } = setup();

      const target = await files.saveTo(handle.ref, sourceOf(bytes(6)));

      expect(target).toEqual({ ref: handle.ref, name: "Album.a4p" });
      expect(handle.content).toEqual(bytes(6));
      expect(showSaveFilePicker).not.toHaveBeenCalled();
    });

    it("asks for the permission a stored handle has lost", async () => {
      const handle = new FakeHandle("a.a4p", bytes(40));
      handle.permission = "prompt";
      await setup().files.saveTo(handle.ref, sourceOf(bytes(6)));
      expect(handle.content).toEqual(bytes(6));
    });

    it("is permission-lost when the permission is refused", async () => {
      const handle = new FakeHandle("a.a4p", bytes(40));
      handle.permission = "prompt";
      handle.afterRequest = "denied";
      expect(
        await failureKind(setup().files.saveTo(handle.ref, sourceOf(bytes(6))))
      ).toBe("permission-lost");

      handle.permission = "denied";
      expect(
        await failureKind(setup().files.saveTo(handle.ref, sourceOf(bytes(6))))
      ).toBe("permission-lost");
      expect(handle.content).toEqual(bytes(40));
    });

    it("is permission-lost when the browser will not ask", async () => {
      const handle = new FakeHandle("a.a4p", bytes(40));
      handle.permission = "prompt";
      // No click or key behind the call.
      handle.requestPermission = () =>
        Promise.reject(domError("SecurityError"));
      expect(
        await failureKind(setup().files.saveTo(handle.ref, sourceOf(bytes(6))))
      ).toBe("permission-lost");
    });

    it.each([
      ["NotFoundError", "permission-lost"],
      ["NotAllowedError", "permission-lost"],
      ["QuotaExceededError", "no-space"],
      ["InvalidStateError", "write-failed"]
    ])("maps %s to %s", async (name, kind) => {
      const handle = new FakeHandle("a.a4p", bytes(40));
      handle.failCreateWritable = domError(name);
      expect(
        await failureKind(setup().files.saveTo(handle.ref, sourceOf(bytes(6))))
      ).toBe(kind);
    });

    it("leaves the file as it was when the write fails, and never removes it", async () => {
      const handle = new FakeHandle("a.a4p", bytes(40));
      handle.failWrite = new Error("disk error");
      expect(
        await failureKind(setup().files.saveTo(handle.ref, sourceOf(bytes(6))))
      ).toBe("write-failed");
      expect(handle.aborted).toBe(true);
      expect(handle.removed).toBe(false);
      expect(handle.content).toEqual(bytes(40));
    });

    it("cannot write to an Android document", async () => {
      expect(
        await failureKind(
          setup().files.saveTo(
            { kind: "android", uri: "content://a" },
            sourceOf()
          )
        )
      ).toBe("permission-lost");
    });
  });

  it("has nothing to forget", async () => {
    await expect(
      setup().files.forget(new FakeHandle("a.a4p").ref)
    ).resolves.toBeUndefined();
  });
});

describe("web project files, without the File System Access API", () => {
  /** The elements the fallback makes, as far as it uses them. */
  function fakePage(userActivation?: { isActive: boolean }) {
    const elements: FakeElement[] = [];
    class FakeElement {
      style = { display: "" };
      href?: string;
      download?: string;
      type?: string;
      accept?: string;
      files: File[] | null = null;
      clicked = false;
      attached = false;
      listeners = new Map<string, () => void>();
      constructor(readonly tag: string) {}
      click(): void {
        this.clicked = true;
      }
      remove(): void {
        this.attached = false;
      }
      addEventListener(type: string, listener: () => void): void {
        this.listeners.set(type, listener);
      }
      fire(type: string): void {
        this.listeners.get(type)?.();
      }
    }
    const blobs = new Map<string, Blob>();
    const revoked: string[] = [];
    const files = createWebProjectFiles({
      document: {
        createElement: (tag: string) => {
          const element = new FakeElement(tag);
          elements.push(element);
          return element;
        },
        body: {
          appendChild: (element: FakeElement) => {
            element.attached = true;
            return element;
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
      userActivation
    });
    return { files, elements, blobs, revoked };
  }

  afterEach(() => {
    vi.useRealTimers();
  });

  it("has no file to write back to", async () => {
    const { files } = fakePage();
    expect(files.canOverwrite).toBe(false);
    expect(
      await failureKind(
        files.saveTo(new FakeHandle("a.a4p").ref, sourceOf(bytes(1)))
      )
    ).toBe("permission-lost");
    await expect(
      files.forget(new FakeHandle("a.a4p").ref)
    ).resolves.toBeUndefined();
  });

  it("saves as a download", async () => {
    vi.useFakeTimers();
    const { files, elements, blobs, revoked } = fakePage();
    // The same buffer given twice, as a writer that reuses it would.
    const buffer = bytes(4);
    const source: ProjectFileSource = async function* () {
      yield buffer;
      await Promise.resolve();
      buffer.fill(9);
      yield buffer;
    };

    const target = await files.saveAs(source, "A4 Photos 2026-12-27.a4p");

    expect(target).toEqual({ ref: null, name: "A4 Photos 2026-12-27.a4p" });
    const link = elements[0]!;
    expect(link.tag).toBe("a");
    expect(link.download).toBe("A4 Photos 2026-12-27.a4p");
    expect(link.clicked).toBe(true);
    expect(link.attached).toBe(false);
    const blob = blobs.get(link.href!)!;
    expect(blob.type).toBe("application/octet-stream");
    expect([...new Uint8Array(await blob.arrayBuffer())]).toEqual([
      0, 1, 2, 3, 9, 9, 9, 9
    ]);
    expect(revoked).toEqual([]);
    vi.advanceTimersByTime(60_000);
    expect(revoked).toEqual([link.href]);
  });

  it("downloads a file of the given type", async () => {
    const { files, elements, blobs } = fakePage();
    const target = await files.saveAs(sourceOf(bytes(3)), "Album.pdf", {
      type: PDF_FILE_TYPE,
      transient: true
    });
    expect(target).toEqual({ ref: null, name: "Album.pdf" });
    expect(elements[0]?.download).toBe("Album.pdf");
    expect(blobs.get(elements[0]!.href!)?.type).toBe("application/pdf");
  });

  it("downloads nothing when the source fails or the save is aborted", async () => {
    const { files, elements } = fakePage();
    const broken = new Error("archive failed");
    // oxlint-disable-next-line require-yield, require-await
    const source: ProjectFileSource = async function* () {
      throw broken;
    };
    expect(await failure(files.saveAs(source, "a.a4p"))).toBe(broken);

    const error = await failure(
      files.saveAs(sourceOf(bytes(1)), "a.a4p", { signal: AbortSignal.abort() })
    );
    expect(isAbortError(error)).toBe(true);
    expect(elements).toHaveLength(0);
  });

  it("opens through a file input", async () => {
    const { files, elements } = fakePage();
    const pending = files.pickAndRead();
    const input = elements[0]!;
    expect(input.tag).toBe("input");
    expect(input.type).toBe("file");
    expect(input.accept).toBe(".a4p");
    expect(input.clicked).toBe(true);

    const file = new File([bytes(12)], "Album.a4p");
    input.files = [file];
    input.fire("change");

    expect(await pending).toEqual({ ref: null, name: "Album.a4p", blob: file });
    expect(input.attached).toBe(false);
  });

  it("is null at once when the page is in no click, where the input would stay silent", async () => {
    const activation = { isActive: false };
    const { files, elements } = fakePage(activation);
    expect(await files.pickAndRead()).toBeNull();
    expect(elements).toHaveLength(0);

    // Looked at each time: from a click, the dialog opens.
    activation.isActive = true;
    const pending = files.pickAndRead();
    expect(elements[0]!.clicked).toBe(true);
    elements[0]!.fire("cancel");
    expect(await pending).toBeNull();
  });

  it("is null when the file dialog is closed", async () => {
    const { files, elements } = fakePage();
    const pending = files.pickAndRead();
    elements[0]!.fire("cancel");
    expect(await pending).toBeNull();
    expect(elements[0]!.attached).toBe(false);
  });

  it("refuses a file above the limit", async () => {
    const { files, elements } = fakePage();
    const pending = files.pickAndRead({ maxBytes: 5 });
    elements[0]!.files = [new File([bytes(12)], "a.a4p")];
    elements[0]!.fire("change");
    expect(await failureKind(pending)).toBe("too-large");
  });

  it("gives up the file dialog when aborted", async () => {
    const { files, elements } = fakePage();
    const controller = new AbortController();
    const pending = files.pickAndRead({ signal: controller.signal });
    controller.abort();
    expect(isAbortError(await failure(pending))).toBe(true);
    expect(elements[0]!.attached).toBe(false);
  });
});

describe("projectFiles", () => {
  it("is the browser without pickers here, and the plugin on Android", async () => {
    platform.name = "web";
    expect(projectFiles.canOverwrite).toBe(false);
    expect(platform.registered).toEqual([]);

    // The platform is looked at when called, not when the module loads.
    const fake = fakePlugin();
    fake.plugin.open.mockResolvedValue({ cancelled: true });
    platform.plugin = fake.plugin;
    platform.name = "android";
    expect(projectFiles.canOverwrite).toBe(true);
    expect(await projectFiles.pickAndRead({ maxBytes: 10 })).toBeNull();
    expect(fake.plugin.open).toHaveBeenCalledWith({ maxBytes: 10 });
    await projectFiles.forget({ kind: "android", uri: "content://a" });
    expect(fake.state.forgotten).toEqual(["content://a"]);
    expect(platform.registered).toEqual(["ProjectFile"]);

    platform.name = "web";
    expect(projectFiles.canOverwrite).toBe(false);
  });
});
