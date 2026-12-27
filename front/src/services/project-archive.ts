import JSZip from "jszip";

import {
  assetFileType,
  buildProjectFile,
  parseProjectFile,
  PROJECT_JSON_NAME,
  PROJECT_LIMITS,
  ProjectValidationError,
  type ProjectAssetInput,
  type ProjectFile
} from "@/editor/project-schema";
import type { Asset, Page } from "@/editor/types";

import { abortError, isAbortError } from "./abort";

/**
 * The .a4p file: a ZIP archive holding `project.json` and the original
 * bytes of every image. JSZip is used nowhere else, so that the way the
 * archive is made can change without the rest of the app knowing.
 */

export type ProjectArchiveErrorKind =
  | "not-an-archive"
  | "unsupported-version"
  | "invalid"
  | "too-large"
  | "missing-image";

export class ProjectArchiveError extends Error {
  readonly kind: ProjectArchiveErrorKind;
  /** Entry name or validation path, for logs. */
  readonly detail: string | undefined;

  constructor(kind: ProjectArchiveErrorKind, detail?: string) {
    super(
      detail === undefined
        ? `Project archive: ${kind}`
        : `Project archive: ${kind} (${detail})`
    );
    this.name = "ProjectArchiveError";
    this.kind = kind;
    this.detail = detail;
  }
}

export interface ProjectArchiveContent {
  pages: Page[];
  assets: readonly Asset[];
  currentPageIndex: number;
}

export interface ArchiveOptions {
  signal?: AbortSignal;
  onProgress?: (fraction: number) => void;
}

/** Bytes of the image looked at to tell its type. */
const HEAD_BYTES = 16;
const OCTET_STREAM = "application/octet-stream";

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw abortError();
}

function fromValidation(error: unknown): unknown {
  return error instanceof ProjectValidationError
    ? new ProjectArchiveError(error.kind, error.path)
    : error;
}

/** Sizes and signatures of the ZIP records the writer puts together. */
const LOCAL_HEADER_BYTES = 30;
const LOCAL_SIGNATURE = 0x04034b50;
const CENTRAL_HEADER_BYTES = 46;
const CENTRAL_SIGNATURE = 0x02014b50;
/** Where a central record says at which byte of the file its entry starts. */
const CENTRAL_OFFSET_FIELD = 42;
const END_BYTES = 22;
const END_SIGNATURE = 0x06054b50;

