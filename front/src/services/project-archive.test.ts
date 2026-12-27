import JSZip from "jszip";
import { describe, expect, it, vi } from "vitest";

import { PROJECT_LIMITS } from "@/editor/project-schema";
import type { Asset, Page } from "@/editor/types";

import { isAbortError } from "./abort";
import {
  ProjectArchiveError,
  projectArchiveBlob,
  readProjectArchive,
  writeProjectArchive,
  type ProjectArchiveContent,
  type ProjectArchiveErrorKind
} from "./project-archive";

function fromBase64(base64: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(base64), character => character.charCodeAt(0));
}

/** A real 1 x 1 PNG. */
const PNG = fromBase64(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="
);
/** A real 1 x 1 baseline JPEG. */
const JPEG = fromBase64(
  "/9j/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9sAQwAPDw8PDw8aDw8aJBoaGiQxJCQkJDE+MTExMTE+Sz4+Pj4+PktLS0tLS0tLWlpaWlpaaWlpaWl2dnZ2dnZ2dnZ2/9sAQwESExMeHB40HBw0e1RFVHt7e3t7e3t7e3t7e3t7e3t7e3t7e3t7e3t7e3t7e3t7e3t7e3t7e3t7e3t7e3t7e3t7/90ABAAB/9oADAMBAAIRAxEAPwCeiiivcMz/2Q=="
);
/** Bytes no image format starts with: an image the app could not name. */
const UNNAMED = Uint8Array.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);

/** Three pages of mixed orientations; "tray" is shown by no page. */
function content(): ProjectArchiveContent {
  const pages: Page[] = [
    {
      id: "page-1",
      orientation: "portrait",
      items: [
        {
          id: "item-1",
          type: "photo",
          x: 105,
          y: 148.5,
          width: 100,
          height: 100,
          rotation: 15,
          assetId: "png",
          crop: { x: 0, y: 0, width: 1, height: 1 }
        },
        {
          id: "item-2",
          type: "text",
          x: 105,
          y: 20,
          width: 150,
          height: 12,
          rotation: 0,
          text: "Été 2026 — 夏",
          fontFamily: "Caveat",
          fontSize: 32,
          color: "#336699",
          align: "left",
          bold: false,
          italic: true
        }
      ]
    },
    { id: "page-2", orientation: "landscape", items: [] },
    {
      id: "page-3",
      orientation: "landscape",
      items: [
        {
          id: "item-3",
          type: "photo",
          x: 50,
          y: 50,
          width: 30,
          height: 30,
          rotation: 0,
          assetId: "jpeg",
          crop: { x: 0.25, y: 0.25, width: 0.5, height: 0.5 }
        }
      ]
    }
  ];
  const assets: Asset[] = [
    {
      id: "png",
      // A source that gave a wrong type: the bytes decide.
      blob: new Blob([PNG], { type: "image/jpeg" }),
      width: 1,
      height: 1,
      name: "pixel.png",
      source: "device"
    },
    {
      id: "jpeg",
      blob: new Blob([JPEG]),
      width: 1,
      height: 1,
      name: "IMG_0001.JPG",
      source: "google",
      sourceId: "media-item-1"
    },
    {
      id: "tray",
      blob: new Blob([UNNAMED], { type: "image/heic" }),
      width: 3,
      height: 2,
      name: "",
      source: "sample"
    }
  ];
  return { pages, assets, currentPageIndex: 2 };
}

async function bytesOf(blob: Blob): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await blob.arrayBuffer());
}

async function failure(
  promise: Promise<unknown>
): Promise<ProjectArchiveError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ProjectArchiveError) return error;
    throw error;
  }
  throw new Error("Expected a ProjectArchiveError");
}

async function refusal(
  file: Blob | Promise<Blob>
): Promise<ProjectArchiveErrorKind> {
  return (await failure(readProjectArchive(await file))).kind;
}

/** A valid project.json for the given assets ("assets/<id>.png" each). */
function projectJson(ids: readonly string[] = ["a1"]): Record<string, unknown> {
  return {
    format: "a4photos",
    version: 1,
    currentPageIndex: 0,
    pages: [{ id: "p1", orientation: "portrait", items: [] }],
    assets: ids.map(id => ({
      id,
      file: `assets/${id}.png`,
      type: "image/png",
      width: 1,
      height: 1,
      name: "",
      source: "device"
    }))
  };
}

