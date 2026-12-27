import { Capacitor, registerPlugin } from "@capacitor/core";

import { abortable, abortError, isAbortError } from "./abort";

/**
 * Where the documents of the app (.a4p) are read from and written to: the
 * system dialogs of Android (ProjectFilePlugin.java), the File System Access
 * API of a desktop browser, or, without it, a download and a file input.
 *
 * A document can weigh hundreds of megabytes: it is never held as one
 * string, and on Android it crosses the bridge in base64 chunks.
 */

/** What "Save" writes back to. Structured-cloneable: it is stored in IndexedDB as it is. */
export type ProjectFileRef =
  | { kind: "android"; uri: string }
  | { kind: "web"; handle: FileSystemFileHandle };

/** `ref` is null where nothing can be written back to (download, file input). */
export interface ProjectFileTarget {
  ref: ProjectFileRef | null;
  name: string;
}

export interface OpenedProjectFile extends ProjectFileTarget {
  blob: Blob;
}

export type ProjectFileErrorKind =
  /** No longer allowed, or the document is gone: ask where to save. */
  | "permission-lost"
  | "no-space"
  | "write-failed"
  | "read-failed"
  | "too-large"
  | "busy";

export class ProjectFileError extends Error {
  readonly kind: ProjectFileErrorKind;

  constructor(kind: ProjectFileErrorKind, message?: string, cause?: unknown) {
    super(message ?? kind, cause === undefined ? undefined : { cause });
    this.name = "ProjectFileError";
    this.kind = kind;
  }
}

/** What the "save" dialog is told about the file it is asked for. */
export interface FileType {
  mime: string;
  /** With its dot. */
  extension: string;
  /** Shown by the dialogs that name the type. */
  description: string;
}

/**
 * A document of the app. No provider knows the type of an .a4p file, and a
 * type with a known extension would have the Android dialog append it to the
 * name (".a4p.zip"): this one has none.
 */
export const PROJECT_FILE_TYPE: FileType = {
  mime: "application/octet-stream",
  extension: ".a4p",
  description: "A4 Photos"
};

export const PDF_FILE_TYPE: FileType = {
  mime: "application/pdf",
  extension: ".pdf",
  description: "PDF"
};

export interface SaveAsOptions {
  signal?: AbortSignal;
  /** PROJECT_FILE_TYPE when left out. */
  type?: FileType;
  /**
   * An export: nothing is kept to write back to. `ref` is null in the result
   * and no permission stays persisted.
   */
  transient?: boolean;
}

/** Called once per attempt; each call yields the whole file from its start. */
export type ProjectFileSource = (
  signal?: AbortSignal
) => AsyncIterable<Uint8Array>;

export interface ProjectFiles {
  /** False where saving is a download: there is no file to write back to. */
  readonly canOverwrite: boolean;
  /** System "open" dialog, then the bytes. null = the user backed out. */
  pickAndRead(options?: {
    maxBytes?: number;
    signal?: AbortSignal;
    /**
     * No dialog: the document another app asked this one to show (see
     * onIncoming). null when there is none, or none any more.
     */
    incoming?: boolean;
  }): Promise<OpenedProjectFile | null>;
  /**
   * Calls the listener each time another app (Files, Drive, a mail) asks
   * this one to show a document, also for the one the app was started
   * with. Only where the platform has such a thing.
   */
  onIncoming?(listener: () => void): void;
  /**
   * System "save" dialog, then the write. null = the user backed out. After
   * a failure, the file the dialog created is deleted where the platform can.
   */
  saveAs(
    source: ProjectFileSource,
    suggestedName: string,
    options?: SaveAsOptions
  ): Promise<ProjectFileTarget | null>;
  /** Writes to a known file, without a dialog. Never deletes the document. */
  saveTo(
    ref: ProjectFileRef,
    source: ProjectFileSource,
    options?: { signal?: AbortSignal }
  ): Promise<ProjectFileTarget>;
  /** Gives the persisted permission back; never rejects. */
  forget(ref: ProjectFileRef): Promise<void>;
}

/**
 * Bytes sent to Android per call: 768 KiB, a multiple of 3, so that no chunk
 * but the last ends with base64 padding.
 */