function viewOf(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/**
 * What JSZip makes of an archive, as chunks, in file order. The stream only
 * goes on once the consumer, which may be a slow bridge to native code, has
 * taken what was produced.
 */
async function* zipChunks(
  zip: JSZip,
  signal: AbortSignal | undefined
): AsyncGenerator<Uint8Array, void, void> {
  // streamFiles: false gives plain local headers, with the sizes in them
  // (no data descriptors).
  const stream = zip.generateInternalStream({
    type: "uint8array",
    streamFiles: false
  });
  const queue: Uint8Array[] = [];
  let ended = false;
  let failure: unknown;
  let wake: (() => void) | null = null;
  const notify = (): void => {
    const waiting = wake;
    wake = null;
    waiting?.();
  };
  stream.on("data", chunk => {
    queue.push(chunk);
    stream.pause();
    notify();
  });
  stream.on("error", error => {
    failure = error;
    ended = true;
    notify();
  });
  stream.on("end", () => {
    ended = true;
    notify();
  });
  signal?.addEventListener("abort", notify);

  try {
    for (;;) {
      throwIfAborted(signal);
      const chunk = queue.shift();
      if (chunk) {
        yield chunk;
        continue;
      }
      if (failure !== undefined) throw failure;
      if (ended) return;
      const next = new Promise<void>(resolve => {
        wake = resolve;
      });
      stream.resume();
      await next;
    }
  } finally {
    signal?.removeEventListener("abort", notify);
    // Also when the consumer stops early: nothing more is produced.
    if (!ended) stream.pause();
  }
}

/**
 * One entry of the archive, made by JSZip as an archive of its own: its
 * local header and its data are given out as they come, and what JSZip
 * wrote after them, the record of the entry for the central directory, is
 * returned for the directory of the whole file.
 */
async function* entryChunks(
  name: string,
  data: string | ArrayBuffer,
  compression: "STORE" | "DEFLATE",
  signal: AbortSignal | undefined
): AsyncGenerator<Uint8Array, Uint8Array<ArrayBuffer>, void> {
  const zip = new JSZip();
  zip.file(name, data, {
    // No "assets/" entry of its own: the archive holds files only.
    createFolders: false,
    compression,
    ...(compression === "DEFLATE" && { compressionOptions: { level: 6 } })
  });

  let head: Uint8Array = new Uint8Array(0);
  /** Bytes of the local header and of the data not given out yet. */
  let localLeft = -1;
  const after: Uint8Array[] = [];
  let afterBytes = 0;
  for await (const chunk of zipChunks(zip, signal)) {
    let rest = chunk;
    if (localLeft < 0) {
      // The header tells how long the data is; it may come in pieces.
      head =
        head.length === 0
          ? chunk
          : concat([head, chunk], head.length + chunk.length);
      if (head.length < LOCAL_HEADER_BYTES) continue;
      const view = viewOf(head);
      if (
        view.getUint32(0, true) !== LOCAL_SIGNATURE ||
        (view.getUint16(6, true) & 0x08) !== 0
      ) {
        throw new Error(`unexpected archive entry: ${name}`);
      }
      localLeft =
        LOCAL_HEADER_BYTES +
        view.getUint16(26, true) +
        view.getUint16(28, true) +
        view.getUint32(18, true);
      rest = head;
    }
    if (localLeft > 0) {
      const part = rest.length > localLeft ? rest.subarray(0, localLeft) : rest;
      localLeft -= part.length;
      rest = rest.subarray(part.length);
      yield part;
    }
    if (rest.length > 0) {
      after.push(rest);
      afterBytes += rest.length;
    }
  }

  // A fresh buffer: the offset of the entry is written into it.
  const tail = concat(after, afterBytes);
  const recordBytes = tail.length - END_BYTES;
  if (
    localLeft !== 0 ||
    recordBytes < CENTRAL_HEADER_BYTES ||
    viewOf(tail).getUint32(0, true) !== CENTRAL_SIGNATURE ||
    viewOf(tail).getUint32(recordBytes, true) !== END_SIGNATURE
  ) {
    throw new Error(`unexpected archive entry: ${name}`);
  }
  return tail.subarray(0, recordBytes);
}

/**
 * The archive as chunks of any size, in file order. Rejects with
 * abortError() when the signal aborts, with a ProjectArchiveError when the
 * content does not validate: nothing is written that would not open again.
 *
 * One image is in memory at a time. JSZip reads all it is given before it
 * writes anything, which for a whole document is hundreds of megabytes: it
 * is given one entry at a time instead, and the entries are put together
 * here, under one central directory.
 */
export async function* writeProjectArchive(
  content: ProjectArchiveContent,
  options: ArchiveOptions = {}
): AsyncGenerator<Uint8Array, void, void> {
  const { signal, onProgress } = options;
  throwIfAborted(signal);

  const inputs: ProjectAssetInput[] = [];
  let imageBytes = 0;
  for (const asset of content.assets) {
    const { blob, ...meta } = asset;
    // What the reader would refuse is refused here, while the user still
    // has the document open.
    if (blob.size === 0) throw new ProjectArchiveError("invalid", asset.id);
    imageBytes += blob.size;
    if (
      blob.size > PROJECT_LIMITS.assetBytes ||
      imageBytes > PROJECT_LIMITS.imagesBytes
    ) {
      throw new ProjectArchiveError("too-large", asset.id);
    }
    const head = new Uint8Array(await blob.slice(0, HEAD_BYTES).arrayBuffer());
    throwIfAborted(signal);
    inputs.push({ ...meta, type: assetFileType(blob.type, head) });
  }

  let project: ProjectFile;
  try {
    project = buildProjectFile({
      pages: content.pages,
      currentPageIndex: content.currentPageIndex,
      assets: inputs
    });
  } catch (error) {
    throw fromValidation(error);
  }
  // As bytes: it is what the reader counts, and refuses over its limit.
  const json = new TextEncoder().encode(JSON.stringify(project));
  if (json.length > PROJECT_LIMITS.jsonBytes) {
    throw new ProjectArchiveError("too-large", PROJECT_JSON_NAME);
  }

  // The images are nearly all of the file: what is around them (headers,
  // directory) only keeps the progress a little short of the end.
  const expected = imageBytes + json.length;
  let written = 0;
  const directory: Uint8Array[] = [];
  let directoryBytes = 0;

  async function* entry(
    name: string,
    data: string | ArrayBuffer,
    compression: "STORE" | "DEFLATE"
  ): AsyncGenerator<Uint8Array, void, void> {
    const offset = written;
    const chunks = entryChunks(name, data, compression, signal);
    try {
      for (;;) {
        const next = await chunks.next();
        if (next.done) {
          const record = next.value;
          viewOf(record).setUint32(CENTRAL_OFFSET_FIELD, offset, true);
          directory.push(record);
          directoryBytes += record.length;
          return;
        }
        written += next.value.length;
        onProgress?.(Math.min(written / expected, 0.99));
        yield next.value;
      }
    } finally {
      // Also when the consumer stops early: JSZip is told to stop.
      await chunks.return(new Uint8Array(0));
    }
  }

  // First, so that a reader finds it without walking past the images.
  yield* entry(PROJECT_JSON_NAME, json.buffer, "DEFLATE");
  for (const [index, file] of project.assets.entries()) {
    throwIfAborted(signal);
    const asset = content.assets[index];
    if (!asset) throw new ProjectArchiveError("invalid", file.file);
    // Images do not compress: stored, they cost no time and can be read
    // back in place. The bytes are let go of once they are written.
    const bytes = await asset.blob.arrayBuffer();
    throwIfAborted(signal);
    yield* entry(file.file, bytes, "STORE");
  }

  throwIfAborted(signal);
  const end = new Uint8Array(directoryBytes + END_BYTES);
  let position = 0;
  for (const record of directory) {
    end.set(record, position);
    position += record.length;
  }
  const view = viewOf(end);
  view.setUint32(position, END_SIGNATURE, true);
  // One disk; the limits on pages and assets keep the count and the
  // offsets far below what these fields can hold (no ZIP64).
  view.setUint16(position + 8, directory.length, true);
  view.setUint16(position + 10, directory.length, true);
  view.setUint32(position + 12, directoryBytes, true);
  view.setUint32(position + 16, written, true);
  onProgress?.(1);
  yield end;
}

/** The same, collected; type "application/octet-stream". */
export async function projectArchiveBlob(
  content: ProjectArchiveContent,
  options?: ArchiveOptions
): Promise<Blob> {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  for await (const chunk of writeProjectArchive(content, options)) {
    // A chunk is a view of a buffer the writer still uses: copied.
    parts.push(chunk.slice());
  }
  return new Blob(parts, { type: OCTET_STREAM });
}

// `internalStream` is public JSZip API (documented) that its typings omit.
interface EntryStream {
  on(event: "data", callback: (chunk: Uint8Array) => void): EntryStream;
  on(event: "end", callback: () => void): EntryStream;
  on(event: "error", callback: (error: Error) => void): EntryStream;
  resume(): EntryStream;
  pause(): EntryStream;
}
type ZipEntry = JSZip.JSZipObject & {
  internalStream(type: "uint8array"): EntryStream;
};

/** The entry of that exact name, as the archive itself names it. */
function findEntry(zip: JSZip, name: string): ZipEntry | null {
  const entry = zip.file(name);
  if (!entry || entry.dir) return null;
  // JSZip rewrites names that climb out ("a/../../x" is loaded as "x") and
  // keeps the original here: an entry reached under a rewritten name is
  // not the one the document names.
  if (entry.unsafeOriginalName !== name) return null;
  return entry as ZipEntry;
}

/** The longest comment the end record of an archive can carry. */
const MAX_COMMENT_BYTES = 0xffff;
/**
 * The largest central directory read. One of 500 images and project.json,
 * as the writer makes it, is under 64 KiB; a larger one is not a document
 * of the app, and JSZip would build an object for each of its records.
 */
const MAX_DIRECTORY_BYTES = 256 * 1024;

/**
 * Looks at the end record of the archive before JSZip is given the file:
 * JSZip loads every record of the central directory, whatever their number,
 * and a small file can hold millions of them. The size the end record
 * declares is what bounds them (JSZip reads the directory from that many
 * bytes before the end record, and stops at it).
 */
async function checkDirectory(file: Blob): Promise<void> {
  let tail: Uint8Array;
  try {
    tail = new Uint8Array(
      await file
        .slice(Math.max(file.size - END_BYTES - MAX_COMMENT_BYTES, 0))
        .arrayBuffer()
    );
  } catch {
    throw new ProjectArchiveError("not-an-archive");
  }
  const view = viewOf(tail);
  // The last signature of the file, as JSZip looks for it.
  let end = -1;
  for (let index = tail.length - 4; index >= 0; index--) {
    if (view.getUint32(index, true) === END_SIGNATURE) {
      end = index;
      break;
    }
  }
  if (end < 0 || end + END_BYTES > tail.length) {
    throw new ProjectArchiveError("not-an-archive");
  }
  const entries = view.getUint16(end + 10, true);
  const directoryBytes = view.getUint32(end + 12, true);
  const directoryOffset = view.getUint32(end + 16, true);
  // ZIP64, which the writer never makes: its real numbers are elsewhere.
  // Any of the six fields JSZip takes for the marker, the two disk numbers
  // included: one of them alone sends it to the ZIP64 records.
  if (
    view.getUint16(end + 4, true) === 0xffff ||
    view.getUint16(end + 6, true) === 0xffff ||
    view.getUint16(end + 8, true) === 0xffff ||
    entries === 0xffff ||
    directoryBytes === 0xffffffff ||
    directoryOffset === 0xffffffff
  ) {
    throw new ProjectArchiveError("not-an-archive");
  }
  if (directoryBytes > MAX_DIRECTORY_BYTES) {
    throw new ProjectArchiveError("too-large");
  }
}

class EntryTooLarge extends Error {}

/**
 * The bytes of an entry, read while counting them: the size the archive
 * declares can lie, so the count is what stops a deflate bomb.
 */
function readEntry(
  entry: ZipEntry,
  maxBytes: number,
  signal: AbortSignal | undefined
): Promise<{ chunks: Uint8Array[]; size: number }> {
  return new Promise((resolve, reject) => {
    const stream = entry.internalStream("uint8array");
    const chunks: Uint8Array[] = [];
    let size = 0;
    let settled = false;
    const stop = (error: unknown): void => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener("abort", onAbort);
      stream.pause();
      reject(error);
    };
    const onAbort = (): void => stop(abortError());
    signal?.addEventListener("abort", onAbort);
    stream.on("data", chunk => {
      if (settled) return;
      size += chunk.length;
      if (size > maxBytes) stop(new EntryTooLarge());
      else chunks.push(chunk);
    });
    stream.on("error", error => stop(error));
    stream.on("end", () => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener("abort", onAbort);
      resolve({ chunks, size });
    });
    stream.resume();
  });
}