/** An archive made by hand, as a hostile file would be. */
async function archive(
  fill: (zip: JSZip) => void,
  options: JSZip.JSZipGeneratorOptions<"blob"> = {}
): Promise<Blob> {
  const zip = new JSZip();
  fill(zip);
  return zip.generateAsync({ ...options, type: "blob" });
}

interface LocalEntry {
  name: string;
  method: number;
  flags: number;
  compressedSize: number;
  dataOffset: number;
}

/** Walks the local file headers of an archive, in file order. */
function localEntries(bytes: Uint8Array): LocalEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entries: LocalEntry[] = [];
  let offset = 0;
  while (view.getUint32(offset, true) === 0x04034b50) {
    const flags = view.getUint16(offset + 6, true);
    const method = view.getUint16(offset + 8, true);
    const compressedSize = view.getUint32(offset + 18, true);
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const name = new TextDecoder().decode(
      bytes.subarray(offset + 30, offset + 30 + nameLength)
    );
    const dataOffset = offset + 30 + nameLength + extraLength;
    entries.push({ name, method, flags, compressedSize, dataOffset });
    offset = dataOffset + compressedSize;
  }
  return entries;
}

function indexOfBytes(haystack: Uint8Array, needle: Uint8Array): number {
  outer: for (
    let start = 0;
    start <= haystack.length - needle.length;
    start++
  ) {
    for (let index = 0; index < needle.length; index++) {
      if (haystack[start + index] !== needle[index]) continue outer;
    }
    return start;
  }
  return -1;
}

describe("writeProjectArchive / readProjectArchive", () => {
  it("round-trips several pages and assets", async () => {
    const original = content();
    const file = await projectArchiveBlob(original);
    expect(file.type).toBe("application/octet-stream");

    const read = await readProjectArchive(file);
    expect(read.pages).toEqual(original.pages);
    expect(read.pages).not.toBe(original.pages);
    expect(read.currentPageIndex).toBe(2);

    // In the order of the document, tray photo included.
    expect(read.assets.map(({ blob: _blob, ...meta }) => meta)).toEqual(
      original.assets.map(({ blob: _blob, ...meta }) => meta)
    );
    expect(Object.hasOwn(read.assets[0]!, "sourceId")).toBe(false);
    expect(await bytesOf(read.assets[0]!.blob)).toEqual(PNG);
    expect(await bytesOf(read.assets[1]!.blob)).toEqual(JPEG);
    expect(await bytesOf(read.assets[2]!.blob)).toEqual(UNNAMED);
    // Typed from the bytes; "" for what could not be named.
    expect(read.assets.map(asset => asset.blob.type)).toEqual([
      "image/png",
      "image/jpeg",
      ""
    ]);
  });

  it("round-trips a document without photos", async () => {
    const empty: ProjectArchiveContent = {
      pages: [{ id: "p", orientation: "landscape", items: [] }],
      assets: [],
      currentPageIndex: 0
    };
    const onProgress = vi.fn();
    const read = await readProjectArchive(await projectArchiveBlob(empty), {
      onProgress
    });
    expect(read).toEqual(empty);
    expect(onProgress).toHaveBeenLastCalledWith(1);
  });

  it("opens again what it read and wrote back", async () => {
    const first = await readProjectArchive(await projectArchiveBlob(content()));
    const second = await readProjectArchive(await projectArchiveBlob(first));
    expect(second.pages).toEqual(first.pages);
    expect(second.assets.map(asset => asset.blob.type)).toEqual([
      "image/png",
      "image/jpeg",
      ""
    ]);
    expect(await bytesOf(second.assets[2]!.blob)).toEqual(UNNAMED);
  });
});