export const BRIDGE_CHUNK_BYTES = 786_432;

/** What is read when the caller sets no limit. */
const DEFAULT_MAX_BYTES = 2 ** 30;

const FILE_TYPE = PROJECT_FILE_TYPE.mime;
const FILE_EXTENSION = PROJECT_FILE_TYPE.extension;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Checks what comes back from IndexedDB, which another version may have written. */
export function isProjectFileRef(value: unknown): value is ProjectFileRef {
  if (!isRecord(value)) return false;
  if (value.kind === "android") {
    return typeof value.uri === "string" && value.uri !== "";
  }
  if (value.kind === "web") {
    const handle = value.handle;
    return (
      isRecord(handle) &&
      handle.kind === "file" &&
      typeof handle.name === "string" &&
      typeof handle.createWritable === "function"
    );
  }
  return false;
}

/**
 * Whether both name the same file, as far as it can be told at once: the same
 * URI, or the very same handle (two handles on one file are taken for two).
 */
export function sameProjectFile(
  a: ProjectFileRef | null,
  b: ProjectFileRef | null
): boolean {
  if (a === null || b === null) return a === b;
  if (a.kind === "android") return b.kind === "android" && a.uri === b.uri;
  return b.kind === "web" && a.handle === b.handle;
}

/** Built in pieces: `String.fromCharCode` takes a limited number of arguments. */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  }
  return btoa(binary);
}

/**
 * Regroups chunks of any size into chunks of exactly `size` (the last may be
 * shorter). Every chunk given out is a buffer of its own.
 */
export async function* rechunk(
  source: AsyncIterable<Uint8Array>,
  size: number
): AsyncGenerator<Uint8Array> {
  if (!Number.isInteger(size) || size <= 0) {
    throw new RangeError("chunk size must be a positive integer");
  }
  let buffer = new Uint8Array(size);
  let filled = 0;
  for await (const chunk of source) {
    let offset = 0;
    while (offset < chunk.length) {
      const taken = Math.min(size - filled, chunk.length - offset);
      buffer.set(chunk.subarray(offset, offset + taken), filled);
      filled += taken;
      offset += taken;
      if (filled === size) {
        yield buffer;
        buffer = new Uint8Array(size);
        filled = 0;
      }
    }
  }
  if (filled > 0) yield buffer.slice(0, filled);
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw abortError();
}

function errorName(error: unknown): string {
  return isRecord(error) && typeof error.name === "string" ? error.name : "";
}

function errorMessage(error: unknown): string | undefined {
  return error instanceof Error ? error.message : undefined;
}

// ------------------------------------------------------------------ Android

/** ProjectFilePlugin.java, as seen from here. */
export interface ProjectFilePlugin {
  /** The document is copied into the app cache: `path` is the copy, to be released. */
  open(options: { maxBytes: number; incoming?: boolean }): Promise<
    | { cancelled: true }
    | {
        cancelled?: false;
        uri: string;
        name: string;
        path: string;
        size: number;
        /**
         * The app already held a persisted permission on the document
         * before this open: it is not this open's to give back.
         */
        known?: boolean;
      }
  >;
  release(options: { path: string }): Promise<void>;
  /**
   * `mimeType` is "application/octet-stream" when left out. `persist: false`
   * keeps no permission on the document beyond this run of the app (an
   * export, which is never written back to); true when left out.
   */
  create(options: {
    suggestedName: string;
    mimeType?: string;
    persist?: boolean;
  }): Promise<
    { cancelled: true } | { cancelled?: false; uri: string; name: string }
  >;
  beginWrite(options: { uri: string }): Promise<{ session: string }>;
  /**
   * A session whose chunks go to a file of the app cache and to no
   * document. Rejects BUSY, NO_SPACE, WRITE_FAILED.
   */
  beginCacheWrite(): Promise<{ session: string }>;
  /** `data` is base64 without line breaks. */
  writeChunk(options: { session: string; data: string }): Promise<void>;
  finishWrite(options: {
    session: string;
  }): Promise<{ name: string; size: number }>;
  /** `deleteDocument` only ever deletes a document `create` made and nothing was written to. */
  abortWrite(options: {
    session?: string;
    uri?: string;
    deleteDocument?: boolean;
  }): Promise<void>;
  forget(options: { uri: string }): Promise<void>;
  /**
   * Hands the file of a cache session to the system print dialog. Resolves
   * when the dialog has been started. Rejects UNKNOWN_SESSION,
   * NO_PRINT_SERVICE, PRINT_FAILED (NO_SPACE, WRITE_FAILED when the file
   * could not be completed); the session is consumed in every case.
   */
  printWritten(options: {
    session: string;
    jobName: string;
    pageCount: number;
    /**
     * The paper the dialog opens with: A4 turned to landscape, for a PDF
     * whose pages are all landscape; portrait otherwise.
     */
    landscape?: boolean;
  }): Promise<void>;
  addListener(event: "incoming", listener: () => void): unknown;
}