function concat(
  chunks: readonly Uint8Array[],
  size: number
): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

async function readProjectJson(
  zip: JSZip,
  signal: AbortSignal | undefined
): Promise<ProjectFile> {
  const entry = findEntry(zip, PROJECT_JSON_NAME);
  if (!entry)
    throw new ProjectArchiveError("not-an-archive", PROJECT_JSON_NAME);

  let bytes: Uint8Array;
  try {
    const { chunks, size } = await readEntry(
      entry,
      PROJECT_LIMITS.jsonBytes,
      signal
    );
    bytes = concat(chunks, size);
  } catch (error) {
    if (isAbortError(error)) throw error;
    if (error instanceof EntryTooLarge) {
      throw new ProjectArchiveError("too-large", PROJECT_JSON_NAME);
    }
    // Bad deflate data, or a size that is not the declared one: damaged.
    throw new ProjectArchiveError("invalid", PROJECT_JSON_NAME);
  }

  let parsed: unknown;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    parsed = JSON.parse(text);
  } catch {
    throw new ProjectArchiveError("invalid", PROJECT_JSON_NAME);
  }
  try {
    return parseProjectFile(parsed);
  } catch (error) {
    throw fromValidation(error);
  }
}

/**
 * Reads and validates. The images are NOT decoded here. Assets come back in
 * the order of project.json, their Blob typed with the entry type ("" for
 * octet-stream). Rejects with a ProjectArchiveError, or abortError().
 */