describe("writeProjectArchive", () => {
  it("stores the images uncompressed and deflates project.json first", async () => {
    const bytes = await bytesOf(await projectArchiveBlob(content()));
    const entries = localEntries(bytes);

    expect(entries.map(entry => [entry.name, entry.method])).toEqual([
      ["project.json", 8],
      ["assets/png.png", 0],
      ["assets/jpeg.jpg", 0],
      ["assets/tray.bin", 0]
    ]);
    // Plain local headers: no data descriptor after the data (bit 3).
    expect(entries.every(entry => (entry.flags & 0x08) === 0)).toBe(true);

    // The original bytes are in the file as they are, where the header says.
    const [, png, jpeg, tray] = entries;
    expect(png?.compressedSize).toBe(PNG.length);
    expect(jpeg?.compressedSize).toBe(JPEG.length);
    expect(indexOfBytes(bytes, PNG)).toBe(png?.dataOffset);
    expect(indexOfBytes(bytes, JPEG)).toBe(jpeg?.dataOffset);
    expect(indexOfBytes(bytes, UNNAMED)).toBe(tray?.dataOffset);
  });

  it("writes the project.json of the format, without the blobs", async () => {
    const zip = await JSZip.loadAsync(
      await (await projectArchiveBlob(content())).arrayBuffer()
    );
    const json: unknown = JSON.parse(
      await zip.file("project.json")!.async("string")
    );
    expect(json).toEqual({
      format: "a4photos",
      version: 1,
      pages: content().pages,
      currentPageIndex: 2,
      assets: [
        {
          id: "png",
          file: "assets/png.png",
          type: "image/png",
          width: 1,
          height: 1,
          name: "pixel.png",
          source: "device"
        },
        {
          id: "jpeg",
          file: "assets/jpeg.jpg",
          type: "image/jpeg",
          width: 1,
          height: 1,
          name: "IMG_0001.JPG",
          source: "google",
          sourceId: "media-item-1"
        },
        {
          id: "tray",
          file: "assets/tray.bin",
          type: "application/octet-stream",
          width: 3,
          height: 2,
          name: "",
          source: "sample"
        }
      ]
    });
  });

  it("yields chunks that make the same file as the collected blob", async () => {
    const big = content();
    // Several chunks' worth of incompressible-looking data.
    const noise = new Uint8Array(200_000);
    for (let index = 0; index < noise.length; index++) {
      noise[index] = (index * 2_654_435_761) >>> 24;
    }
    big.assets = [
      ...big.assets,
      {
        id: "big",
        blob: new Blob([noise]),
        width: 10,
        height: 10,
        name: "",
        source: "device"
      }
    ];

    const fractions: number[] = [];
    const chunks: Uint8Array[] = [];
    for await (const chunk of writeProjectArchive(big, {
      onProgress: fraction => fractions.push(fraction)
    })) {
      chunks.push(chunk.slice());
    }
    expect(chunks.length).toBeGreaterThan(3);
    expect(fractions.every(fraction => fraction >= 0 && fraction <= 1)).toBe(
      true
    );
    expect(fractions).toEqual([...fractions].sort((a, b) => a - b));
    expect(fractions.at(-1)).toBe(1);

    const read = await readProjectArchive(
      new Blob(chunks as Uint8Array<ArrayBuffer>[])
    );
    expect(await bytesOf(read.assets[3]!.blob)).toEqual(noise);
  });

  it("reads one image at a time, when its turn comes", async () => {
    const big = content();
    const reads: string[] = [];
    big.assets = big.assets.map(asset => {
      const blob = new Blob([new Uint8Array(100_000).fill(3)]);
      const whole = blob.arrayBuffer.bind(blob);
      // The first bytes are read through slice(): this is the whole image.
      blob.arrayBuffer = () => {
        reads.push(asset.id);
        return whole();
      };
      return { ...asset, blob };
    });

    const generator = writeProjectArchive(big);
    // project.json is out before any image is held in memory.
    await generator.next();
    expect(reads).toEqual([]);

    const seen: string[][] = [];
    for await (const chunk of generator) {
      expect(chunk.length).toBeGreaterThan(0);
      seen.push([...reads]);
    }
    // An image is only read once the one before it is written: several
    // chunks go by with one image read, then with two.
    expect(seen.filter(ids => ids.length === 1).length).toBeGreaterThan(1);
    expect(seen.filter(ids => ids.length === 2).length).toBeGreaterThan(1);
    expect(reads).toEqual(["png", "jpeg", "tray"]);
  });

  it("ends with one central directory that names every entry where it is", async () => {
    const bytes = await bytesOf(await projectArchiveBlob(content()));
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const end = bytes.length - 22;
    expect(view.getUint32(end, true)).toBe(0x06054b50);
    expect(view.getUint16(end + 8, true)).toBe(4);
    expect(view.getUint16(end + 10, true)).toBe(4);
    const size = view.getUint32(end + 12, true);
    const start = view.getUint32(end + 16, true);
    // Nothing between the directory and the end record, and no comment.
    expect(start + size).toBe(end);
    expect(view.getUint16(end + 20, true)).toBe(0);

    const local = localEntries(bytes);
    const named: [string, number][] = [];
    let offset = start;
    while (offset < end) {
      expect(view.getUint32(offset, true)).toBe(0x02014b50);
      const nameLength = view.getUint16(offset + 28, true);
      const name = new TextDecoder().decode(
        bytes.subarray(offset + 46, offset + 46 + nameLength)
      );
      const headerOffset = view.getUint32(offset + 42, true);
      // The record points at the local header of the same entry.
      expect(view.getUint32(headerOffset, true)).toBe(0x04034b50);
      const entry = local.find(one => one.name === name);
      expect(entry?.dataOffset).toBe(headerOffset + 30 + nameLength);
      expect(view.getUint32(offset + 20, true)).toBe(entry?.compressedSize);
      named.push([name, view.getUint16(offset + 10, true)]);
      offset +=
        46 +
        nameLength +
        view.getUint16(offset + 30, true) +
        view.getUint16(offset + 32, true);
    }
    expect(offset).toBe(end);
    expect(named).toEqual([
      ["project.json", 8],
      ["assets/png.png", 0],
      ["assets/jpeg.jpg", 0],
      ["assets/tray.bin", 0]
    ]);
  });

  it("waits for its consumer", async () => {
    const big = content();
    big.assets = [
      ...big.assets,
      {
        id: "big",
        blob: new Blob([new Uint8Array(400_000).fill(7)]),
        width: 10,
        height: 10,
        name: "",
        source: "device"
      }
    ];
    const onProgress = vi.fn();
    const generator = writeProjectArchive(big, { onProgress });
    await generator.next();
    const calls = onProgress.mock.calls.length;
    // Nothing is asked for: nothing more is produced.
    await new Promise(resolve => setTimeout(resolve, 30));
    expect(onProgress.mock.calls.length).toBeLessThanOrEqual(calls + 1);
    expect(onProgress.mock.lastCall?.[0]).toBeLessThan(1);
    await generator.return();
  });

  it("rejects with an abort error when the signal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const generator = writeProjectArchive(content(), {
      signal: controller.signal
    });
    await expect(generator.next()).rejects.toSatisfy(isAbortError);
  });

  it("rejects with an abort error when aborted on the way", async () => {
    const controller = new AbortController();
    const generator = writeProjectArchive(content(), {
      signal: controller.signal
    });
    await generator.next();
    controller.abort();
    await expect(generator.next()).rejects.toSatisfy(isAbortError);
  });

  it("refuses content that does not validate", async () => {
    const orphan = content();
    orphan.assets = orphan.assets.slice(1);
    expect(await failure(projectArchiveBlob(orphan))).toMatchObject({
      kind: "invalid",
      detail: "pages[0].items[0].assetId"
    });

    const index = content();
    index.currentPageIndex = 3;
    expect((await failure(projectArchiveBlob(index))).kind).toBe("invalid");

    const nan = content();
    nan.pages[0]!.items[0]!.width = Number.NaN;
    expect((await failure(projectArchiveBlob(nan))).kind).toBe("invalid");
  });

  it("refuses an empty image, which could not be opened again", async () => {
    const empty = content();
    empty.assets = [
      { ...empty.assets[0]!, blob: new Blob([]) },
      ...empty.assets.slice(1)
    ];
    expect(await failure(projectArchiveBlob(empty))).toMatchObject({
      kind: "invalid",
      detail: "png"
    });
  });

  it("refuses images that leave no room for the rest of a file that opens again", async () => {
    const many = content();
    many.pages = [{ id: "page-1", orientation: "portrait", items: [] }];
    many.currentPageIndex = 0;
    // Sixteen images of the largest size: the limit of a whole file, which
    // the reader applies to the images and all that is around them.
    many.assets = Array.from({ length: 16 }, (_, index) => {
      const blob = new Blob([PNG]);
      Object.defineProperty(blob, "size", { value: PROJECT_LIMITS.assetBytes });
      return { ...many.assets[0]!, id: `image-${index}`, blob };
    });
    expect(PROJECT_LIMITS.assetBytes * many.assets.length).toBeLessThanOrEqual(
      PROJECT_LIMITS.archiveBytes
    );
    expect(await failure(projectArchiveBlob(many))).toMatchObject({
      kind: "too-large",
      detail: "image-15"
    });
  });

  it("refuses a project.json the reader would not read to its end", async () => {
    const wordy = content();
    const text = wordy.pages[0]!.items[1]!;
    // Three bytes each in UTF-8: what counts is bytes, not characters.
    const long = "夏".repeat(PROJECT_LIMITS.textLength);
    const count = Math.ceil(PROJECT_LIMITS.jsonBytes / (3 * long.length)) + 1;
    wordy.pages[1]!.items = Array.from({ length: count }, (_, index) => ({
      ...text,
      id: `long-${index}`,
      text: long
    }));
    expect(long.length * count).toBeLessThan(PROJECT_LIMITS.jsonBytes);
    expect(await failure(projectArchiveBlob(wordy))).toMatchObject({
      kind: "too-large",
      detail: "project.json"
    });
  });

  it("refuses an image above the limit of one image", async () => {
    const huge = content();
    // Only the size is looked at: no such buffer is made.
    const blob = new Blob([PNG]);
    Object.defineProperty(blob, "size", {
      value: PROJECT_LIMITS.assetBytes + 1
    });
    huge.assets = [{ ...huge.assets[0]!, blob }, ...huge.assets.slice(1)];
    expect((await failure(projectArchiveBlob(huge))).kind).toBe("too-large");
  });
});

