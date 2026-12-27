import { abortError } from "./abort";

/**
 * A PDF whose pages are each one JPEG image, edge to edge: what "Export as
 * PDF" and "Print" produce.
 *
 * Written by hand rather than with a PDF library: a library builds the whole
 * file in memory before giving it out, and a document of 200 pages at 300 dpi
 * is several hundred megabytes. Here the file comes out as a stream of
 * chunks, a page is only asked for once the previous one has been taken, and
 * the JPEG bytes are passed through as they are (the /DCTDecode filter of
 * PDF is JPEG itself: nothing is decoded or encoded again).
 */

export type PdfWriterErrorKind =
  /** Not a JPEG, or one cut short before its frame header. */
  | "invalid-jpeg"
  /** A JPEG a PDF reader would not show as it looks (CMYK, 12 bits, lossless, arithmetic). */
  | "unsupported-jpeg"
  /** The source ended without a page: there is no PDF without a page. */
  | "no-pages";

export class PdfWriterError extends Error {
  readonly kind: PdfWriterErrorKind;
  /** 1-based; absent when the error is not about one page. */
  readonly page?: number;

  constructor(kind: PdfWriterErrorKind, message?: string, page?: number) {
    super(message ?? kind);
    this.name = "PdfWriterError";
    this.kind = kind;
    if (page !== undefined) this.page = page;
  }
}

export interface JpegInfo {
  width: number;
  height: number;
  /** 1 grey, 3 colour */
  components: 1 | 3;
  bitsPerComponent: 8;
}

/** Start of image: the two bytes every JPEG begins with. */
const SOI = 0xd8;
const EOI = 0xd9;
const SOS = 0xda;
/** Frame headers a PDF reader decodes: baseline, extended sequential and progressive, Huffman-coded. */
const SUPPORTED_FRAMES: ReadonlySet<number> = new Set([0xc0, 0xc1, 0xc2]);
/** In the range of the frame headers, but tables: Huffman (DHT), reserved (JPG), arithmetic conditioning (DAC). */
const NOT_FRAMES: ReadonlySet<number> = new Set([0xc4, 0xc8, 0xcc]);

/**
 * Reads the frame header (SOF0, SOF1 or SOF2) of a JPEG. Throws
 * PdfWriterError("invalid-jpeg") when the bytes do not start with FF D8 or
 * hold no frame header; "unsupported-jpeg" for 4 components, 12/16 bits,
 * lossless or arithmetic frames.
 *
 * Four components (CMYK or YCCK) are refused rather than written as
 * /DeviceCMYK: Adobe software stores them inverted, and a reader that is not
 * told so with a /Decode array shows the negative. The app only ever makes
 * its pages from a canvas, which gives three components.
 *
 * Three components are /DeviceRGB whatever the file says about its colour
 * transform: readers apply YCbCr to RGB by default and follow an Adobe
 * (APP14) marker that says otherwise, as the PDF reference asks of
 * /DCTDecode.
 */
export function readJpegInfo(bytes: Uint8Array): JpegInfo {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== SOI) {
    throw new PdfWriterError("invalid-jpeg", "not a JPEG");
  }
  let at = 2;
  for (;;) {
    // A marker is FF then a code; any number of FF may pad it.
    if (bytes[at] !== 0xff) {
      throw new PdfWriterError("invalid-jpeg", "no frame header");
    }
    while (bytes[at] === 0xff) at += 1;
    const marker = bytes[at];
    at += 1;
    if (marker === undefined || marker === EOI || marker === SOS) {
      // The image data starts, or the file ends, with no frame before it.
      throw new PdfWriterError("invalid-jpeg", "no frame header");
    }
    // Markers that stand alone: restarts, TEM, a second SOI.
    if ((marker >= 0xd0 && marker <= 0xd8) || marker === 0x01) continue;

    const high = bytes[at];
    const low = bytes[at + 1];
    if (high === undefined || low === undefined) {
      throw new PdfWriterError("invalid-jpeg", "cut short");
    }
    const length = high * 256 + low;
    if (length < 2 || at + length > bytes.length) {
      throw new PdfWriterError("invalid-jpeg", "cut short");
    }

    if (marker >= 0xc0 && marker <= 0xcf && !NOT_FRAMES.has(marker)) {
      return frameInfo(bytes, at, length, marker);
    }
    at += length;
  }
}

