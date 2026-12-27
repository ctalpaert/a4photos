import { defineStore } from "pinia";
import { ref } from "vue";

import { isAbortError } from "@/services/abort";
import {
  connectOpensWindow,
  disconnect as revokeAccess,
  getAccessToken,
  GoogleAuthError,
  GoogleUnreachableError,
  hasCachedToken,
  preloadGoogleAuth,
  type DisconnectOutcome
} from "@/services/google-auth";
import {
  downloadFailure,
  GooglePhotosError,
  googlePhotosFailure,
  openGooglePhotos,
  type GooglePhotosFailure,
  type GooglePhotosPick
} from "@/services/google-photos-source";
import type { PhotoCandidate } from "@/services/photo-sources";
import { closedTabIsReported, preopenWebWindow } from "@/services/picker-flow";

import { useDeviceStore } from "./device";
import { useLibraryStore, type ImportReport } from "./library";

/**
 * What the Google Photos source is doing:
 * - `connecting`: the user is asked to give the app access;
 * - `opening`: the picker page is being opened;
 * - `waiting`: the picker is open, the user is choosing there;
 * - `importing`: the photos picked are listed, then downloaded one by one
 *   (how far: the progress of the library store);
 * - `disconnecting`: the access is being revoked.
 */
export type GooglePhotosPhase =
  | "idle"
  | "connecting"
  | "opening"
  | "waiting"
  | "importing"
  | "disconnecting";

/**
 * How a visit to Google Photos ended:
 * - `imported`: the user picked; `report` tells what became of the photos,
 *   `ignored` how many picked items were not photos, and `downloadFailure`
 *   why photos could not be downloaded, when the access was lost on the way
 *   (`sign-in-required`) or Google could not be reached (`network`);
 * - `cancelled`: nothing was done: the user stopped waiting or closed the
 *   picker, or something else was running;
 * - `connected`: the user is now connected, and the picker has to be asked
 *   for again (in a browser each of the two needs a click of its own);
 * - `timeout`: the user did not choose within Google's time limit;
 * - `tray-full`: the tray has no room, the picker was not opened;
 * - `failed`: see GooglePhotosFailure.
 */
export type GooglePhotosResult =
  | {
      kind: "imported";
      report: ImportReport;
      ignored: number;
      downloadFailure?: "sign-in-required" | "network";
    }
  | { kind: "cancelled" }
  | { kind: "connected" }
  | { kind: "timeout" }
  | { kind: "tray-full" }
  | { kind: "failed"; reason: GooglePhotosFailure };

/**
 * What became of the access: Google's own answer, `expired` when the page
 * no longer holds the token it takes to ask (the access itself is still
 * there), `failed` when Google could not even be asked, `busy` when
 * something else was running.
 */
export type GoogleDisconnectResult =
  | DisconnectOutcome
  | "expired"
  | "failed"
  | "busy";

/** Downloads that fail in a row for the network before the rest is given up. */
const MAX_NETWORK_FAILURES_IN_A_ROW = 3;

/** Whether Google could not be asked: this says nothing about the access. */
function isUnreachable(error: unknown): boolean {
  return (
    error instanceof GoogleUnreachableError ||
    (error instanceof GoogleAuthError && error.reason === "network")
  );
}

/**
 * Google Photos as a source of photos: the connection, and the visit to
 * Google's picker that ends in the tray like any other import. The state is
 * here and not in the photo panel, which closes while the picker is open.
 */