const NATIVE_ERROR_KINDS: Readonly<Record<string, ProjectFileErrorKind>> = {
  PERMISSION_LOST: "permission-lost",
  NOT_FOUND: "permission-lost",
  NO_SPACE: "no-space",
  TOO_LARGE: "too-large",
  READ_FAILED: "read-failed",
  BUSY: "busy"
};

function nativeError(
  error: unknown,
  fallback: ProjectFileErrorKind
): ProjectFileError {
  const code = isRecord(error) ? error.code : undefined;
  const kind =
    typeof code === "string" && Object.hasOwn(NATIVE_ERROR_KINDS, code)
      ? NATIVE_ERROR_KINDS[code]
      : undefined;
  return new ProjectFileError(kind ?? fallback, errorMessage(error), error);
}

/** A call to the plugin, whose failure becomes a ProjectFileError. */
async function native<T>(
  call: () => Promise<T>,
  fallback: ProjectFileErrorKind
): Promise<T> {
  try {
    return await call();
  } catch (error) {
    throw nativeError(error, fallback);
  }
}

/**
 * Sends a file to a write session of the plugin: regrouped in chunks of
 * BRIDGE_CHUNK_BYTES, each in base64, one `writeChunk` at a time. A chunk
 * the plugin refuses rejects with a ProjectFileError; what the source
 * throws passes through.
 */
export async function sendChunks(
  plugin: Pick<ProjectFilePlugin, "writeChunk">,
  session: string,
  source: AsyncIterable<Uint8Array>,
  signal?: AbortSignal
): Promise<void> {
  // One chunk at a time: awaiting the bridge is what holds the source back.
  for await (const chunk of rechunk(source, BRIDGE_CHUNK_BYTES)) {
    throwIfAborted(signal);
    const data = bytesToBase64(chunk);
    await native(() => plugin.writeChunk({ session, data }), "write-failed");
  }
}