/** The frame header whose length field is at `at`: precision, height, width, number of components. */
function frameInfo(
  bytes: Uint8Array,
  at: number,
  length: number,
  marker: number
): JpegInfo {
  if (!SUPPORTED_FRAMES.has(marker)) {
    throw new PdfWriterError(
      "unsupported-jpeg",
      `frame type ${marker.toString(16)}`
    );
  }
  if (length < 8) throw new PdfWriterError("invalid-jpeg", "cut short");
  const precision = bytes[at + 2] ?? 0;
  const height = (bytes[at + 3] ?? 0) * 256 + (bytes[at + 4] ?? 0);
  const width = (bytes[at + 5] ?? 0) * 256 + (bytes[at + 6] ?? 0);
  const components = bytes[at + 7] ?? 0;
  if (precision !== 8) {
    throw new PdfWriterError("unsupported-jpeg", `${precision} bits`);
  }
  if (components !== 1 && components !== 3) {
    throw new PdfWriterError("unsupported-jpeg", `${components} components`);
  }
  // A height of 0 means "given later, by a DNL marker": nothing writes that.
  if (width === 0 || height === 0) {
    throw new PdfWriterError("unsupported-jpeg", "no size in the frame");
  }
  return { width, height, components, bitsPerComponent: 8 };
}

export interface PdfPage {
  /** Not copied: the caller must not change it until the next page is asked for. */
  jpeg: Uint8Array;
  widthMm: number;
  heightMm: number;
}

export interface PdfOptions {
  signal?: AbortSignal;
  /** Info /Title, written as a UTF-16BE hex string. */
  title?: string;
  /** Default "A4 Photos". */
  producer?: string;
  /** Default now; injected in tests for byte-stable output. */
  creationDate?: Date;
  /**
   * Landscape pages are written as portrait sheets with their image turned a
   * quarter turn, the top of the page along the left edge of the sheet (for
   * a print path that will not turn the sheet). Default false: MediaBox
   * follows the page.
   */
  portraitSheets?: boolean;
}

const POINTS_PER_MM = 72 / 25.4;

/** Millimetres to PDF points, to two decimals (210 -> 595.28, 297 -> 841.89). */
export function mmToPdfPoints(mm: number): number {
  return Math.round(mm * POINTS_PER_MM * 100) / 100;
}

/**
 * The fixed objects. They are written after the last page, as the number of
 * pages is not known before, but keep the first numbers: a page names its
 * parent ahead of it, which PDF allows (objects are found through the
 * cross-reference table, in any order).
 */
const CATALOG = 1;
const PAGES = 2;
const INFO = 3;
const FIRST_PAGE_OBJECT = 4;
/** Page, contents, image. */
const OBJECTS_PER_PAGE = 3;

/**
 * The version, then a comment of bytes above 127: the convention by which
 * transfer programs tell that the file is binary, not text.
 */
const HEADER = Uint8Array.from([
  ...ascii("%PDF-1.4\n"),
  0x25,
  0xe2,
  0xe3,
  0xcf,
  0xd3,
  0x0a
]);

/** The bytes of a string that is ASCII only: one byte per character. */
function ascii(text: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(text.length);
  for (let index = 0; index < text.length; index += 1) {
    bytes[index] = text.charCodeAt(index) & 0x7f;
  }
  return bytes;
}

/** A text string of PDF, as hexadecimal UTF-16BE with its byte order mark: no escaping to get wrong. */
function hexString(text: string): string {
  let hex = "FEFF";
  for (let index = 0; index < text.length; index += 1) {
    hex += text.charCodeAt(index).toString(16).padStart(4, "0").toUpperCase();
  }
  return `<${hex}>`;
}

