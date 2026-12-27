import { describe, expect, it } from "vitest";

import { abortError, isAbortError } from "../../services/abort";
import { JPEG_COLOUR, JPEG_GREY } from "../../services/pdf-writer.fixtures";
import type { Page } from "../types";
import {
  documentPdf,
  DocumentPdfError,
  pdfFileName,
  printJobName
} from "./document-pdf";
import type { PageRenderer } from "./document-pdf";
import { PageRenderError } from "./page-render";
import type { RenderedPage } from "./page-render";

// The writer of the PDF is the real one: what is checked here is that the
// pages reach it one at a time, in order and at their size, and what
// becomes of a page that cannot be rendered.

const DATE = new Date(2026, 11, 27, 10, 0, 0);

function page(id: string, orientation: Page["orientation"] = "portrait"): Page {
  return { id, orientation, items: [] };
}

function rendered(of: Page, jpeg: Uint8Array = JPEG_COLOUR): RenderedPage {
  const landscape = of.orientation === "landscape";
  return {
    jpeg,
    width: landscape ? 3508 : 2480,
    height: landscape ? 2480 : 3508,
    widthMm: landscape ? 297 : 210,
    heightMm: landscape ? 210 : 297
  };
}

function text(chunks: readonly Uint8Array[]): string {
  // One character per byte: the JPEG bytes must not be read as UTF-8.
  return chunks
    .map(chunk =>
      Array.from(chunk, byte => String.fromCodePoint(byte)).join("")
    )
    .join("");
}

async function collect(source: AsyncIterable<Uint8Array>): Promise<string> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of source) chunks.push(chunk);
  return text(chunks);
}