export function createNativeProjectFiles(
  plugin: ProjectFilePlugin,
  deps: { fetchBlob(path: string, signal?: AbortSignal): Promise<Blob> }
): ProjectFiles {
  /** Sends the whole file to `uri`; resolves with the name the document has. */
  async function write(
    uri: string,
    source: ProjectFileSource,
    signal: AbortSignal | undefined,
    deleteDocument: boolean
  ): Promise<string> {
    let session: string | undefined;
    try {
      throwIfAborted(signal);
      const begun = await native(
        () => plugin.beginWrite({ uri }),
        "write-failed"
      );
      session = begun.session;
      const id = begun.session;
      await sendChunks(plugin, id, source(signal), signal);
      throwIfAborted(signal);
      // From here the document itself is being replaced: it is not given up.
      const done = await native(
        () => plugin.finishWrite({ session: id }),
        "write-failed"
      );
      return done.name;
    } catch (error) {
      await plugin
        .abortWrite({
          ...(session === undefined ? {} : { session }),
          uri,
          deleteDocument
        })
        .catch(() => undefined);
      throw error;
    }
  }

  /**
   * Gives back the permission the plugin persisted on a document that is
   * not opened after all. Not for a document the app already knew (the one
   * that is open, chosen again): "Save" relies on that permission.
   */
  function giveBack(opened: { uri: string; known?: boolean }): void {
    if (opened.known === true) return;
    void plugin.forget({ uri: opened.uri }).catch(() => undefined);
  }

  return {
    canOverwrite: true,

    async pickAndRead(options) {
      const signal = options?.signal;
      throwIfAborted(signal);
      const pending = plugin.open({
        maxBytes: options?.maxBytes ?? DEFAULT_MAX_BYTES,
        ...(options?.incoming === true && { incoming: true })
      });
      let opened: Awaited<typeof pending>;
      try {
        opened = await abortable(pending, signal);
      } catch (error) {
        if (signal?.aborted && isAbortError(error)) {
          // The dialog, or the copy, goes on without us: neither the copy
          // nor the permission taken on the document must stay.
          void pending.then(
            late => {
              if (late.cancelled) return;
              giveBack(late);
              void plugin.release({ path: late.path }).catch(() => undefined);
            },
            () => undefined
          );
          throw error;
        }
        throw nativeError(error, "read-failed");
      }
      if (opened.cancelled) return null;
      try {
        throwIfAborted(signal);
        let blob: Blob;
        try {
          blob = await deps.fetchBlob(opened.path, signal);
        } catch (error) {
          if (signal?.aborted) throw abortError();
          throw new ProjectFileError("read-failed", errorMessage(error), error);
        }
        if (blob.size !== opened.size) {
          throw new ProjectFileError(
            "read-failed",
            `read ${blob.size} bytes of ${opened.size}`
          );
        }
        return {
          ref: { kind: "android", uri: opened.uri },
          name: opened.name,
          // The web view guesses a type from the extension of the cache copy.
          blob: blob.slice(0, blob.size, FILE_TYPE)
        };
      } catch (error) {
        // No ref reaches the caller, who could give the permission back.
        giveBack(opened);
        throw error;
      } finally {
        await plugin.release({ path: opened.path }).catch(() => undefined);
      }
    },

    onIncoming(listener) {
      try {
        // A promise on Android; a plugin that is missing must break nothing.
        void Promise.resolve(plugin.addListener("incoming", listener)).catch(
          () => undefined
        );
      } catch {
        // No such plugin: documents are opened from the app only.
      }
    },

    async saveAs(source, suggestedName, options) {
      const signal = options?.signal;
      throwIfAborted(signal);
      const mimeType = options?.type?.mime ?? FILE_TYPE;
      const transient = options?.transient === true;
      const created = await native(
        () =>
          plugin.create({
            suggestedName,
            ...(mimeType !== FILE_TYPE && { mimeType }),
            // The grant of the dialog lasts as long as the activity, which
            // is enough to write once: the app only has so many to persist.
            ...(transient && { persist: false })
          }),
        "write-failed"
      );
      if (created.cancelled) return null;
      const written = await write(created.uri, source, signal, true);
      return {
        ref: transient ? null : { kind: "android", uri: created.uri },
        name: written || created.name || suggestedName
      };
    },

    async saveTo(ref, source, options) {
      if (ref.kind !== "android") {
        throw new ProjectFileError("permission-lost", "not an Android file");
      }
      const written = await write(ref.uri, source, options?.signal, false);
      return { ref, name: written };
    },

    async forget(ref) {
      if (ref.kind !== "android") return;
      try {
        await plugin.forget({ uri: ref.uri });
      } catch {
        // A permission that cannot be given back is only a slot in a list.
      }
    }
  };
}

// ---------------------------------------------------------------------- Web

// The pickers and the permission methods of the File System Access API are
// not in lib.dom (Chromium only).
interface WebPickerOptions {
  types?: { description?: string; accept: Record<string, string[]> }[];
  excludeAcceptAllOption?: boolean;
  multiple?: boolean;
  suggestedName?: string;
}

type WebPermissionState = "granted" | "denied" | "prompt";

/** A file handle with what Chromium adds to it. */
interface WebFileHandle extends FileSystemFileHandle {
  queryPermission?(descriptor: {
    mode: "read" | "readwrite";
  }): Promise<WebPermissionState>;
  requestPermission?(descriptor: {
    mode: "read" | "readwrite";
  }): Promise<WebPermissionState>;
  remove?(): Promise<void>;
}

