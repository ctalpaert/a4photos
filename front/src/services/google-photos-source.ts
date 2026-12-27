import { IMPORT_LONG_SIDE_PX } from "@/editor/constants";

import {
  connectOpensWindow,
  getAccessToken,
  GoogleAuthError,
  GoogleAuthRequiredError,
  GoogleUnreachableError,
  invalidateToken
} from "./google-auth";
import { isTimeoutError } from "./abort";
import {
  downloadImage,
  ImageDownloadError,
  NotAnImageError,
  SlowDownloadError
} from "./image-download";
import type { PhotoCandidate } from "./photo-sources";
import {
  createSession,
  deleteSession,
  isPhoto,
  listPickedItems,
  PhotosPickerError,
  sizedImageUrl,
  type PickedMediaItem
} from "./photos-picker";
import {
  PopupBlockedError,
  runPicker,
  type PickerOutcome
} from "./picker-flow";

/**
 * Why Google Photos could not be used, for the UI to put into words:
 * - `sign-in-cancelled`: the user closed the Google window or refused;
 * - `sign-in-required`: the access is gone and has to be given again;
 * - `sign-in-failed`: connecting failed for a reason of Google's or the setup's;
 * - `popup-blocked`: the browser did not let a Google window open (web);
 * - `no-google-photos`: the Google account has no Google Photos library;
 * - `too-many-sessions`: Google refuses to open one more picker for now;
 * - `network`: Google could not be reached;
 * - `session-expired`: the picking session ended on Google's side before
 *   the photos were listed;
 * - `unknown`: anything else.
 */
export type GooglePhotosFailure =
  | "sign-in-cancelled"
  | "sign-in-required"
  | "sign-in-failed"
  | "popup-blocked"
  | "no-google-photos"
  | "too-many-sessions"
  | "network"
  | "session-expired"
  | "unknown";

export class GooglePhotosError extends Error {
  constructor(
    readonly reason: GooglePhotosFailure,
    cause: unknown
  ) {
    super(`google_photos_${reason}`, { cause });
    this.name = "GooglePhotosError";
  }
}

const AUTH_FAILURES = {
  cancelled: "sign-in-cancelled",
  "popup-blocked": "popup-blocked",
  network: "network",
  failed: "sign-in-failed"
} as const satisfies Record<GoogleAuthError["reason"], GooglePhotosFailure>;

/**
 * What Google's canonical codes mean when a session is refused. Elsewhere
 * the same codes mean other things (a selection not made yet, a quota).
 */
const SESSION_REFUSALS: Readonly<Record<string, GooglePhotosFailure>> = {
  FAILED_PRECONDITION: "no-google-photos",
  RESOURCE_EXHAUSTED: "too-many-sessions"
};

/**
 * Sorts whatever a step of the Google Photos import threw.
 *
 * @param creatingSession the step was the opening of the picking session
 */
export function googlePhotosFailure(
  error: unknown,
  creatingSession = false
): GooglePhotosFailure {
  if (error instanceof GoogleAuthRequiredError) return "sign-in-required";
  if (error instanceof GoogleAuthError) return AUTH_FAILURES[error.reason];
  if (error instanceof PopupBlockedError) return "popup-blocked";
  if (error instanceof GoogleUnreachableError) return "network";
  if (error instanceof PhotosPickerError) {
    const refusal =
      creatingSession && error.code !== undefined
        ? SESSION_REFUSALS[error.code]
        : undefined;
    if (refusal) return refusal;
    // Still refused with a token that had just been renewed.
    if (error.status === 401) return "sign-in-required";
    // No answer of Google's at all: a captive portal, a proxy.
    if (error.status === 0) return "network";
    // The session is no longer there: Google ends one that waited too long.
    if (error.status === 404 && !creatingSession) return "session-expired";
  }
  // Google stopped answering: a network that hangs and does not fail.
  if (isTimeoutError(error)) return "network";
  return "unknown";
}

/**
 * Why a picked photo could not be downloaded:
 * - `sign-in-required`: the access is gone, no other photo will come;
 * - `network`: Google could not be reached, or stopped answering;
 * - `other`: this photo is not to be had, for a reason that says nothing
 *   of the network: Google refused it, it came too slowly, or the device
 *   gave no token for a reason of its own.
 */
export type DownloadFailure = "sign-in-required" | "network" | "other";