export async function readProjectArchive(
  file: Blob,
  options: ArchiveOptions = {}
): Promise<ProjectArchiveContent> {
  const { signal, onProgress } = options;
  throwIfAborted(signal);
  if (file.size === 0) throw new ProjectArchiveError("not-an-archive");
  if (file.size > PROJECT_LIMITS.archiveBytes) {
    throw new ProjectArchiveError("too-large");
  }

  await checkDirectory(file);
  throwIfAborted(signal);

  let zip: JSZip;
  try {
    // Loading reads the directory only: no entry is inflated yet.
    zip = await JSZip.loadAsync(await file.arrayBuffer());
  } catch (error) {
    // The whole file could not be held in memory.
    if (error instanceof RangeError) throw new ProjectArchiveError("too-large");
    // Not a zip at all, a cut one, or an encrypted one.
    throw new ProjectArchiveError("not-an-archive");
  }
  throwIfAborted(signal);

  const project = await readProjectJson(zip, signal);

  const assets: Asset[] = [];
  // Entries may be deflated, and each could then inflate to the limit of
  // one image: together they are held to the limit of a whole file.
  let imageBytes = 0;
  for (const entry of project.assets) {
    throwIfAborted(signal);
    // By its exact name only, which validation made "assets/<id>.<ext>":
    // entries the document does not name are never read.
    const zipEntry = findEntry(zip, entry.file);
    if (!zipEntry) throw new ProjectArchiveError("missing-image", entry.file);

    let read: { chunks: Uint8Array[]; size: number };
    try {
      read = await readEntry(
        zipEntry,
        Math.min(
          PROJECT_LIMITS.assetBytes,
          // What the writer allows, so that a file that opens can be
          // saved again.
          PROJECT_LIMITS.imagesBytes - imageBytes
        ),
        signal
      );
    } catch (error) {
      if (isAbortError(error)) throw error;
      if (error instanceof EntryTooLarge) {
        throw new ProjectArchiveError("too-large", entry.file);
      }
      throw new ProjectArchiveError("missing-image", entry.file);
    }
    if (read.size === 0) {
      throw new ProjectArchiveError("missing-image", entry.file);
    }
    imageBytes += read.size;

    const asset: Asset = {
      id: entry.id,
      // The Blob copies them: a stored entry is read as views of the
      // archive buffer, which must not stay alive for one image.
      blob: new Blob(read.chunks as Uint8Array<ArrayBuffer>[], {
        type: entry.type === OCTET_STREAM ? "" : entry.type
      }),
      width: entry.width,
      height: entry.height,
      name: entry.name,
      source: entry.source
    };
    if (entry.sourceId !== undefined) asset.sourceId = entry.sourceId;
    assets.push(asset);
    onProgress?.(assets.length / project.assets.length);
  }
  if (project.assets.length === 0) onProgress?.(1);
  throwIfAborted(signal);

  return {
    pages: project.pages,
    assets,
    currentPageIndex: project.currentPageIndex
  };
}