/**
 * One empty stored entry "a" and a central directory that names it `count`
 * times: a few megabytes that JSZip would turn into as many objects.
 */
function directoryBomb(
  count: number,
  // Fields of the end record, by their offset, set to the ZIP64 marker.
  markers: readonly number[] = [],
  // Bytes put between the directory and the end record.
  zip64End: Uint8Array<ArrayBuffer> = new Uint8Array(0)
): Blob {
  const local = new Uint8Array(31);
  const localView = new DataView(local.buffer);
  localView.setUint32(0, 0x04034b50, true);
  localView.setUint16(4, 20, true);
  localView.setUint16(26, 1, true);
  local[30] = 0x61;

  const record = new Uint8Array(47);
  const recordView = new DataView(record.buffer);
  recordView.setUint32(0, 0x02014b50, true);
  recordView.setUint16(4, 20, true);
  recordView.setUint16(6, 20, true);
  recordView.setUint16(28, 1, true);
  record[46] = 0x61;

  const directory = new Uint8Array(record.length * count);
  for (let index = 0; index < count; index++) {
    directory.set(record, index * record.length);
  }
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  // The count is a lie JSZip does not look at: the records are what it reads.
  endView.setUint16(8, 2, true);
  endView.setUint16(10, 2, true);
  endView.setUint32(12, directory.length, true);
  endView.setUint32(16, local.length, true);
  for (const offset of markers) {
    if (offset >= 12) endView.setUint32(offset, 0xffffffff, true);
    else endView.setUint16(offset, 0xffff, true);
  }
  return new Blob([local, directory, zip64End, end]);
}