export const useGooglePhotosStore = defineStore("google-photos", () => {
  const library = useLibraryStore();
  const device = useDeviceStore();

  const phase = ref<GooglePhotosPhase>("idle");
  /**
   * Whether the app holds an access to Google Photos, as far as it knows:
   * the access can be taken back in the Google account at any time.
   */
  const connected = ref(false);

  /** Aborted to stop waiting for the user's selection. */
  let waiting: AbortController | null = null;
  /** Counts the actions started: an answer that comes after one is stale. */
  let actions = 0;

  /**
   * Call when the photo panel shows up: gets ready for the first click and
   * finds out, without showing anything, whether the app is connected.
   */
  async function prepare(): Promise<void> {
    const before = actions;
    // A failure here comes back, with its reason, when the user connects.
    await preloadGoogleAuth().catch(() => undefined);
    const granted = await getAccessToken(false).then(
      () => true,
      // Offline, what was known of the connection still holds.
      (error: unknown) => (isUnreachable(error) ? null : false)
    );
    if (granted === null) return;
    if (actions === before && phase.value === "idle") connected.value = granted;
  }

  /**
   * Asks the user for the access. In a browser it must be called from a
   * click handler: Google's window only opens there.
   */
  async function connect(): Promise<GooglePhotosResult> {
    if (phase.value !== "idle") return { kind: "cancelled" };
    actions++;
    phase.value = "connecting";
    try {
      await getAccessToken(true);
      connected.value = true;
      return { kind: "connected" };
    } catch (error) {
      return { kind: "failed", reason: googlePhotosFailure(error) };
    } finally {
      phase.value = "idle";
    }
  }

  /** Revokes the access; the next visit asks the user for it again. */
  async function disconnect(): Promise<GoogleDisconnectResult> {
    if (phase.value !== "idle") return "busy";
    actions++;
    // A browser holds its token for an hour, and only a Google window gets
    // another: with none left, nothing can be revoked from here, and saying
    // "disconnected" would be untrue. No window is opened for it either,
    // from a button that says the opposite.
    if (connectOpensWindow() && !hasCachedToken()) {
      connected.value = false;
      return "expired";
    }
    phase.value = "disconnecting";
    try {
      const { outcome } = await revokeAccess();
      // An access Google did not revoke is still there as long as a token
      // for it can be had: the user can then try again.
      connected.value =
        outcome === "revoke-failed" &&
        (await getAccessToken(false).then(
          () => true,
          () => false
        ));
      return outcome;
    } catch {
      return "failed";
    } finally {
      phase.value = "idle";
    }
  }

  /**
   * Lets the user pick photos in Google Photos and imports them as the
   * library store imports any photo: one goes onto the page, several fill
   * the tray. Call it from the click handler itself: in a browser the
   * windows it needs only open there.
   *
   * Never rejects. The picker session is deleted however the visit ends.
   */
  async function start(): Promise<GooglePhotosResult> {
    if (phase.value !== "idle" || library.busy) return { kind: "cancelled" };
    if (library.freeSlots === 0) return { kind: "tray-full" };

    // A browser opens one window for a click: the one of Google's consent
    // now, the one of the picker at the next click.
    const ownWindow = connectOpensWindow();
    if (ownWindow && !hasCachedToken()) return connect();
    const webWindow = preopenWebWindow();
    if (ownWindow && !webWindow) {
      return { kind: "failed", reason: "popup-blocked" };
    }

    actions++;
    phase.value = "connecting";
    const stopWaiting = new AbortController();
    waiting = stopWaiting;
    const run = openGooglePhotos({
      maxCount: library.freeSlots,
      webWindow,
      signal: stopWaiting.signal,
      // Where the closing of the picker is not reported reliably, only the
      // user's "cancel" ends the wait.
      closedTabCancels: closedTabIsReported(device),
      onStep(step) {
        // Past the connection, the app holds a token.
        if (step !== "connecting") connected.value = true;
        phase.value = step === "listing" ? "importing" : step;
      }
    });

    const visit: { pick: GooglePhotosPick | null } = { pick: null };
    // What the downloads ran into. A lost access or a lost network is the
    // same for every photo that follows: the import is then stopped, where
    // it would try them all, a minute each on a network that hangs.
    const downloads = {
      signInFailed: false,
      networkFailed: false,
      networkFailuresInARow: 0,
      /** Google answered, or the photo was not to be had for another reason. */
      otherFailed: false,
      /** Stopped by the network, three failures in a row. */
      networkInterrupted: false,
      interrupted: false
    };
    function watched(candidate: PhotoCandidate): PhotoCandidate {
      return {
        ...candidate,
        async load(signal) {
          try {
            const blob = await candidate.load(signal);
            downloads.networkFailuresInARow = 0;
            return blob;
          } catch (error) {
            // The user stopped the import: no failure of the download.
            if (isAbortError(error) || signal.aborted) throw error;
            const failure = downloadFailure(error);
            if (failure === "sign-in-required") {
              downloads.signInFailed = true;
            } else if (failure === "network") {
              downloads.networkFailed = true;
              downloads.networkFailuresInARow++;
            } else {
              // Google answered: the network is there.
              downloads.otherFailed = true;
              downloads.networkFailuresInARow = 0;
            }
            if (
              downloads.networkFailuresInARow >= MAX_NETWORK_FAILURES_IN_A_ROW
            ) {
              downloads.networkInterrupted = true;
            }
            if (
              failure === "sign-in-required" ||
              downloads.networkInterrupted
            ) {
              downloads.interrupted = true;
              library.stopImport();
            }
            throw error;
          }
        }
      };
    }
    try {
      const report = await library.importFrom({
        id: "google",
        async pick() {
          const pick = await run.pick();
          visit.pick = pick;
          return pick.outcome === "picked"
            ? pick.candidates.map(watched)
            : null;
        }
      });
      const { pick } = visit;
      if (pick?.outcome === "picked") {
        if (downloads.interrupted) {
          // Not the user's wish: the photos given up are failures too.
          report.failed += report.stopped;
          report.stopped = 0;
        }
        if (downloads.signInFailed) connected.value = false;
        // The cause is told for all the photos that failed: the network is
        // one only when it stopped the run, or when nothing else failed.
        // Failures of several kinds are told without a cause.
        const cause = downloads.signInFailed
          ? "sign-in-required"
          : downloads.networkFailed &&
              (downloads.networkInterrupted || !downloads.otherFailed)
            ? "network"
            : undefined;
        return {
          kind: "imported",
          report,
          ignored: pick.ignored,
          ...(cause && { downloadFailure: cause })
        };
      }
      return { kind: pick?.outcome === "timeout" ? "timeout" : "cancelled" };
    } catch (error) {
      const reason =
        error instanceof GooglePhotosError ? error.reason : "unknown";
      if (reason === "sign-in-required") connected.value = false;
      return { kind: "failed", reason };
    } finally {
      waiting = null;
      phase.value = "idle";
      // Not waited for: the photos are in, and a request that hangs on a
      // bad network must not hold back the outcome.
      void run.close();
    }
  }

  /** Stops waiting for the user's selection: nothing is imported. */
  function cancelWait(): void {
    waiting?.abort();
  }

  return {
    phase,
    connected,
    prepare,
    connect,
    disconnect,
    start,
    cancelWait
  };
});