/** A date of PDF, in UTC: D:YYYYMMDDHHmmSSZ. */
function pdfDate(date: Date): string {
  const two = (value: number): string => String(value).padStart(2, "0");
  return (
    `D:${String(date.getUTCFullYear()).padStart(4, "0")}` +
    two(date.getUTCMonth() + 1) +
    two(date.getUTCDate()) +
    two(date.getUTCHours()) +
    two(date.getUTCMinutes()) +
    two(date.getUTCSeconds()) +
    "Z"
  );
}

/**
 * The page object, its content stream and the head of its image, as text;
 * the JPEG follows. `starts` is where each of the three objects begins,
 * counted from the start of this text.
 */
function pageHead(
  page: PdfPage,
  info: JpegInfo,
  first: number,
  portraitSheets: boolean
): { text: string; starts: [number, number, number] } {
  const width = mmToPdfPoints(page.widthMm);
  const height = mmToPdfPoints(page.heightMm);
  const turned = portraitSheets && width > height;
  // An image is drawn in the unit square: the matrix stretches it over the
  // sheet. Turned, its x axis runs up the sheet and its y axis to the left.
  const [sheetWidth, sheetHeight, matrix] = turned
    ? [height, width, `0 ${width} ${-height} 0 ${height} 0`]
    : [width, height, `${width} 0 0 ${height} 0 0`];
  const contents = `q ${matrix} cm /Im0 Do Q`;

  const pageObject =
    `${first} 0 obj\n` +
    `<< /Type /Page /Parent ${PAGES} 0 R /MediaBox [0 0 ${sheetWidth} ${sheetHeight}] ` +
    `/Resources << /XObject << /Im0 ${first + 2} 0 R >> >> /Contents ${first + 1} 0 R >>\n` +
    "endobj\n";
  const contentsObject =
    `${first + 1} 0 obj\n` +
    `<< /Length ${contents.length} >>\n` +
    `stream\n${contents}\nendstream\n` +
    "endobj\n";
  const imageHead =
    `${first + 2} 0 obj\n` +
    `<< /Type /XObject /Subtype /Image /Width ${info.width} /Height ${info.height} ` +
    `/ColorSpace ${info.components === 1 ? "/DeviceGray" : "/DeviceRGB"} ` +
    `/BitsPerComponent ${info.bitsPerComponent} /Filter /DCTDecode /Length ${page.jpeg.length} >>\n` +
    "stream\n";
  return {
    text: pageObject + contentsObject + imageHead,
    starts: [0, pageObject.length, pageObject.length + contentsObject.length]
  };
}

const IMAGE_TAIL = "\nendstream\nendobj\n";

/**
 * A PDF with one page per input, each a full-bleed JPEG. Pulls a page only
 * when the bytes of the previous one have been taken: at most one page's
 * JPEG is alive. Rejects with abortError() on abort,
 * PdfWriterError("no-pages") when the source ends without a page, and
 * whatever the source throws.
 *
 * Nothing is yielded before the first page is there, so a source that fails
 * at once leaves nothing written. A page that is refused (PdfWriterError
 * with its number) is refused before any of its bytes: what was yielded
 * until then is whole pages, but not a PDF, and must be thrown away.
 */