describe("documentPdf", () => {
  it("writes one page per page of the document, in order and at its size", async () => {
    const pages = [page("a"), page("b", "landscape"), page("c")];
    const asked: string[] = [];
    const render: PageRenderer = of => {
      asked.push(of.id);
      return Promise.resolve(
        rendered(of, of.id === "b" ? JPEG_GREY : JPEG_COLOUR)
      );
    };

    const pdf = await collect(
      documentPdf(pages, render, { title: "Album", creationDate: DATE })
    );

    expect(asked).toEqual(["a", "b", "c"]);
    expect(pdf.startsWith("%PDF-1.4\n")).toBe(true);
    expect(pdf.endsWith("%%EOF\n")).toBe(true);
    expect(pdf).toContain("/Count 3");
    expect(
      [...pdf.matchAll(/\/MediaBox \[([^\]]*)\]/g)].map(m => m[1])
    ).toEqual(["0 0 595.28 841.89", "0 0 841.89 595.28", "0 0 595.28 841.89"]);
    expect(pdf.match(/\/DeviceRGB/g)).toHaveLength(2);
    expect(pdf.match(/\/DeviceGray/g)).toHaveLength(1);
    expect(pdf).toContain(text([JPEG_GREY]));
  });

  it("writes every page as a portrait sheet when asked to, for a print", async () => {
    const pages = [page("a"), page("b", "landscape")];
    const render: PageRenderer = of => Promise.resolve(rendered(of));

    const pdf = await collect(
      documentPdf(pages, render, { creationDate: DATE, portraitSheets: true })
    );

    expect(
      [...pdf.matchAll(/\/MediaBox \[([^\]]*)\]/g)].map(m => m[1])
    ).toEqual(["0 0 595.28 841.89", "0 0 595.28 841.89"]);
    // The landscape page is turned a quarter turn on its sheet.
    expect(pdf).toContain("q 0 841.89 -595.28 0 595.28 0 cm /Im0 Do Q");
  });

  it("gives the same bytes for the same document and date", async () => {
    const pages = [page("a"), page("b", "landscape")];
    const render: PageRenderer = of => Promise.resolve(rendered(of));
    const options = { title: "Album", creationDate: DATE };

    expect(await collect(documentPdf(pages, render, options))).toBe(
      await collect(documentPdf(pages, render, options))
    );
  });

  it("renders a page only when the bytes of the one before were taken", async () => {
    const pages = [page("a"), page("b"), page("c")];
    const events: string[] = [];
    const render: PageRenderer = of => {
      events.push(`render ${of.id}`);
      return Promise.resolve(rendered(of));
    };

    for await (const chunk of documentPdf(pages, render, {
      onPage: (number, total) => events.push(`page ${number}/${total}`)
    })) {
      if (chunk === JPEG_COLOUR) events.push("image");
    }

    expect(events).toEqual([
      "page 1/3",
      "render a",
      "image",
      "page 2/3",
      "render b",
      "image",
      "page 3/3",
      "render c",
      "image"
    ]);
  });

  it("renders nothing before the first bytes are asked for", () => {
    let renders = 0;
    const render: PageRenderer = of => {
      renders++;
      return Promise.resolve(rendered(of));
    };

    documentPdf([page("a")], render);

    expect(renders).toBe(0);
  });

  it("hands the signal to the renderer", async () => {
    const stop = new AbortController();
    const seen: (AbortSignal | undefined)[] = [];
    const render: PageRenderer = (of, options) => {
      seen.push(options.signal);
      return Promise.resolve(rendered(of));
    };

    await collect(documentPdf([page("a")], render, { signal: stop.signal }));
    await collect(documentPdf([page("a")], render));

    expect(seen).toEqual([stop.signal, undefined]);
  });

  it.each(["photo-missing", "photo-unreadable", "canvas", "encode"] as const)(
    "names the page whose render failed with %s",
    async kind => {
      const pages = [page("a"), page("b"), page("c")];
      const cause = new PageRenderError(kind, { itemId: "item-1" });
      const asked: string[] = [];
      const render: PageRenderer = of => {
        asked.push(of.id);
        return of.id === "b"
          ? Promise.reject(cause)
          : Promise.resolve(rendered(of));
      };

      const error = await collect(documentPdf(pages, render)).catch(
        (thrown: unknown) => thrown
      );

      expect(error).toBeInstanceOf(DocumentPdfError);
      expect((error as DocumentPdfError).page).toBe(2);
      expect((error as DocumentPdfError).cause).toBe(cause);
      // Nothing is rendered for a file that will not be.
      expect(asked).toEqual(["a", "b"]);
    }
  );

  it("passes on, as it is, what is not about the page", async () => {
    const boom = new Error("boom");
    const render: PageRenderer = () => Promise.reject(boom);

    await expect(collect(documentPdf([page("a")], render))).rejects.toBe(boom);
  });

  it("ends with an AbortError when the render of a page was stopped", async () => {
    const stop = new AbortController();
    const asked: string[] = [];
    const render: PageRenderer = of => {
      asked.push(of.id);
      if (of.id === "b") {
        stop.abort();
        return Promise.reject(abortError());
      }
      return Promise.resolve(rendered(of));
    };

    const error = await collect(
      documentPdf([page("a"), page("b"), page("c")], render, {
        signal: stop.signal
      })
    ).catch((thrown: unknown) => thrown);

    expect(isAbortError(error)).toBe(true);
    expect(asked).toEqual(["a", "b"]);
  });

  it("stops between two pages when asked to", async () => {
    const stop = new AbortController();
    const asked: string[] = [];
    const render: PageRenderer = of => {
      asked.push(of.id);
      return Promise.resolve(rendered(of));
    };
    const pdf = documentPdf([page("a"), page("b")], render, {
      signal: stop.signal
    });

    const outcome = (async () => {
      for await (const chunk of pdf) {
        if (chunk === JPEG_COLOUR) stop.abort();
      }
    })().catch((thrown: unknown) => thrown);

    expect(isAbortError(await outcome)).toBe(true);
    expect(asked).toEqual(["a"]);
  });

  it("stops rendering when whoever reads the bytes leaves", async () => {
    const asked: string[] = [];
    const render: PageRenderer = of => {
      asked.push(of.id);
      return Promise.resolve(rendered(of));
    };

    for await (const chunk of documentPdf([page("a"), page("b")], render)) {
      if (chunk === JPEG_COLOUR) break;
    }

    expect(asked).toEqual(["a"]);
  });
});

describe("pdfFileName and printJobName", () => {
  it("take the name of the file of the document, without its extension", () => {
    expect(pdfFileName("Summer 2026.a4p", DATE)).toBe("Summer 2026.pdf");
    expect(printJobName("Summer 2026.a4p", DATE)).toBe("Summer 2026");
  });

  it("know the extension whatever its case", () => {
    expect(pdfFileName("ALBUM.A4P", DATE)).toBe("ALBUM.pdf");
    expect(printJobName("Album.A4p", DATE)).toBe("Album");
  });

  it("keep whole a name that has another extension, or none", () => {
    expect(pdfFileName("album.zip", DATE)).toBe("album.zip.pdf");
    expect(pdfFileName("album", DATE)).toBe("album.pdf");
    expect(pdfFileName("a.b.a4p", DATE)).toBe("a.b.pdf");
    expect(printJobName("album.zip", DATE)).toBe("album.zip");
  });

  it("keep a name that is nothing but the extension", () => {
    expect(pdfFileName(".a4p", DATE)).toBe(".a4p.pdf");
  });

  it("use the local date for a document never saved", () => {
    expect(pdfFileName(null, DATE)).toBe("A4 Photos 2026-12-27.pdf");
    expect(printJobName(null, DATE)).toBe("A4 Photos 2026-12-27");
    // A provider that could not tell the name of the document.
    expect(pdfFileName("", DATE)).toBe("A4 Photos 2026-12-27.pdf");
  });
});
