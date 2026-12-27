import { Capacitor } from "@capacitor/core";

import { abortError, isAbortError } from "./abort";
import {
  nativeProjectFilePlugin,
  PDF_FILE_TYPE,
  ProjectFileError,
  projectFiles,
  sendChunks
} from "./project-files";
import type {
  ProjectFilePlugin,
  ProjectFiles,
  ProjectFileSource
} from "./project-files";

/**
 * Where the PDF of a document goes: a file the user names (export), or the
 * print dialog of the system.
 *
 * The PDF of a long document weighs hundreds of megabytes. On Android it
 * goes through the same chunked writes as a save, to the chosen document or
 * to a file of the app cache the print dialog is then fed with; it is never
 * one string or one buffer here. A desktop browser (development) has no such
 * path for printing: the whole file is held there.
 */

export type OutputErrorKind =
  | "no-space"
  | "write-failed"
  | "busy"
  /** The device cannot print at all. */
  | "no-print-service"
  | "print-failed";

export class DocumentOutputError extends Error {
  readonly kind: OutputErrorKind;

  constructor(kind: OutputErrorKind, message?: string, cause?: unknown) {
    super(message ?? kind, cause === undefined ? undefined : { cause });
    this.name = "DocumentOutputError";
    this.kind = kind;
  }
}

export type PrintStart =
  | { kind: "started" }
  /**
   * The browser would not print by itself: `open` shows the PDF in a new
   * tab and must be called from a click; false when it was blocked.
   */
  | { kind: "manual"; open(): boolean };

/**
 * The one sheet every page of a print is written for, where the print has a
 * single paper for the whole job.
 */
export type PrintSheet = "portrait" | "landscape";

export interface DocumentOutput {
  /**
   * The sheet the pages of a print must all be written for, given the
   * orientation of each page: null where every page may keep its own (a
   * browser). The print dialog of Android has one paper for the whole job
   * and fits each page to it, so that a page of the other orientation
   * comes out at 70 %: there, the PDF is made of portrait sheets (the
   * landscape pages turned a quarter turn), or, for a document that is
   * all landscape, left as it is and printed on a landscape sheet.
   * An export never asks: its pages keep their orientation.
   */
  printSheet(
    orientations: readonly ("portrait" | "landscape")[]
  ): PrintSheet | null;
  /**
   * System "save" dialog proposing `suggestedName`, then the PDF from
   * `source`, which is only called once the user has chosen. null = the user
   * backed out. `downloaded`: it went to the browser's downloads, where
   * there is no dialog and the source is read first.
   * Call it from the click or key handler itself.
   */
  savePdf(
    source: ProjectFileSource,
    suggestedName: string,
    options?: { signal?: AbortSignal }
  ): Promise<{ name: string; downloaded: boolean } | null>;
  /**
   * Writes the PDF from `source` where the platform prints from, then starts
   * the system print dialog. Resolves when the dialog has been started; what
   * the user does in it is the system's.
   */
  print(
    source: ProjectFileSource,
    options: {
      jobName: string;
      pageCount: number;
      /** What printSheet said of the pages `source` writes. */
      sheet?: PrintSheet | null;
      signal?: AbortSignal;
    }
  ): Promise<PrintStart>;
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw abortError();
}

function errorMessage(error: unknown): string | undefined {
  return error instanceof Error ? error.message : undefined;
}

function fileErrorKind(error: ProjectFileError): OutputErrorKind {
  return error.kind === "no-space" || error.kind === "busy"
    ? error.kind
    : "write-failed";
}

const NATIVE_ERROR_KINDS: Readonly<Record<string, OutputErrorKind>> = {
  NO_SPACE: "no-space",
  WRITE_FAILED: "write-failed",
  BUSY: "busy",
  NO_PRINT_SERVICE: "no-print-service",
  PRINT_FAILED: "print-failed"
};

/** A call to the plugin, whose failure becomes a DocumentOutputError. */
async function native<T>(
  call: () => Promise<T>,
  fallback: OutputErrorKind
): Promise<T> {
  try {
    return await call();
  } catch (error) {
    const code =
      typeof error === "object" && error !== null
        ? (error as { code?: unknown }).code
        : undefined;
    const kind =
      typeof code === "string" && Object.hasOwn(NATIVE_ERROR_KINDS, code)
        ? NATIVE_ERROR_KINDS[code]
        : undefined;
    throw new DocumentOutputError(kind ?? fallback, errorMessage(error), error);
  }
}

