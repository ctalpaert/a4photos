import { describe, expect, it } from "vitest";

import { isAbortError } from "./abort";
import {
  JPEG_ADOBE_RGB,
  JPEG_ARITHMETIC,
  JPEG_COLOUR,
  JPEG_GREY,
  JPEG_HEIGHT,
  JPEG_PROGRESSIVE,
  JPEG_WIDTH
} from "./pdf-writer.fixtures";
import {
  mmToPdfPoints,
  PdfWriterError,
  readJpegInfo,
  writePdf,
  type PdfOptions,
  type PdfPage,
  type PdfWriterErrorKind
} from "./pdf-writer";

const DATE = new Date(Date.UTC(2026, 11, 27, 9, 5, 7));

const portrait = (jpeg: Uint8Array = JPEG_COLOUR): PdfPage => ({
  jpeg,
  widthMm: 210,
  heightMm: 297
});
const landscape = (jpeg: Uint8Array = JPEG_COLOUR): PdfPage => ({
  jpeg,
  widthMm: 297,
  heightMm: 210
});

function concat(chunks: readonly Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const bytes = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  return bytes;
}

async function collect(
  pages: AsyncIterable<PdfPage> | Iterable<PdfPage>,
  options: PdfOptions = {}
): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of writePdf(pages, {
    creationDate: DATE,
    ...options
  })) {
    chunks.push(chunk);
  }
  return concat(chunks);
}

/** One byte per character: offsets in the text are offsets in the file. */
function latin1(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("latin1");
}

interface ParsedPdf {
  text: string;
  size: number;
  /** Offset of each object, by its number, as the cross-reference table gives it. */
  offsets: number[];
  /** What is between "n 0 obj" and its "endobj", found through the table. */
  object(number: number): string;
  trailer: string;
}

/** Reads the file the way a reader does: from its end, through the table. */
function parse(bytes: Uint8Array): ParsedPdf {
  const text = latin1(bytes);
  const tail = /startxref\n(\d+)\n%%EOF\n$/.exec(text);
  if (!tail) throw new Error("no startxref");
  const xrefAt = Number(tail[1]);
  const head = /^xref\n0 (\d+)\n/.exec(text.slice(xrefAt, xrefAt + 40));
  if (!head) throw new Error("no xref where startxref points");
  const size = Number(head[1]);
  const entriesAt = xrefAt + head[0].length;
  const offsets: number[] = [];
  for (let number = 0; number < size; number += 1) {
    const entry = text.slice(
      entriesAt + number * 20,
      entriesAt + number * 20 + 20
    );
    const match = /^(\d{10}) (\d{5}) ([nf]) \n$/.exec(entry);
    if (!match) throw new Error(`xref entry ${number}: ${entry}`);
    if (number === 0) {
      expect(entry).toBe("0000000000 65535 f \n");
    } else {
      expect([match[2], match[3]]).toEqual(["00000", "n"]);
    }
    offsets.push(Number(match[1]));
  }
  const trailerAt = entriesAt + size * 20;
  const trailer = text.slice(trailerAt, text.lastIndexOf("startxref"));
  expect(trailer.startsWith("trailer\n")).toBe(true);
  return {
    text,
    size,
    offsets,
    trailer,
    object(number) {
      const at = offsets[number];
      if (at === undefined) throw new Error(`no object ${number}`);
      const start = `${number} 0 obj\n`;
      expect(text.slice(at, at + start.length)).toBe(start);
      // The JPEG of an image may hold "endobj" by chance: its /Length says
      // where the stream ends.
      const length = /^<<[^\n]*\/Length (\d+) >>\nstream\n/.exec(
        text.slice(at + start.length)
      );
      const from = length
        ? at + start.length + length[0].length + Number(length[1])
        : at;
      return text.slice(at + start.length, text.indexOf("endobj", from));
    }
  };
}

function mediaBox(pdf: ParsedPdf, pageIndex: number): string {
  const match = /\/MediaBox \[([^\]]*)\]/.exec(pdf.object(4 + pageIndex * 3));
  return match?.[1] ?? "";
}

/** The stream of an object, cut by its /Length. */
function stream(
  pdf: ParsedPdf,
  bytes: Uint8Array,
  number: number
): { length: number; data: Uint8Array; after: string } {
  const at = pdf.offsets[number] ?? 0;
  const rest = pdf.text.slice(at);
  const head = /^\d+ 0 obj\n<<[^\n]*\/Length (\d+) >>\nstream\n/.exec(rest);
  if (!head) throw new Error(`object ${number} is not a stream`);
  const length = Number(head[1]);
  const start = at + head[0].length;
  return {
    length,
    data: bytes.subarray(start, start + length),
    after: pdf.text.slice(start + length, start + length + 18)
  };
}