export async function* writePdf(
  pages: AsyncIterable<PdfPage> | Iterable<PdfPage>,
  options: PdfOptions = {}
): AsyncGenerator<Uint8Array> {
  const { signal } = options;
  const stopIfAborted = (): void => {
    if (signal?.aborted) throw abortError();
  };

  /** Byte offset of each object, by its number; 0 is the head of the free list. */
  const offsets: number[] = [0];
  /** Bytes yielded so far. A number: exact well beyond any file (2^53). */
  let written = 0;
  let count = 0;

  const iterator: AsyncIterator<PdfPage> | Iterator<PdfPage> =
    Symbol.asyncIterator in pages
      ? pages[Symbol.asyncIterator]()
      : pages[Symbol.iterator]();
  /** False once the source has ended by itself: there is nothing left to close. */
  let open = true;
  // Not `for await`: its loop variable keeps the last page reachable while
  // the source prepares the next one, which is the very moment the memory
  // is needed (measured: two JPEGs alive instead of one).
  let page: PdfPage | undefined;
  /** The image of the page in hand, which this function then forgets. */
  const release = (): Uint8Array => {
    const jpeg = page?.jpeg ?? new Uint8Array();
    page = undefined;
    return jpeg;
  };
  /** In a function of its own, so that nothing of the step outlives it here. */
  const next = async (): Promise<PdfPage | undefined> => {
    const step = await iterator.next();
    return step.done === true ? undefined : step.value;
  };
  try {
    for (;;) {
      stopIfAborted();
      open = false;
      page = await next();
      if (page === undefined) break;
      open = true;
      stopIfAborted();
      const number = count + 1;
      let info: JpegInfo;
      try {
        info = readJpegInfo(page.jpeg);
      } catch (error) {
        if (error instanceof PdfWriterError) {
          throw new PdfWriterError(error.kind, error.message, number);
        }
        throw error;
      }
      if (!(page.widthMm > 0 && page.heightMm > 0)) {
        throw new RangeError(`page ${number} has no size`);
      }

      if (count === 0) {
        yield HEADER;
        written += HEADER.length;
      }
      const first = FIRST_PAGE_OBJECT + count * OBJECTS_PER_PAGE;
      const head = pageHead(page, info, first, options.portraitSheets === true);
      for (const [index, start] of head.starts.entries()) {
        offsets[first + index] = written + start;
      }
      count = number;

      yield ascii(head.text);
      written += head.text.length;
      stopIfAborted();
      written += page.jpeg.length;
      // As given: the consumer cuts it to the size of its own writes. Not
      // held here any longer: it is the consumer's until it asks for more.
      yield release();
      stopIfAborted();
      yield ascii(IMAGE_TAIL);
      written += IMAGE_TAIL.length;
    }
  } finally {
    page = undefined;
    // Stopped half-way (abort, error, or a consumer that left): the source
    // gets to free what it holds, as `for await` would have it do.
    if (open) {
      try {
        await iterator.return?.();
      } catch {
        // What stopped the writing is the error to report, not this one.
      }
    }
  }
  stopIfAborted();
  if (count === 0) throw new PdfWriterError("no-pages");

  const kids = Array.from(
    { length: count },
    (_, index) => `${FIRST_PAGE_OBJECT + index * OBJECTS_PER_PAGE} 0 R`
  );
  const infoEntries = [
    ...(options.title === undefined
      ? []
      : [`/Title ${hexString(options.title)}`]),
    `/Producer ${hexString(options.producer ?? "A4 Photos")}`,
    `/CreationDate (${pdfDate(options.creationDate ?? new Date())})`
  ];
  const fixed: [number, string][] = [
    [CATALOG, `<< /Type /Catalog /Pages ${PAGES} 0 R >>`],
    // One flat list: readers cope with thousands of kids, and a balanced
    // tree would need the count before the first page is written.
    [PAGES, `<< /Type /Pages /Count ${count} /Kids [${kids.join(" ")}] >>`],
    [INFO, `<< ${infoEntries.join(" ")} >>`]
  ];
  let tail = "";
  for (const [number, dictionary] of fixed) {
    offsets[number] = written + tail.length;
    tail += `${number} 0 obj\n${dictionary}\nendobj\n`;
  }

  const size = FIRST_PAGE_OBJECT + count * OBJECTS_PER_PAGE;
  const startxref = written + tail.length;
  // Entries of exactly 20 bytes: readers find one by multiplying.
  const entries = ["0000000000 65535 f \n"];
  for (let number = 1; number < size; number += 1) {
    entries.push(`${String(offsets[number]).padStart(10, "0")} 00000 n \n`);
  }
  tail +=
    `xref\n0 ${size}\n${entries.join("")}` +
    `trailer\n<< /Size ${size} /Root ${CATALOG} 0 R /Info ${INFO} 0 R >>\n` +
    `startxref\n${startxref}\n%%EOF\n`;
  yield ascii(tail);
}