/**
 * What a failed output rejects with: an AbortError once the caller has
 * stopped it, whatever the failure was; the error of the files as one of
 * this module; anything else (what the source threw) as it is.
 */
function outputFailure(
  error: unknown,
  signal: AbortSignal | undefined
): unknown {
  if (signal?.aborted && !isAbortError(error)) return abortError();
  if (error instanceof ProjectFileError) {
    return new DocumentOutputError(fileErrorKind(error), error.message, error);
  }
  return error;
}

/** The same for both platforms: the files know how to ask and to write. */
function savePdfWith(files: ProjectFiles): DocumentOutput["savePdf"] {
  return async (source, suggestedName, options) => {
    const signal = options?.signal;
    try {
      const target = await files.saveAs(source, suggestedName, {
        ...(signal && { signal }),
        type: PDF_FILE_TYPE,
        transient: true
      });
      if (target === null) return null;
      return { name: target.name, downloaded: !files.canOverwrite };
    } catch (error) {
      throw outputFailure(error, signal);
    }
  };
}

// ------------------------------------------------------------------ Android

export function createNativeDocumentOutput(
  plugin: ProjectFilePlugin,
  files: ProjectFiles
): DocumentOutput {
  return {
    savePdf: savePdfWith(files),

    printSheet: orientations =>
      orientations.length > 0 &&
      orientations.every(orientation => orientation === "landscape")
        ? "landscape"
        : "portrait",

    async print(source, options) {
      const signal = options.signal;
      let session: string | undefined;
      try {
        throwIfAborted(signal);
        const begun = await native(
          () => plugin.beginCacheWrite(),
          "write-failed"
        );
        session = begun.session;
        const id = begun.session;
        await sendChunks(plugin, id, source(signal), signal);
        throwIfAborted(signal);
        // From here the file is the print dialog's, which deletes it.
        await native(
          () =>
            plugin.printWritten({
              session: id,
              jobName: options.jobName,
              pageCount: options.pageCount,
              landscape: options.sheet === "landscape"
            }),
          "print-failed"
        );
        return { kind: "started" };
      } catch (error) {
        // No partial file stays. After printWritten the session is gone
        // and this does nothing.
        if (session !== undefined) {
          await plugin.abortWrite({ session }).catch(() => undefined);
        }
        throw outputFailure(error, signal);
      }
    }
  };
}

// ---------------------------------------------------------------------- Web

/** The little of an iframe the print uses. */
interface WebPrintFrame {
  style: { cssText: string };
  src: string;
  setAttribute(name: string, value: string): void;
  addEventListener(type: string, listener: () => void): void;
  remove(): void;
  contentWindow: { focus(): void; print(): void } | null;
}

/** What the print of a browser needs of the page (the page's own by default). */
export interface WebPrintScope {
  document?: {
    createElement(tag: string): unknown;
    body: { appendChild(element: never): unknown };
  };
  createObjectURL?: (blob: Blob) => string;
  revokeObjectURL?: (url: string) => void;
  /** `window.open`: null when the browser blocked the window. */
  open?: (url: string, target: string) => unknown;
}

/** How long the PDF viewer of the browser is given to load the file in the frame. */
export const WEB_PRINT_LOAD_TIMEOUT_MS = 5000;

/**
 * Not `display: none`: Chromium prints nothing of a frame that is not laid
 * out. Out of the way, and out of the page's own print.
 */
const HIDDEN_FRAME_STYLE =
  "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";