/**
 * The ZIP64 end record and its locator, which give the true size and place
 * of a directory of `count` records after the 31 bytes of the one entry.
 */
function zip64EndOf(count: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(56 + 20);
  const view = new DataView(bytes.buffer);
  const directoryBytes = 47 * count;
  view.setUint32(0, 0x06064b50, true);
  view.setBigUint64(4, 44n, true);
  view.setUint16(12, 45, true);
  view.setUint16(14, 45, true);
  view.setBigUint64(24, BigInt(count), true);
  view.setBigUint64(32, BigInt(count), true);
  view.setBigUint64(40, BigInt(directoryBytes), true);
  view.setBigUint64(48, 31n, true);
  view.setUint32(56, 0x07064b50, true);
  view.setBigUint64(64, BigInt(31 + directoryBytes), true);
  view.setUint32(72, 1, true);
  return bytes;
}

describe("readProjectArchive", () => {
  describe("the central directory", () => {
    it("refuses a directory larger than a document can have, before it is loaded", async () => {
      const load = vi.spyOn(JSZip, "loadAsync");
      // 940 kB of records: about 30 MB of objects once loaded.
      expect(await refusal(directoryBomb(20_000))).toBe("too-large");
      expect(load).not.toHaveBeenCalled();
      load.mockRestore();
    });

    it.each([
      ["the number of the disk", 4],
      ["the disk of the directory", 6],
      ["the entries of the disk", 8],
      ["the entries", 10],
      ["the size of the directory", 12],
      ["the place of the directory", 16]
    ])("refuses an archive that says it is ZIP64 by %s", async (_, offset) => {
      const load = vi.spyOn(JSZip, "loadAsync");
      expect(await refusal(directoryBomb(3, [offset]))).toBe("not-an-archive");
      expect(load).not.toHaveBeenCalled();
      load.mockRestore();
    });

    it("refuses a large directory behind a ZIP64 end record, whose small end record only gives a disk number away", async () => {
      // The end record claims 2 entries and 94 bytes: the true numbers are
      // in the ZIP64 record, where JSZip goes for the disk number alone.
      const count = 20_000;
      const bomb = directoryBomb(count, [4], zip64EndOf(count));
      const view = new DataView(await bomb.arrayBuffer());
      view.setUint32(bomb.size - 22 + 12, 94, true);
      const load = vi.spyOn(JSZip, "loadAsync");
      expect(await refusal(new Blob([view]))).toBe("not-an-archive");
      expect(load).not.toHaveBeenCalled();
      load.mockRestore();
    });

    it("lets a small directory through to the checks that follow", async () => {
      // No project.json in it.
      expect(await refusal(directoryBomb(3))).toBe("not-an-archive");
    });

    it("opens an archive that ends with a comment", async () => {
      const file = await archive(
        zip => {
          zip.file("project.json", JSON.stringify(projectJson()));
          zip.file("assets/a1.png", PNG);
        },
        { comment: "c".repeat(5000) }
      );
      expect((await readProjectArchive(file)).assets).toHaveLength(1);
    });

    it("opens a document with as many images as the format allows", async () => {
      const ids = Array.from(
        { length: PROJECT_LIMITS.assets },
        // The longest id there can be.
        (_, index) => `${index}`.padStart(64, "i")
      );
      const file = await archive(zip => {
        zip.file("project.json", JSON.stringify(projectJson(ids)));
        for (const id of ids) zip.file(`assets/${id}.png`, PNG);
      });
      expect((await readProjectArchive(file)).assets).toHaveLength(
        PROJECT_LIMITS.assets
      );
    });
  });

  it("reports the images read", async () => {
    const onProgress = vi.fn();
    await readProjectArchive(await projectArchiveBlob(content()), {
      onProgress
    });
    expect(onProgress.mock.calls.map(call => call[0] as number)).toEqual([
      1 / 3,
      2 / 3,
      1
    ]);
  });

  it("accepts deflated images and ignores entries the document does not name", async () => {
    const file = await archive(
      zip => {
        zip.file("project.json", JSON.stringify(projectJson()));
        zip.file("assets/a1.png", PNG);
        zip.file("assets/other.png", JPEG);
        zip.file("readme.txt", "hello");
        zip.file("../outside.txt", "hello");
      },
      { compression: "DEFLATE" }
    );
    const read = await readProjectArchive(file);
    expect(read.assets).toHaveLength(1);
    expect(await bytesOf(read.assets[0]!.blob)).toEqual(PNG);
  });

  describe("files that are not an archive", () => {
    it("refuses an empty file", async () => {
      expect(await refusal(new Blob([]))).toBe("not-an-archive");
    });

    it("refuses a file that is not a zip", async () => {
      expect(await refusal(new Blob(["just some text"]))).toBe(
        "not-an-archive"
      );
      expect(await refusal(new Blob([PNG]))).toBe("not-an-archive");
    });

    it("refuses a cut archive", async () => {
      const bytes = await bytesOf(await projectArchiveBlob(content()));
      expect(
        await refusal(new Blob([bytes.subarray(0, bytes.length - 40)]))
      ).toBe("not-an-archive");
    });

    it("refuses an encrypted archive", async () => {
      const bytes = await bytesOf(await projectArchiveBlob(content()));
      const view = new DataView(bytes.buffer);
      // Bit 0 of the flags, in every local and central header.
      for (let offset = 0; offset < bytes.length - 10; offset++) {
        const signature = view.getUint32(offset, true);
        if (signature === 0x04034b50) view.setUint16(offset + 6, 1, true);
        if (signature === 0x02014b50) view.setUint16(offset + 8, 1, true);
      }
      expect(await refusal(new Blob([bytes]))).toBe("not-an-archive");
    });

    it("refuses a zip without project.json", async () => {
      expect(
        await refusal(archive(zip => zip.file("assets/a1.png", PNG)))
      ).toBe("not-an-archive");
      // Not at the root.
      expect(
        await refusal(
          archive(zip =>
            zip.file("doc/project.json", JSON.stringify(projectJson([])))
          )
        )
      ).toBe("not-an-archive");
    });

    it("refuses project.json as a folder", async () => {
      expect(
        await refusal(
          archive(zip => {
            zip.folder("project.json");
          })
        )
      ).toBe("not-an-archive");
    });

    it("refuses a project.json reached through a climbing name", async () => {
      expect(
        await refusal(
          archive(zip =>
            zip.file("x/../project.json", JSON.stringify(projectJson([])))
          )
        )
      ).toBe("not-an-archive");
    });
  });

  describe("project.json", () => {
    it("refuses bytes that are not UTF-8", async () => {
      expect(
        await refusal(
          archive(zip =>
            zip.file("project.json", Uint8Array.from([0x7b, 0xff, 0x7d]))
          )
        )
      ).toBe("invalid");
    });

    it("refuses text that is not JSON", async () => {
      expect(
        await refusal(
          archive(zip => zip.file("project.json", "{ format: a4photos }"))
        )
      ).toBe("invalid");
    });

    it("refuses JSON that is not a project", async () => {
      for (const value of [null, [], 12, { format: "other", version: 1 }]) {
        expect(
          await refusal(
            archive(zip => zip.file("project.json", JSON.stringify(value)))
          )
        ).toBe("invalid");
      }
    });

    it("maps the kinds of the validation one to one", async () => {
      const newer = { ...projectJson([]), version: 2 };
      expect(
        await failure(
          readProjectArchive(
            await archive(zip =>
              zip.file("project.json", JSON.stringify(newer))
            )
          )
        )
      ).toMatchObject({ kind: "unsupported-version", detail: "version" });

      const pages = Array.from(
        { length: PROJECT_LIMITS.pages + 1 },
        (_, index) => ({
          id: `p${index}`,
          orientation: "portrait",
          items: []
        })
      );
      expect(
        await refusal(
          archive(zip =>
            zip.file(
              "project.json",
              JSON.stringify({ ...projectJson([]), pages })
            )
          )
        )
      ).toBe("too-large");

      const duplicate = projectJson(["a1", "a1"]);
      expect(
        await failure(
          readProjectArchive(
            await archive(zip => {
              zip.file("project.json", JSON.stringify(duplicate));
              zip.file("assets/a1.png", PNG);
            })
          )
        )
      ).toMatchObject({ kind: "invalid", detail: "assets[1].id" });
    });

    it("refuses numbers JSON cannot carry, written as other types", async () => {
      // NaN and Infinity are not JSON: a file can only hold them as null or
      // as text, and neither is a number.
      for (const width of [null, "NaN", "Infinity"]) {
        const json = projectJson();
        (json.assets as Record<string, unknown>[])[0]!.width = width;
        expect(
          await refusal(
            archive(zip => {
              zip.file("project.json", JSON.stringify(json));
              zip.file("assets/a1.png", PNG);
            })
          )
        ).toBe("invalid");
      }
      expect(
        await refusal(
          archive(zip =>
            zip.file(
              "project.json",
              JSON.stringify(projectJson([])).replace(
                '"currentPageIndex":0',
                '"currentPageIndex":NaN'
              )
            )
          )
        )
      ).toBe("invalid");
    });

    it("refuses a project.json that inflates above its limit", async () => {
      // 8 MiB of spaces and more: a few kilobytes once deflated.
      const padded =
        JSON.stringify(projectJson([])) + " ".repeat(PROJECT_LIMITS.jsonBytes);
      const file = await archive(zip => zip.file("project.json", padded), {
        compression: "DEFLATE"
      });
      expect(file.size).toBeLessThan(100_000);
      expect(await failure(readProjectArchive(file))).toMatchObject({
        kind: "too-large",
        detail: "project.json"
      });
    });

    it("refuses a project.json whose deflate data is damaged", async () => {
      const bytes = await bytesOf(
        await archive(
          zip => zip.file("project.json", JSON.stringify(projectJson([]))),
          { compression: "DEFLATE" }
        )
      );
      const [entry] = localEntries(bytes);
      // All ones is a block type deflate does not have.
      bytes.fill(
        0xff,
        entry!.dataOffset,
        entry!.dataOffset + entry!.compressedSize
      );
      expect(await refusal(new Blob([bytes]))).toBe("invalid");
    });

    it("takes a number too big for a double as not finite", async () => {
      const json = JSON.stringify(projectJson()).replace(
        '"width":1',
        '"width":1e999'
      );
      expect(json).toContain("1e999");
      expect(
        await failure(
          readProjectArchive(
            await archive(zip => {
              zip.file("project.json", json);
              zip.file("assets/a1.png", PNG);
            })
          )
        )
      ).toMatchObject({ kind: "invalid", detail: "assets[0].width" });
    });
  });

  describe("images", () => {
    it("refuses a document whose image is absent", async () => {
      expect(
        await failure(
          readProjectArchive(
            await archive(zip => {
              zip.file(
                "project.json",
                JSON.stringify(projectJson(["a1", "a2"]))
              );
              zip.file("assets/a1.png", PNG);
            })
          )
        )
      ).toMatchObject({ kind: "missing-image", detail: "assets/a2.png" });
    });

    it("refuses an image under another extension", async () => {
      expect(
        await refusal(
          archive(zip => {
            zip.file("project.json", JSON.stringify(projectJson()));
            zip.file("assets/a1.jpg", PNG);
          })
        )
      ).toBe("missing-image");
    });

    it("refuses an image that is a folder", async () => {
      expect(
        await refusal(
          archive(zip => {
            zip.file("project.json", JSON.stringify(projectJson()));
            zip.folder("assets/a1.png");
          })
        )
      ).toBe("missing-image");
    });

    it("refuses an empty image", async () => {
      expect(
        await refusal(
          archive(zip => {
            zip.file("project.json", JSON.stringify(projectJson()));
            zip.file("assets/a1.png", new Uint8Array());
          })
        )
      ).toBe("missing-image");
    });

    it("does not read an image through a climbing name", async () => {
      // JSZip loads both of these as "assets/a1.png".
      for (const name of ["assets/x/../a1.png", "x/../assets/a1.png"]) {
        expect(
          await refusal(
            archive(zip => {
              zip.file("project.json", JSON.stringify(projectJson()));
              zip.file(name, PNG);
            })
          )
        ).toBe("missing-image");
      }
    });

    it("refuses a document that names an entry outside assets/", async () => {
      for (const file of [
        "../a1.png",
        "assets/../../a1.png",
        "a1.png",
        "project.json"
      ]) {
        const json = projectJson();
        (json.assets as Record<string, unknown>[])[0]!.file = file;
        expect(
          await failure(
            readProjectArchive(
              await archive(zip => {
                zip.file("project.json", JSON.stringify(json));
                zip.file("assets/a1.png", PNG);
                zip.file("a1.png", PNG);
                zip.file("../a1.png", PNG);
              })
            )
          )
        ).toMatchObject({ kind: "invalid", detail: "assets[0].file" });
      }
    });

    it("refuses an image whose deflate data is damaged", async () => {
      const bytes = await bytesOf(
        await archive(
          zip => {
            zip.file("project.json", JSON.stringify(projectJson()));
            zip.file("assets/a1.png", new Uint8Array(5000).fill(1));
          },
          { compression: "DEFLATE" }
        )
      );
      const entry = localEntries(bytes).find(
        candidate => candidate.name === "assets/a1.png"
      );
      bytes.fill(
        0xff,
        entry!.dataOffset,
        entry!.dataOffset + entry!.compressedSize
      );
      expect(
        await failure(readProjectArchive(new Blob([bytes])))
      ).toMatchObject({ kind: "missing-image", detail: "assets/a1.png" });
    });

    it("refuses an image that inflates above the limit of one image", async () => {
      const file = await archive(
        zip => {
          zip.file("project.json", JSON.stringify(projectJson()));
          zip.file(
            "assets/a1.png",
            new Uint8Array(PROJECT_LIMITS.assetBytes + 1)
          );
        },
        { compression: "DEFLATE", compressionOptions: { level: 1 } }
      );
      expect(file.size).toBeLessThan(1_000_000);
      expect(await failure(readProjectArchive(file))).toMatchObject({
        kind: "too-large",
        detail: "assets/a1.png"
      });
    }, 30_000);
  });

  describe("size and abort", () => {
    it("refuses a file above the limit of a whole file, unread", async () => {
      const file = new Blob(["PK"]);
      const arrayBuffer = vi.spyOn(file, "arrayBuffer");
      Object.defineProperty(file, "size", {
        value: PROJECT_LIMITS.archiveBytes + 1
      });
      expect(await refusal(file)).toBe("too-large");
      expect(arrayBuffer).not.toHaveBeenCalled();
    });

    it("says too large when the file cannot be held in memory", async () => {
      // An archive as far as its end record tells; the rest is not read.
      const file = await archive(zip => zip.file("project.json", "{}"));
      vi.spyOn(file, "arrayBuffer").mockRejectedValue(
        new RangeError("Array buffer allocation failed")
      );
      expect(await refusal(file)).toBe("too-large");
    });

    it("rejects with an abort error when the signal is already aborted", async () => {
      const controller = new AbortController();
      controller.abort();
      await expect(
        readProjectArchive(await projectArchiveBlob(content()), {
          signal: controller.signal
        })
      ).rejects.toSatisfy(isAbortError);
    });

    it("rejects with an abort error when aborted between images", async () => {
      const controller = new AbortController();
      const onProgress = vi.fn(() => controller.abort());
      await expect(
        readProjectArchive(await projectArchiveBlob(content()), {
          signal: controller.signal,
          onProgress
        })
      ).rejects.toSatisfy(isAbortError);
      expect(onProgress).toHaveBeenCalledTimes(1);
    });
  });
});