async function failure(run: () => Promise<unknown>): Promise<unknown> {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error("did not fail");
}

function expectWriterError(
  error: unknown,
  kind: PdfWriterErrorKind,
  page?: number
): void {
  expect(error).toBeInstanceOf(PdfWriterError);
  expect((error as PdfWriterError).kind).toBe(kind);
  expect((error as PdfWriterError).page).toBe(page);
}

/** A copy with one byte of its frame header changed. */
function withFrameByte(
  jpeg: Uint8Array,
  offsetInFrame: number,
  value: number
): Uint8Array {
  const copy = Uint8Array.from(jpeg);
  const at = copy.findIndex(
    (byte, index) => byte === 0xff && copy[index + 1] === 0xc0
  );
  // FF C0, two bytes of length, then precision, height, width, components.
  copy[at + 4 + offsetInFrame] = value;
  return copy;
}

describe("mmToPdfPoints", () => {
  it("gives the sizes of A4 to two decimals", () => {
    expect(mmToPdfPoints(210)).toBe(595.28);
    expect(mmToPdfPoints(297)).toBe(841.89);
    expect(mmToPdfPoints(25.4)).toBe(72);
  });
});

describe("readJpegInfo", () => {
  it("reads a baseline colour image", () => {
    expect(readJpegInfo(JPEG_COLOUR)).toEqual({
      width: JPEG_WIDTH,
      height: JPEG_HEIGHT,
      components: 3,
      bitsPerComponent: 8
    });
  });

  it("reads a grey image", () => {
    expect(readJpegInfo(JPEG_GREY)).toEqual({
      width: JPEG_WIDTH,
      height: JPEG_HEIGHT,
      components: 1,
      bitsPerComponent: 8
    });
  });

  it("reads a progressive image", () => {
    expect(readJpegInfo(JPEG_PROGRESSIVE)).toEqual({
      width: JPEG_WIDTH,
      height: JPEG_HEIGHT,
      components: 3,
      bitsPerComponent: 8
    });
  });

  it("reads an image whose first segment is an Adobe marker", () => {
    expect(readJpegInfo(JPEG_ADOBE_RGB).components).toBe(3);
  });

  it("skips the segments before the frame, whatever they hold", () => {
    // An EXIF-like segment holding the bytes of a frame header.
    const segment = [
      0xff, 0xe1, 0x00, 0x08, 0xff, 0xc0, 0x00, 0x11, 0x10, 0x00
    ];
    const jpeg = Uint8Array.from([
      0xff,
      0xd8,
      ...segment,
      // Padding FF before a marker is allowed.
      0xff,
      ...JPEG_COLOUR.subarray(2)
    ]);
    expect(readJpegInfo(jpeg).width).toBe(JPEG_WIDTH);
  });

  it.each([
    ["nothing", new Uint8Array()],
    [
      "a PNG",
      Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    ],
    ["a PDF", Uint8Array.from(Buffer.from("%PDF-1.4\n"))],
    ["only the start marker", Uint8Array.from([0xff, 0xd8, 0xff, 0xd9])],
    ["bytes that are no marker", Uint8Array.from([0xff, 0xd8, 0x00, 0x01])],
    [
      "image data with no frame",
      Uint8Array.from([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02, 0x00])
    ]
  ])("refuses %s", (_, bytes) => {
    expectWriterError(
      failureSync(() => readJpegInfo(bytes)),
      "invalid-jpeg"
    );
  });

  it("refuses a file cut short, wherever it is cut before the end of the frame header", () => {
    const frameAt = JPEG_COLOUR.findIndex(
      (byte, index) => byte === 0xff && JPEG_COLOUR[index + 1] === 0xc0
    );
    const frameEnd = frameAt + 2 + 17;
    for (let length = 0; length < frameEnd; length += 1) {
      expectWriterError(
        failureSync(() => readJpegInfo(JPEG_COLOUR.subarray(0, length))),
        "invalid-jpeg"
      );
    }
    expect(readJpegInfo(JPEG_COLOUR.subarray(0, frameEnd)).width).toBe(
      JPEG_WIDTH
    );
  });

  it("refuses four components: CMYK would come out inverted", () => {
    expectWriterError(
      failureSync(() => readJpegInfo(withFrameByte(JPEG_COLOUR, 5, 4))),
      "unsupported-jpeg"
    );
  });

  it("refuses 12 bits per component", () => {
    expectWriterError(
      failureSync(() => readJpegInfo(withFrameByte(JPEG_COLOUR, 0, 12))),
      "unsupported-jpeg"
    );
  });

  it("refuses arithmetic coding", () => {
    expectWriterError(
      failureSync(() => readJpegInfo(JPEG_ARITHMETIC)),
      "unsupported-jpeg"
    );
  });

  it("refuses a lossless frame", () => {
    const lossless = Uint8Array.from(JPEG_COLOUR);
    const at = lossless.findIndex(
      (byte, index) => byte === 0xff && lossless[index + 1] === 0xc0
    );
    lossless[at + 1] = 0xc3;
    expectWriterError(
      failureSync(() => readJpegInfo(lossless)),
      "unsupported-jpeg"
    );
  });
});