/** The little of an element the fallback uses. */
interface WebFallbackElement {
  click(): void;
  remove(): void;
  addEventListener(type: string, listener: () => void): void;
  style: { display: string };
  href?: string;
  download?: string;
  type?: string;
  accept?: string;
  files?: ArrayLike<File> | null;
}

/**
 * What a browser offers: both pickers of the File System Access API, or
 * neither. Without them, the document and the URL functions the download and
 * the file input need (those of the page by default).
 */
export interface WebFileScope {
  showOpenFilePicker?: (
    options?: WebPickerOptions
  ) => Promise<FileSystemFileHandle[]>;
  showSaveFilePicker?: (
    options?: WebPickerOptions
  ) => Promise<FileSystemFileHandle>;
  document?: {
    createElement(tag: string): unknown;
    body: { appendChild(element: never): unknown };
  };
  createObjectURL?: (blob: Blob) => string;
  revokeObjectURL?: (url: string) => void;
  /**
   * Whether the page is in a click or a key press of the user, where the
   * browser tells (`navigator.userActivation`): a file dialog is only shown
   * from there.
   */
  userActivation?: { readonly isActive: boolean } | undefined;
}

function pickerTypes(type: FileType): NonNullable<WebPickerOptions["types"]> {
  return [
    { description: type.description, accept: { [type.mime]: [type.extension] } }
  ];
}

const PICKER_TYPES = pickerTypes(PROJECT_FILE_TYPE);

function webError(
  error: unknown,
  fallback: ProjectFileErrorKind
): ProjectFileError {
  const name = errorName(error);
  const kind: ProjectFileErrorKind =
    name === "QuotaExceededError"
      ? "no-space"
      : // Refused, or the file was moved or deleted since it was chosen.
        fallback === "write-failed" &&
          (name === "NotAllowedError" ||
            name === "NotFoundError" ||
            name === "SecurityError")
        ? "permission-lost"
        : fallback;
  return new ProjectFileError(kind, errorMessage(error), error);
}

function accessProjectFiles(
  showOpenFilePicker: NonNullable<WebFileScope["showOpenFilePicker"]>,
  showSaveFilePicker: NonNullable<WebFileScope["showSaveFilePicker"]>
): ProjectFiles {
  /** A call to the file system, whose failure becomes a ProjectFileError. */
  async function sink<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (error) {
      throw webError(error, "write-failed");
    }
  }

  async function write(
    handle: WebFileHandle,
    source: ProjectFileSource,
    signal: AbortSignal | undefined
  ): Promise<void> {
    throwIfAborted(signal);
    // The browser writes to a file of its own, which replaces the chosen one
    // on close(): until then the previous content is untouched.
    const writable = await sink(() => handle.createWritable());
    try {
      for await (const chunk of source(signal)) {
        throwIfAborted(signal);
        await sink(() => writable.write(chunk as Uint8Array<ArrayBuffer>));
      }
      throwIfAborted(signal);
      await sink(() => writable.close());
    } catch (error) {
      await writable.abort().catch(() => undefined);
      throw error;
    }
  }

  return {
    canOverwrite: true,

    async pickAndRead(options) {
      if (options?.incoming === true) return null;
      const signal = options?.signal;
      throwIfAborted(signal);
      let handle: FileSystemFileHandle | undefined;
      try {
        [handle] = await showOpenFilePicker({
          types: PICKER_TYPES,
          multiple: false
        });
      } catch (error) {
        // The picker rejects when the user closes it, and when the browser
        // refuses to show it: the click it was asked from is too old (a
        // save came first and took its time). No file was chosen either
        // way, and none failed to be read.
        const name = errorName(error);
        if (
          name === "AbortError" ||
          name === "SecurityError" ||
          name === "NotAllowedError"
        ) {
          return null;
        }
        throw webError(error, "read-failed");
      }
      if (!handle) return null;
      throwIfAborted(signal);
      let file: File;
      try {
        file = await handle.getFile();
      } catch (error) {
        throw webError(error, "read-failed");
      }
      if (file.size > (options?.maxBytes ?? DEFAULT_MAX_BYTES)) {
        throw new ProjectFileError("too-large");
      }
      return { ref: { kind: "web", handle }, name: file.name, blob: file };
    },

    async saveAs(source, suggestedName, options) {
      const signal = options?.signal;
      throwIfAborted(signal);
      let handle: WebFileHandle;
      try {
        handle = await showSaveFilePicker({
          suggestedName,
          types: options?.type ? pickerTypes(options.type) : PICKER_TYPES
        });
      } catch (error) {
        if (errorName(error) === "AbortError") return null;
        throw webError(error, "write-failed");
      }
      // The picker creates the file, unless the user chose one to replace:
      // only a file that was empty may be deleted when the save fails.
      const created = await handle.getFile().then(
        file => file.size === 0,
        () => false
      );
      try {
        await write(handle, source, signal);
      } catch (error) {
        if (created) await handle.remove?.().catch(() => undefined);
        throw error;
      }
      return {
        ref: options?.transient === true ? null : { kind: "web", handle },
        name: handle.name
      };
    },

    async saveTo(ref, source, options) {
      if (ref.kind !== "web") {
        throw new ProjectFileError("permission-lost", "not a browser file");
      }
      const handle: WebFileHandle = ref.handle;
      throwIfAborted(options?.signal);
      // A handle that comes back from IndexedDB has lost its permission: the
      // browser asks again, which it only does on a click or a key.
      let state: WebPermissionState = "granted";
      try {
        if (handle.queryPermission) {
          state = await handle.queryPermission({ mode: "readwrite" });
        }
        if (state === "prompt" && handle.requestPermission) {
          state = await handle.requestPermission({ mode: "readwrite" });
        }
      } catch (error) {
        throw new ProjectFileError(
          "permission-lost",
          errorMessage(error),
          error
        );
      }
      if (state !== "granted") throw new ProjectFileError("permission-lost");
      await write(handle, source, options?.signal);
      return { ref, name: handle.name };
    },

    // The browser has no way to give a permission back.
    forget: () => Promise.resolve()
  };
}