export function createWebDocumentOutput(
  files: ProjectFiles,
  scope: WebPrintScope = {}
): DocumentOutput {
  const page = (): NonNullable<WebPrintScope["document"]> =>
    scope.document ?? document;
  const revokeObjectURL = (url: string): void =>
    (scope.revokeObjectURL ?? ((gone: string) => URL.revokeObjectURL(gone)))(
      url
    );

  /** The frame and the file of the last print: the dialog, or the tab, may still read them. */
  let last: { frame: WebPrintFrame | null; url: string } | null = null;

  function dropLast(): void {
    if (last === null) return;
    last.frame?.remove();
    revokeObjectURL(last.url);
    last = null;
  }

  /** Resolves true once the frame has printed, false when it will not by itself. */
  function printFrame(
    frame: WebPrintFrame,
    url: string,
    signal: AbortSignal | undefined
  ): Promise<boolean> {
    return new Promise<boolean>((resolve, reject) => {
      let settled = false;
      const onAbort = (): void => finish(() => reject(abortError()));
      function finish(settle: () => void): void {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        settle();
      }
      const timer = setTimeout(
        () => finish(() => resolve(false)),
        WEB_PRINT_LOAD_TIMEOUT_MS
      );
      signal?.addEventListener("abort", onAbort, { once: true });
      frame.addEventListener("load", () =>
        finish(() => {
          try {
            const view = frame.contentWindow;
            if (view === null) {
              resolve(false);
              return;
            }
            view.focus();
            view.print();
            resolve(true);
          } catch {
            // A browser that shows PDFs in a viewer the page may not touch.
            resolve(false);
          }
        })
      );
      frame.addEventListener("error", () => finish(() => resolve(false)));
      frame.src = url;
    });
  }

  return {
    savePdf: savePdfWith(files),

    // The viewer of the browser prints each page on a sheet turned as it is.
    printSheet: () => null,

    async print(source, options) {
      const signal = options.signal;
      throwIfAborted(signal);
      // Development only: a browser has nowhere to put the file but memory.
      const parts: Blob[] = [];
      try {
        for await (const chunk of source(signal)) {
          throwIfAborted(signal);
          // A blob of its own for each chunk: the source may give views of
          // a buffer it goes on using, and the file made of these blobs
          // then shares their bytes, where one made of arrays would copy
          // them all a second time.
          parts.push(new Blob([chunk as Uint8Array<ArrayBuffer>]));
        }
        throwIfAborted(signal);
      } catch (error) {
        throw outputFailure(error, signal);
      }
      dropLast();
      let url: string;
      try {
        url = (
          scope.createObjectURL ?? ((blob: Blob) => URL.createObjectURL(blob))
        )(new Blob(parts, { type: PDF_FILE_TYPE.mime }));
      } catch (error) {
        throw new DocumentOutputError(
          "print-failed",
          errorMessage(error),
          error
        );
      }
      const manual: PrintStart = {
        kind: "manual",
        open: () =>
          (
            scope.open ??
            ((target: string, name: string) => globalThis.open(target, name))
          )(url, "_blank") !== null
      };
      let frame: WebPrintFrame;
      try {
        frame = page().createElement("iframe") as WebPrintFrame;
        frame.style.cssText = HIDDEN_FRAME_STYLE;
        frame.setAttribute("aria-hidden", "true");
        page().body.appendChild(frame as never);
      } catch {
        last = { frame: null, url };
        return manual;
      }
      last = { frame, url };
      let printed: boolean;
      try {
        printed = await printFrame(frame, url, signal);
      } catch (error) {
        dropLast();
        throw error;
      }
      if (printed) return { kind: "started" };
      // The file stays for the tab; a frame that loads late must not print.
      frame.remove();
      last = { frame: null, url };
      return manual;
    }
  };
}

// ----------------------------------------------------------------- Platform

let nativeOutput: DocumentOutput | undefined;
let webOutput: DocumentOutput | undefined;

function platformOutput(): DocumentOutput {
  if (Capacitor.getPlatform() === "android") {
    nativeOutput ??= createNativeDocumentOutput(
      nativeProjectFilePlugin(),
      projectFiles
    );
    return nativeOutput;
  }
  webOutput ??= createWebDocumentOutput(projectFiles);
  return webOutput;
}

/** The output of the platform the app runs on, which is looked at when called. */
export const documentOutput: DocumentOutput = {
  savePdf: (source, suggestedName, options) =>
    platformOutput().savePdf(source, suggestedName, options),
  printSheet: orientations => platformOutput().printSheet(orientations),
  print: (source, options) => platformOutput().print(source, options)
};