function failureSync(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error("did not fail");
}

describe("writePdf", () => {
  it("starts with the version and a line of four bytes above 127", async () => {
    const bytes = await collect([portrait()]);
    expect([...bytes.subarray(0, 15)]).toEqual([
      ...Buffer.from("%PDF-1.4\n"),
      0x25,
      0xe2,
      0xe3,
      0xcf,
      0xd3,
      0x0a
    ]);
    expect(latin1(bytes).endsWith("%%EOF\n")).toBe(true);
  });

  it("gives every object the offset its cross-reference entry holds", async () => {
    const bytes = await collect([portrait(), landscape(), portrait()]);
    const pdf = parse(bytes);
    expect(pdf.size).toBe(4 + 3 * 3);
    expect(pdf.offsets[0]).toBe(0);
    for (let number = 1; number < pdf.size; number += 1) {
      const at = pdf.offsets[number] ?? -1;
      const start = `${number} 0 obj\n`;
      expect(pdf.text.slice(at, at + start.length)).toBe(start);
    }
    // And no object but those of the table.
    expect(pdf.text.match(/\d+ 0 obj\n/g)).toHaveLength(pdf.size - 1);
    expect(pdf.trailer).toBe(
      `trailer\n<< /Size ${pdf.size} /Root 1 0 R /Info 3 0 R >>\n`
    );
  });

  it("lists the pages in order in the page tree", async () => {
    const pdf = parse(await collect([portrait(), landscape(), portrait()]));
    expect(pdf.object(1)).toBe("<< /Type /Catalog /Pages 2 0 R >>\n");
    expect(pdf.object(2)).toBe(
      "<< /Type /Pages /Count 3 /Kids [4 0 R 7 0 R 10 0 R] >>\n"
    );
    for (const [index, number] of [4, 7, 10].entries()) {
      expect(pdf.object(number)).toBe(
        `<< /Type /Page /Parent 2 0 R /MediaBox [${mediaBox(pdf, index)}] ` +
          `/Resources << /XObject << /Im0 ${number + 2} 0 R >> >> /Contents ${number + 1} 0 R >>\n`
      );
    }
  });

  it("sizes each page in points, portrait and landscape mixed", async () => {
    const bytes = await collect([portrait(), landscape(), portrait()]);
    const pdf = parse(bytes);
    expect(mediaBox(pdf, 0)).toBe("0 0 595.28 841.89");
    expect(mediaBox(pdf, 1)).toBe("0 0 841.89 595.28");
    expect(mediaBox(pdf, 2)).toBe("0 0 595.28 841.89");

    const contents = (number: number): string => {
      const { data, length, after } = stream(pdf, bytes, number);
      expect(data).toHaveLength(length);
      expect(after.startsWith("\nendstream\nendobj\n")).toBe(true);
      return latin1(data);
    };
    expect(contents(5)).toBe("q 595.28 0 0 841.89 0 0 cm /Im0 Do Q");
    expect(contents(8)).toBe("q 841.89 0 0 595.28 0 0 cm /Im0 Do Q");
  });

  it("passes the JPEG through byte for byte, with its exact length", async () => {
    const bytes = await collect([portrait(JPEG_COLOUR), portrait(JPEG_GREY)]);
    const pdf = parse(bytes);
    for (const [number, jpeg] of [
      [6, JPEG_COLOUR],
      [9, JPEG_GREY]
    ] as const) {
      const image = stream(pdf, bytes, number);
      expect(image.length).toBe(jpeg.length);
      expect(Buffer.from(image.data).equals(Buffer.from(jpeg))).toBe(true);
      expect(image.after).toBe("\nendstream\nendobj\n");
    }
  });

  it("yields the very array it was given: the image is not copied", async () => {
    const chunks: Uint8Array[] = [];
    for await (const chunk of writePdf([portrait()])) chunks.push(chunk);
    expect(chunks.some(chunk => chunk === JPEG_COLOUR)).toBe(true);
  });

  it.each([
    ["colour baseline", JPEG_COLOUR, "/DeviceRGB"],
    ["grey", JPEG_GREY, "/DeviceGray"],
    ["progressive", JPEG_PROGRESSIVE, "/DeviceRGB"],
    ["RGB with an Adobe marker", JPEG_ADOBE_RGB, "/DeviceRGB"]
  ])("describes a %s image from its frame header", async (_, jpeg, space) => {
    const pdf = parse(await collect([portrait(jpeg)]));
    expect(pdf.object(6).split("\n")[0]).toBe(
      `<< /Type /XObject /Subtype /Image /Width ${JPEG_WIDTH} /Height ${JPEG_HEIGHT} ` +
        `/ColorSpace ${space} /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>`
    );
  });

  it("writes the title, the producer and the date in the information dictionary", async () => {
    const pdf = parse(
      await collect([portrait()], { title: "Été à Ostende €" })
    );
    const hex = (text: string): string =>
      `<FEFF${Buffer.from(text, "utf16le").swap16().toString("hex").toUpperCase()}>`;
    expect(pdf.object(3)).toBe(
      `<< /Title ${hex("Été à Ostende €")} /Producer ${hex("A4 Photos")} ` +
        "/CreationDate (D:20261227090507Z) >>\n"
    );
    // Nothing but ASCII outside the binary comment and the image.
    expect(pdf.object(3)).toMatch(/^[\n\x20-\x7e]*$/);
  });

  it("leaves the title out when there is none, and takes another producer", async () => {
    const pdf = parse(await collect([portrait()], { producer: "Test" }));
    expect(pdf.object(3)).toBe(
      "<< /Producer <FEFF0054006500730074> /CreationDate (D:20261227090507Z) >>\n"
    );
  });

  it("writes the same bytes for the same input", async () => {
    const pages = [portrait(), landscape(JPEG_GREY)];
    const first = await collect(pages, { title: "Same" });
    const second = await collect(pages, { title: "Same" });
    expect(Buffer.from(first).equals(Buffer.from(second))).toBe(true);
  });

  it("takes an asynchronous source as well as a list", async () => {
    async function* source(): AsyncGenerator<PdfPage> {
      yield portrait();
      await Promise.resolve();
      yield landscape();
    }
    const fromSource = await collect(source());
    const fromList = await collect([portrait(), landscape()]);
    expect(Buffer.from(fromSource).equals(Buffer.from(fromList))).toBe(true);
  });

  it("asks for a page only once every byte of the previous one has been taken", async () => {
    const events: string[] = [];
    const jpegs = [
      Uint8Array.from(JPEG_COLOUR),
      Uint8Array.from(JPEG_GREY),
      Uint8Array.from(JPEG_PROGRESSIVE)
    ];
    function* source(): Generator<PdfPage> {
      for (const [index, jpeg] of jpegs.entries()) {
        events.push(`pull ${index + 1}`);
        yield portrait(jpeg);
      }
      events.push("end");
    }
    for await (const chunk of writePdf(source(), { creationDate: DATE })) {
      const index = jpegs.indexOf(chunk as Uint8Array<ArrayBuffer>);
      if (index !== -1) events.push(`jpeg ${index + 1}`);
      else if (latin1(chunk) === "\nendstream\nendobj\n") events.push("tail");
      else if (latin1(chunk).includes("%%EOF")) events.push("trailer");
      // The consumer is slow: nothing may be pulled meanwhile.
      await new Promise(resolve => setTimeout(resolve, 1));
    }
    expect(events).toEqual([
      "pull 1",
      "jpeg 1",
      "tail",
      "pull 2",
      "jpeg 2",
      "tail",
      "pull 3",
      "jpeg 3",
      "tail",
      "end",
      "trailer"
    ]);
  });

  it("yields nothing and pulls nothing when the signal is already aborted", async () => {
    const stop = new AbortController();
    stop.abort();
    let pulled = 0;
    function* source(): Generator<PdfPage> {
      pulled += 1;
      yield portrait();
    }
    const error = await failure(() =>
      collect(source(), { signal: stop.signal })
    );
    expect(isAbortError(error)).toBe(true);
    expect(pulled).toBe(0);
  });

  it("stops between two pages when the signal aborts, and lets the source clean up", async () => {
    const stop = new AbortController();
    const events: string[] = [];
    function* source(): Generator<PdfPage> {
      try {
        for (let page = 1; page <= 3; page += 1) {
          events.push(`pull ${page}`);
          yield portrait();
        }
      } finally {
        events.push("closed");
      }
    }
    const error = await failure(async () => {
      for await (const chunk of writePdf(source(), { signal: stop.signal })) {
        // Aborted while the image of page 1 is being written.
        if (chunk === JPEG_COLOUR) stop.abort();
      }
    });
    expect(isAbortError(error)).toBe(true);
    expect(events).toEqual(["pull 1", "closed"]);
  });

  it("stops when the signal aborts while the source prepares a page", async () => {
    const stop = new AbortController();
    async function* source(): AsyncGenerator<PdfPage> {
      yield portrait();
      stop.abort();
      yield portrait();
    }
    const chunks: Uint8Array[] = [];
    const error = await failure(async () => {
      for await (const chunk of writePdf(source(), { signal: stop.signal })) {
        chunks.push(chunk);
      }
    });
    expect(isAbortError(error)).toBe(true);
    // Nothing of the second page, and no trailer.
    expect(latin1(concat(chunks))).not.toContain("7 0 obj");
    expect(latin1(concat(chunks))).not.toContain("%%EOF");
  });

  it("refuses a document without a page, having written nothing", async () => {
    const chunks: Uint8Array[] = [];
    const error = await failure(async () => {
      for await (const chunk of writePdf([])) chunks.push(chunk);
    });
    expectWriterError(error, "no-pages");
    expect(chunks).toEqual([]);
  });

  it("names the page whose image is not a JPEG, before any byte of it", async () => {
    const chunks: Uint8Array[] = [];
    const error = await failure(async () => {
      for await (const chunk of writePdf([
        portrait(),
        portrait(Uint8Array.from([1, 2, 3, 4]))
      ])) {
        chunks.push(chunk);
      }
    });
    expectWriterError(error, "invalid-jpeg", 2);
    expect(latin1(concat(chunks))).not.toContain("7 0 obj");
  });

  it("names the page whose image is CMYK", async () => {
    const error = await failure(() =>
      collect([portrait(withFrameByte(JPEG_COLOUR, 5, 4))])
    );
    expectWriterError(error, "unsupported-jpeg", 1);
  });

  it("refuses a page without a size", async () => {
    const error = await failure(() =>
      collect([{ jpeg: JPEG_COLOUR, widthMm: 0, heightMm: 297 }])
    );
    expect(error).toBeInstanceOf(RangeError);
  });

  it("passes on what the source throws", async () => {
    const broken = new Error("render failed");
    function* source(): Generator<PdfPage> {
      yield portrait();
      throw broken;
    }
    expect(await failure(() => collect(source()))).toBe(broken);
  });

  it("writes 200 pages: 604 entries, every one pointing at its object", async () => {
    function* source(): Generator<PdfPage> {
      for (let page = 0; page < 200; page += 1) {
        yield page % 3 === 1 ? landscape(JPEG_GREY) : portrait();
      }
    }
    const bytes = await collect(source());
    const pdf = parse(bytes);
    expect(pdf.size).toBe(604);
    for (let number = 1; number < pdf.size; number += 1) {
      const at = pdf.offsets[number] ?? -1;
      const start = `${number} 0 obj\n`;
      expect(pdf.text.slice(at, at + start.length)).toBe(start);
    }
    expect(pdf.object(2)).toContain("/Count 200 /Kids [4 0 R 7 0 R");
    expect(pdf.object(2).match(/ 0 R/g)).toHaveLength(200);
    expect(mediaBox(pdf, 199)).toBe("0 0 841.89 595.28");
    const last = stream(pdf, bytes, 603);
    expect(Buffer.from(last.data).equals(Buffer.from(JPEG_GREY))).toBe(true);
  });

  describe("portraitSheets", () => {
    it("turns a landscape page onto a portrait sheet and leaves the others", async () => {
      const bytes = await collect([portrait(), landscape()], {
        portraitSheets: true
      });
      const pdf = parse(bytes);
      expect(mediaBox(pdf, 0)).toBe("0 0 595.28 841.89");
      expect(mediaBox(pdf, 1)).toBe("0 0 595.28 841.89");
      expect(latin1(stream(pdf, bytes, 5).data)).toBe(
        "q 595.28 0 0 841.89 0 0 cm /Im0 Do Q"
      );
      // x of the image runs up the sheet, y to the left, from the right edge.
      expect(latin1(stream(pdf, bytes, 8).data)).toBe(
        "q 0 841.89 -595.28 0 595.28 0 cm /Im0 Do Q"
      );
    });
  });
});