function fallbackProjectFiles(scope: WebFileScope): ProjectFiles {
  const page = (): NonNullable<WebFileScope["document"]> =>
    scope.document ?? document;

  function element(tag: string): WebFallbackElement {
    const created = page().createElement(tag) as WebFallbackElement;
    // Some browsers ignore a click on an element that is not in the page.
    created.style.display = "none";
    page().body.appendChild(created as never);
    return created;
  }

  return {
    canOverwrite: false,

    pickAndRead(options) {
      if (options?.incoming === true) return Promise.resolve(null);
      const signal = options?.signal;
      if (signal?.aborted) return Promise.reject(abortError());
      // Outside a click or a key press the browser drops the click on the
      // input without a word: neither event below would ever come.
      // A browser that does not tell is asked as before: the progress of
      // the open has a cancel button.
      if (scope.userActivation?.isActive === false) {
        return Promise.resolve(null);
      }
      return new Promise<OpenedProjectFile | null>((resolve, reject) => {
        const input = element("input");
        input.type = "file";
        input.accept = FILE_EXTENSION;
        const onAbort = (): void => finish(() => reject(abortError()));
        function finish(settle: () => void): void {
          signal?.removeEventListener("abort", onAbort);
          input.remove();
          settle();
        }
        signal?.addEventListener("abort", onAbort, { once: true });
        input.addEventListener("cancel", () => finish(() => resolve(null)));
        input.addEventListener("change", () => {
          const file = input.files?.[0];
          if (!file) {
            finish(() => resolve(null));
          } else if (file.size > (options?.maxBytes ?? DEFAULT_MAX_BYTES)) {
            finish(() => reject(new ProjectFileError("too-large")));
          } else {
            finish(() => resolve({ ref: null, name: file.name, blob: file }));
          }
        });
        input.click();
      });
    },

    async saveAs(source, suggestedName, options) {
      const signal = options?.signal;
      throwIfAborted(signal);
      const parts: Blob[] = [];
      for await (const chunk of source(signal)) {
        throwIfAborted(signal);
        // A blob of its own for each chunk: the source may give views of a
        // buffer it goes on using, and the file made of these blobs then
        // shares their bytes, where one made of arrays would copy them all
        // a second time.
        parts.push(new Blob([chunk as Uint8Array<ArrayBuffer>]));
      }
      throwIfAborted(signal);
      const createObjectURL =
        scope.createObjectURL ?? ((blob: Blob) => URL.createObjectURL(blob));
      const revokeObjectURL =
        scope.revokeObjectURL ?? ((url: string) => URL.revokeObjectURL(url));
      let url: string;
      try {
        url = createObjectURL(
          new Blob(parts, { type: options?.type?.mime ?? FILE_TYPE })
        );
      } catch (error) {
        throw new ProjectFileError("write-failed", errorMessage(error), error);
      }
      try {
        const link = element("a");
        link.href = url;
        link.download = suggestedName;
        link.click();
        link.remove();
      } catch (error) {
        revokeObjectURL(url);
        throw new ProjectFileError("write-failed", errorMessage(error), error);
      }
      // The download starts after the click: the URL must outlive it a little.
      setTimeout(() => revokeObjectURL(url), 60_000);
      // Whether the browser kept the file, and under which name, is not known.
      return { ref: null, name: suggestedName };
    },

    saveTo() {
      return Promise.reject(
        new ProjectFileError("permission-lost", "nothing to write back to")
      );
    },

    forget: () => Promise.resolve()
  };
}