/** Sorts whatever the download of a picked photo threw. */
export function downloadFailure(error: unknown): DownloadFailure {
  if (error instanceof GoogleAuthRequiredError) return "sign-in-required";
  if (error instanceof ImageDownloadError) {
    return error.status === 401 ? "sign-in-required" : "other";
  }
  if (error instanceof NotAnImageError) return "other";
  // Google was answering: the network is there, only too slow for a photo.
  if (error instanceof SlowDownloadError) return "other";
  // No token for this download: only one reason of it is the network.
  if (error instanceof GoogleAuthError) {
    return error.reason === "network" ? "network" : "other";
  }
  // No answer at all: a transport error of fetch or of the native bridge
  // (neither has a type of its own), a download that got no answer in time.
  return "network";
}

/** How far the way to a selection is. */
export type GooglePhotosStep = "connecting" | "opening" | "waiting" | "listing";

/** What the user did in the picker. */
export type GooglePhotosPick =
  | {
      outcome: "picked";
      /** The photos picked, not downloaded yet. */
      candidates: PhotoCandidate[];
      /** Picked items left out because they are not photos (videos). */
      ignored: number;
    }
  | { outcome: Exclude<PickerOutcome, "picked"> };

export interface GooglePhotosRun {
  /**
   * Connects where that takes no browser window, opens the picker and
   * waits for the user. Rejects with a GooglePhotosError only.
   */
  pick(): Promise<GooglePhotosPick>;
  /**
   * Ends the run, once the photos are downloaded or given up: Google asks
   * that a session be deleted when it has served. Never rejects; a session
   * that could not be deleted expires by itself.
   */
  close(): Promise<void>;
}

/**
 * Downloads a picked photo, reduced to what a page can show. The token is
 * asked for at each download, and once more when Google refuses it: its
 * expiry is not known, and many downloads can outlast it.
 */
async function downloadPhoto(
  item: PickedMediaItem,
  signal: AbortSignal
): Promise<Blob> {
  const url = sizedImageUrl(item, IMPORT_LONG_SIDE_PX);
  const token = await getAccessToken(false);
  try {
    return await downloadImage(url, token, signal);
  } catch (error) {
    if (!(error instanceof ImageDownloadError) || error.status !== 401) {
      throw error;
    }
    // A token that cannot be forgotten is given again and refused again:
    // the access is then to be asked for anew, which is what the user is told.
    await invalidateToken(token).catch(() => undefined);
    return downloadImage(url, await getAccessToken(false), signal);
  }
}

function toCandidate(item: PickedMediaItem): PhotoCandidate {
  return {
    name: item.mediaFile.filename ?? "",
    sourceId: item.id,
    // The URL of an item is good for an hour from the listing: the import
    // that follows it at once is well within.
    load: signal => downloadPhoto(item, signal)
  };
}

/**
 * One visit to the Google Photos picker: from the connection to the list of
 * the photos picked, ready to be downloaded one by one.
 */
export function openGooglePhotos(options: {
  /** How many photos the user may pick. */
  maxCount: number;
  /** Web: the window opened in the click handler, for the picker page. */
  webWindow: Window | null;
  /** Abort to stop waiting for the user. */
  signal: AbortSignal;
  /** See RunPickerOptions. */
  closedTabCancels: boolean;
  onStep: (step: GooglePhotosStep) => void;
}): GooglePhotosRun {
  const { maxCount, webWindow, signal, closedTabCancels, onStep } = options;
  let sessionId: string | undefined;

  async function pick(): Promise<GooglePhotosPick> {
    try {
      onStep("connecting");
      // A browser window for the consent must come from a click of its own:
      // there, the token has been obtained before the picker is asked for.
      await getAccessToken(!connectOpensWindow());
      if (signal.aborted) return { outcome: "cancelled" };

      onStep("opening");
      const session = await createSession(maxCount).catch((error: unknown) => {
        throw new GooglePhotosError(googlePhotosFailure(error, true), error);
      });
      sessionId = session.id;

      const outcome = await runPicker({
        session,
        webWindow,
        signal,
        closedTabCancels,
        onOpened: () => onStep("waiting")
      });
      if (outcome !== "picked") return { outcome };

      onStep("listing");
      const items = await listPickedItems(session.id);
      const photos = items.filter(isPhoto);
      return {
        outcome,
        candidates: photos.map(toCandidate),
        ignored: items.length - photos.length
      };
    } catch (error) {
      if (error instanceof GooglePhotosError) throw error;
      throw new GooglePhotosError(googlePhotosFailure(error), error);
    }
  }

  async function close(): Promise<void> {
    // Still open when the run failed before the picker page was shown.
    webWindow?.close();
    if (sessionId === undefined) return;
    const id = sessionId;
    sessionId = undefined;
    await deleteSession(id).catch(() => undefined);
  }

  return { pick, close };
}
