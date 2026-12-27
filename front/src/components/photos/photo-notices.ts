import { MAX_TRAY_PHOTOS } from "@/editor/constants";
import type { GooglePhotosFailure } from "@/services/google-photos-source";
import type {
  GoogleDisconnectResult,
  GooglePhotosResult
} from "@/stores/google-photos";
import type { ImportReport } from "@/stores/library";

/** What the photo panel tells the user when something it started is over. */
export interface Notice {
  type: "positive" | "info" | "warning" | "negative";
  message: string;
  /**
   * A button the notice should bring: `reconnect` asks for the access to
   * Google Photos again.
   */
  action?: "reconnect";
}

/** The part of vue-i18n's `t` the messages need. */
export interface Translate {
  (key: string): string;
  (key: string, count: number): string;
  (key: string, named: Record<string, unknown>): string;
  (key: string, named: Record<string, unknown>, count: number): string;
}

const FAILURE_KEYS = {
  "sign-in-cancelled": "photos.google.errors.signInCancelled",
  "sign-in-required": "photos.google.errors.signInRequired",
  "sign-in-failed": "photos.google.errors.signInFailed",
  "popup-blocked": "photos.google.errors.popupBlocked",
  "no-google-photos": "photos.google.errors.noGooglePhotos",
  "too-many-sessions": "photos.google.errors.tooManySessions",
  network: "photos.google.errors.network",
  "session-expired": "photos.google.errors.sessionExpired",
  unknown: "photos.google.errors.unknown"
} as const satisfies Record<GooglePhotosFailure, string>;

/**
 * What the user can put right at once is a warning, and what the user did
 * on purpose is no error at all.
 */
const FAILURE_TYPES: Partial<Record<GooglePhotosFailure, Notice["type"]>> = {
  "sign-in-cancelled": "info",
  "sign-in-required": "warning",
  "popup-blocked": "warning",
  // Not faults of the app: the network comes back, a choice is made again.
  network: "warning",
  "session-expired": "warning"
};

/**
 * How the photos Google did not give are put when the cause is known. Full
 * sentences, which say what to do next.
 */
const DOWNLOAD_FAILURE_KEYS = {
  "sign-in-required": "photos.google.failedSignIn",
  network: "photos.google.failedOffline"
} as const;

/**
 * One message for a whole import. A count of zero is left out: the plural
 * messages have no form for it.
 *
 * @param failedKey how a photo that did not make it is put, for the source
 * @param ignored picked items the source left out, not being photos
 * @param failedLast the failures are a full sentence, which ends the message
 */
function reportNotice(
  report: ImportReport,
  t: Translate,
  failedKey: string,
  ignored: number,
  failedLast = false
): Notice | null {
  if (report.cancelled) return null;
  const placed = report.placedItemId !== null;
  const parts: string[] = [];
  // A single photo is on the page: that says it all.
  if (!placed) {
    if (report.added > 0) {
      parts.push(t("photos.import.added", report.added));
    }
    if (report.duplicates > 0) {
      parts.push(t("photos.import.duplicates", report.duplicates));
    }
    if (report.failed > 0 && !failedLast) {
      parts.push(t(failedKey, report.failed));
    }
    if (report.skipped > 0) {
      parts.push(
        t("photos.import.skipped", { max: MAX_TRAY_PHOTOS }, report.skipped)
      );
    }
    if (report.stopped > 0) {
      parts.push(t("photos.import.stopped", report.stopped));
    }
  }
  if (ignored > 0) {
    parts.push(t("photos.google.ignored", ignored));
  }
  if (!placed && report.failed > 0 && failedLast) {
    parts.push(t(failedKey, report.failed));
  }
  if (parts.length === 0) return null;

  // Stopping was the user's wish: the photos left out by it are no problem.
  const problems = report.failed + report.skipped + ignored;
  const gained = placed || report.added > 0;
  return {
    type:
      problems === 0
        ? gained
          ? "positive"
          : "info"
        : gained
          ? "warning"
          : "negative",
    message: parts.join(" · ")
  };
}

/** How an import from the device ended; null when there is nothing to say. */
export function importNotice(
  report: ImportReport,
  t: Translate
): Notice | null {
  return reportNotice(report, t, "photos.import.failed", 0);
}

/** How a visit to Google Photos ended; null when there is nothing to say. */
export function googlePhotosNotice(
  result: GooglePhotosResult,
  t: Translate
): Notice | null {
  switch (result.kind) {
    case "imported": {
      const cause = result.downloadFailure;
      const notice = reportNotice(
        result.report,
        t,
        cause ? DOWNLOAD_FAILURE_KEYS[cause] : "photos.google.failed",
        result.ignored,
        cause !== undefined
      );
      return notice && cause === "sign-in-required"
        ? { ...notice, action: "reconnect" }
        : notice;
    }
    case "connected":
      return { type: "positive", message: t("photos.google.nowConnected") };
    case "timeout":
      return { type: "warning", message: t("photos.google.timeout") };
    case "tray-full":
      return {
        type: "warning",
        message: t("photos.trayFull", { max: MAX_TRAY_PHOTOS })
      };
    case "failed":
      return {
        type: FAILURE_TYPES[result.reason] ?? "negative",
        message: t(FAILURE_KEYS[result.reason]),
        ...(result.reason === "sign-in-required" && {
          action: "reconnect" as const
        })
      };
    case "cancelled":
      return null;
  }
}

/** What became of the access to Google Photos the user asked to end. */
export function googleDisconnectNotice(
  result: GoogleDisconnectResult,
  t: Translate
): Notice | null {
  switch (result) {
    case "revoked":
    case "nothing-to-revoke":
      return { type: "positive", message: t("photos.google.disconnected") };
    case "expired":
      // Not an error, and not a disconnection: the access is still there.
      return { type: "info", message: t("photos.google.expired") };
    // Two outcomes for the store, one sentence for the user: either way the
    // thing to do is to check the internet connection and try again.
    case "revoke-failed":
    case "failed":
      return {
        type: "negative",
        message: t("photos.google.errors.disconnectFailed")
      };
    case "busy":
      return null;
  }
}