export function createWebProjectFiles(scope: WebFileScope): ProjectFiles {
  const { showOpenFilePicker, showSaveFilePicker } = scope;
  return showOpenFilePicker && showSaveFilePicker
    ? accessProjectFiles(showOpenFilePicker, showSaveFilePicker)
    : fallbackProjectFiles(scope);
}

// ----------------------------------------------------------------- Platform

/** Reads the cache copy through the web view, as picked photos are read. */
async function fetchCacheFile(
  path: string,
  signal?: AbortSignal
): Promise<Blob> {
  const response = await fetch(
    Capacitor.convertFileSrc(path),
    signal ? { signal } : undefined
  );
  if (!response.ok) {
    throw new Error(`cannot read the document: HTTP ${response.status}`);
  }
  return response.blob();
}

/** The pickers of the page, called on it: they refuse another `this`. */
function pageScope(): WebFileScope {
  const page = globalThis as unknown as WebFileScope;
  if (
    typeof page.showOpenFilePicker !== "function" ||
    typeof page.showSaveFilePicker !== "function"
  ) {
    return {
      // Looked at when the dialog is asked for, not now.
      get userActivation() {
        return (
          globalThis.navigator as
            | { userActivation?: { readonly isActive: boolean } }
            | undefined
        )?.userActivation;
      }
    };
  }
  return {
    showOpenFilePicker: options => page.showOpenFilePicker!(options),
    showSaveFilePicker: options => page.showSaveFilePicker!(options)
  };
}

let nativePlugin: ProjectFilePlugin | undefined;
let nativeFiles: ProjectFiles | undefined;
let webFiles: ProjectFiles | undefined;

/**
 * The plugin of the Android app, registered once: the files and the print
 * (document-output.ts) share its write sessions. Only call it on Android.
 */
export function nativeProjectFilePlugin(): ProjectFilePlugin {
  nativePlugin ??= registerPlugin<ProjectFilePlugin>("ProjectFile");
  return nativePlugin;
}

function platformFiles(): ProjectFiles {
  if (Capacitor.getPlatform() === "android") {
    nativeFiles ??= createNativeProjectFiles(nativeProjectFilePlugin(), {
      fetchBlob: fetchCacheFile
    });
    return nativeFiles;
  }
  webFiles ??= createWebProjectFiles(pageScope());
  return webFiles;
}

/** The files of the platform the app runs on, which is looked at when called. */
export const projectFiles: ProjectFiles = {
  get canOverwrite() {
    return platformFiles().canOverwrite;
  },
  pickAndRead: options => platformFiles().pickAndRead(options),
  onIncoming: listener => platformFiles().onIncoming?.(listener),
  saveAs: (source, suggestedName, options) =>
    platformFiles().saveAs(source, suggestedName, options),
  saveTo: (ref, source, options) =>
    platformFiles().saveTo(ref, source, options),
  forget: ref => platformFiles().forget(ref)
};
