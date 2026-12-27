import type { Notice, Translate } from "@/components/photos/photo-notices";
import type { AutosaveFailure } from "@/services/autosave-db";
import type {
  ExportResult,
  OpenResult,
  OutputFailure,
  PrintResult,
  ProjectFailure,
  RestoreResult,
  SaveResult
} from "@/stores/project";

/**
 * What the editor tells the user when an action on the document is over:
 * new, open, save, export, print, and the work brought back when the app
 * starts.
 */

const OPEN_FAILURE_KEYS = {
  "not-an-archive": "editor.project.errors.notAnArchive",
  "unsupported-version": "editor.project.errors.unsupportedVersion",
  invalid: "editor.project.errors.invalid",
  "too-large": "editor.project.errors.tooLarge",
  "missing-image": "editor.project.errors.missingImage",
  // The same to the user: a photo of the file is of no use.
  "unreadable-image": "editor.project.errors.missingImage",
  "read-failed": "editor.project.errors.readFailed",
  // Nothing is written by an open; kept for the type to be whole.
  "write-failed": "editor.project.errors.readFailed",
  // The device has no room for the copy the file is read from. Not
  // errors.noSpace, which speaks of saving.
  "no-space": "editor.project.errors.noSpaceToOpen",
  unknown: "editor.project.errors.unknown"
} as const satisfies Record<ProjectFailure, string>;

/**
 * A save has two things to say: there is no room, or it did not work. The
 * other reasons (a document the writer refuses, a file too large for the
 * device to take) leave the user the same thing to do, and their messages
 * are worded for a file being opened.
 */
function saveFailureKey(reason: ProjectFailure): string {
  switch (reason) {
    case "no-space":
      return "editor.project.errors.noSpace";
    case "unknown":
      return "editor.project.errors.unknown";
    default:
      return "editor.project.errors.writeFailed";
  }
}

/**
 * How an open ended; null when there is nothing to say: the user backed
 * out, or the action could not start, its button being disabled.
 */
export function openNotice(result: OpenResult, t: Translate): Notice | null {
  switch (result.kind) {
    case "opened":
      return {
        type: "positive",
        message: t("editor.project.opened", { name: result.name })
      };
    case "failed":
      return {
        type: "negative",
        message: t(OPEN_FAILURE_KEYS[result.reason])
      };
    case "cancelled":
    case "busy":
      return null;
  }
}

/** How a save ended; null when there is nothing to say. */
export function saveNotice(result: SaveResult, t: Translate): Notice | null {
  switch (result.kind) {
    case "saved":
      return {
        type: "positive",
        // A download has no "saved as": where it went is the browser's.
        message: t(
          result.downloaded
            ? "editor.project.downloaded"
            : "editor.project.saved",
          { name: result.name }
        )
      };
    case "failed":
      return { type: "negative", message: t(saveFailureKey(result.reason)) };
    case "cancelled":
    case "busy":
      return null;
  }
}

/**
 * Why the PDF could not be made or sent. The page is named when one could
 * not be prepared: it is where the user has something to do. Running out
 * of room is said for each of the two, the room not being the same: where
 * the file goes for an export, the device itself for a print.
 */
function outputFailureMessage(
  failure: { reason: OutputFailure; page?: number },
  printing: boolean,
  t: Translate
): string {
  switch (failure.reason) {
    case "photo-unreadable":
    case "render-failed":
      // Without its page (the writer refused an image it cannot place)
      // there is nothing to name.
      if (failure.page === undefined) {
        return t(
          printing
            ? "editor.project.errors.printFailed"
            : "editor.project.errors.exportFailed"
        );
      }
      return t(
        failure.reason === "photo-unreadable"
          ? "editor.project.errors.outputPhoto"
          : "editor.project.errors.outputRender",
        { page: failure.page }
      );
    case "no-space":
      return t(
        printing
          ? "editor.project.errors.printNoSpace"
          : "editor.project.errors.exportNoSpace"
      );
    case "write-failed":
      // The print is written too, to the device, before it is handed over.
      return t(
        printing
          ? "editor.project.errors.printFailed"
          : "editor.project.errors.exportFailed"
      );
    case "no-print-service":
      return t("editor.project.errors.printNoService");
    case "print-failed":
      return t("editor.project.errors.printFailed");
    case "unknown":
      return t("editor.project.errors.unknown");
  }
}

/** How an export ended; null when there is nothing to say. */
export function exportNotice(
  result: ExportResult,
  t: Translate
): Notice | null {
  switch (result.kind) {
    case "exported":
      return {
        type: "positive",
        // A download has no "exported as": where it went is the browser's.
        message: t(
          result.downloaded
            ? "editor.project.downloaded"
            : "editor.project.exported",
          { name: result.name }
        )
      };
    case "failed":
      return {
        type: "negative",
        message: outputFailureMessage(result, false, t)
      };
    case "cancelled":
    case "busy":
      return null;
  }
}

/**
 * How a print ended; null when there is nothing to say: the print dialog
 * of the system is there and speaks for itself, the user gave up, or the
 * action could not start. `manual`: the PDF is ready and the browser did
 * not print it; whoever shows the notice adds the button that opens it.
 */
export function printNotice(result: PrintResult, t: Translate): Notice | null {
  switch (result.kind) {
    case "manual":
      return { type: "info", message: t("editor.project.printManual") };
    case "failed":
      return {
        type: "negative",
        message: outputFailureMessage(result, true, t)
      };
    case "started":
    case "cancelled":
    case "busy":
      return null;
  }
}

/**
 * What the start of the app has to say about the work of the last run;
 * null when it is all back, or when there was none.
 *
 * @param autosaveFailed the storage itself could not be read: the notice of
 * the autosave is then the one shown (see autosaveNotice), and it does not
 * claim that there was work to bring back, which is not known
 */
export function restoreNotice(
  result: RestoreResult,
  autosaveFailed: boolean,
  t: Translate
): Notice | null {
  switch (result.kind) {
    case "restored":
      // More than photos is missing: counting them would say too little.
      if (result.partial === true) {
        return {
          type: "warning",
          message: t("editor.project.restorePartial")
        };
      }
      return result.droppedPhotos > 0
        ? {
            type: "warning",
            message: t("editor.project.restoreDropped", result.droppedPhotos)
          }
        : null;
    case "failed":
      return autosaveFailed
        ? null
        : {
            type: "negative",
            message: t("editor.project.errors.restoreFailed")
          };
    case "empty":
      return null;
  }
}

/**
 * The work is no longer kept by the app itself. A warning, not an error:
 * editing goes on, and saving to a file still works. Whatever the reason
 * (storage full, refused, broken), the user has the same thing to do.
 *
 * @param storedWorkUnread the failure is the one of the start, on a storage
 * that could not be read: work of an earlier run may be there, not shown.
 * Whether there was any is not known, and the sentence does not say so.
 */
export function autosaveNotice(
  failure: AutosaveFailure | null,
  storedWorkUnread: boolean,
  t: Translate
): Notice | null {
  if (failure === null) return null;
  return {
    type: "warning",
    message: t(
      storedWorkUnread
        ? "editor.project.errors.autosaveUnread"
        : "editor.project.errors.autosave"
    )
  };
}
