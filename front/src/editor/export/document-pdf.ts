import { writePdf } from "../../services/pdf-writer";
import type { PdfPage } from "../../services/pdf-writer";
import { PROJECT_EXTENSION, suggestedProjectName } from "../project-schema";
import type { Page } from "../types";
import { PageRenderError } from "./page-render";
import type { RenderedPage } from "./page-render";

// The whole document as a PDF: the pages are rendered one by one, each when
// the writer of the file asks for it, so that a single page is in memory
// however long the document is.

/** A page of the document could not be rendered. */
export class DocumentPdfError extends Error {
  /** The page, counted from 1 as the user counts. */
  readonly page: number;
  override readonly cause: PageRenderError;

  constructor(page: number, cause: PageRenderError) {
    super(`page ${page} could not be rendered: ${cause.kind}`, { cause });
    this.name = "DocumentPdfError";
    this.page = page;
    this.cause = cause;
  }
}

export interface DocumentPdfOptions {
  signal?: AbortSignal;
  /** Called when the render of a page starts: (page from 1, total). */
  onPage?(page: number, total: number): void;
  /** Title recorded in the file. */
  title?: string;
  /** Date recorded in the file: now by default. */
  creationDate?: Date;
  /**
   * Every page as a portrait sheet, a landscape page turned a quarter turn
   * on it: for a print whose paper is the same for the whole job. Default
   * false (an export): each sheet is turned as its page.
   */
  portraitSheets?: boolean;
}

/** How one page becomes its image: renderPageJpeg in the app. */
export type PageRenderer = (
  page: Page,
  options: { signal?: AbortSignal }
) => Promise<RenderedPage>;

/**
 * The whole document as PDF bytes: each page is rendered when the writer
 * asks for it, and dropped once written. Rejects with a DocumentPdfError
 * naming the page that could not be rendered, with an AbortError when the
 * signal aborts, and with whatever else the renderer or the writer throws.
 */
export function documentPdf(
  pages: readonly Page[],
  render: PageRenderer,
  options: DocumentPdfOptions = {}
): AsyncGenerator<Uint8Array> {
  const { signal, title, creationDate, portraitSheets } = options;

  async function* rendered(): AsyncGenerator<PdfPage> {
    for (const [index, page] of pages.entries()) {
      const number = index + 1;
      options.onPage?.(number, pages.length);
      let image: RenderedPage;
      try {
        image = await render(page, signal ? { signal } : {});
      } catch (error) {
        // Only what the renderer says of the page: an abort, or anything
        // nobody expected, goes on as it is.
        if (error instanceof PageRenderError) {
          throw new DocumentPdfError(number, error);
        }
        throw error;
      }
      yield {
        jpeg: image.jpeg,
        widthMm: image.widthMm,
        heightMm: image.heightMm
      };
    }
  }

  return writePdf(rendered(), {
    ...(signal && { signal }),
    ...(title !== undefined && { title }),
    ...(creationDate && { creationDate }),
    ...(portraitSheets === true && { portraitSheets })
  });
}

function withoutExtension(name: string, extension: string): string {
  return name.toLowerCase().endsWith(extension) &&
    name.length > extension.length
    ? name.slice(0, -extension.length)
    : name;
}

/**
 * The name of the print job, and of the PDF before its extension: the name
 * of the file of the document without ".a4p" (whatever its case; any other
 * name is kept whole), or "A4 Photos yyyy-mm-dd" for a document never
 * saved.
 */
export function printJobName(fileName: string | null, date: Date): string {
  return withoutExtension(
    fileName === null || fileName === ""
      ? suggestedProjectName(date)
      : fileName,
    PROJECT_EXTENSION
  );
}

/** The name proposed for the exported file: the one of the job, with ".pdf". */
export function pdfFileName(fileName: string | null, date: Date): string {
  return `${printJobName(fileName, date)}.pdf`;
}
