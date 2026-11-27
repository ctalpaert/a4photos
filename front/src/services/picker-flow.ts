import { App } from "@capacitor/app";
import { AppLauncher } from "@capacitor/app-launcher";
import { Browser } from "@capacitor/browser";
import { Capacitor } from "@capacitor/core";

import { GoogleAuthRequiredError } from "./google-auth";
import {
  durationMs,
  getSession,
  PhotosPickerError,
  type PickingSession
} from "./photos-picker";

const POLL_TIMEOUT_MS = 20_000;
const MAX_POLL_FAILURES = 6;

/** Errors that retrying cannot fix: reconnect needed, or Google refused the session. */
function isFatalPollError(error: unknown): boolean {
  if (error instanceof GoogleAuthRequiredError) return true;
  return (
    error instanceof PhotosPickerError &&
    error.status >= 400 &&
    error.status < 500 &&
    error.status !== 408 &&
    error.status !== 429
  );
}

export type PickerOutcome = "picked" | "cancelled" | "timeout";

/**
 * How the Google Photos picker page is opened on Android.
 * - `customTab`: in-app browser tab that the app can close afterwards.
 * - `external`: plain VIEW intent; Android may route it to the Google Photos app.
 */
export type OpenMode = "customTab" | "external";

/**
 * Google documents the `/autoclose` suffix for web tabs: the picker window
 * closes itself once the user is done.
 */
export function autoCloseUrl(pickerUri: string): string {
  const url = new URL(pickerUri);
  if (!url.pathname.endsWith("/autoclose")) {
    url.pathname = `${url.pathname.replace(/\/$/, "")}/autoclose`;
  }
  return url.toString();
}

/**
 * Web only. Browsers only allow a new window in direct response to a click,
 * so call this synchronously in the click handler, before any `await`,
 * and hand the window to `runPicker`.
 */
export function preopenWebWindow(): Window | null {
  return Capacitor.isNativePlatform()
    ? null
    : window.open("about:blank", "_blank");
}

export interface RunPickerOptions {
  session: PickingSession;
  mode: OpenMode;
  webWindow?: Window | null;
  /** Abort to stop waiting (user pressed "cancel" in the app). */
  signal?: AbortSignal;
  log?: (message: string) => void;
}

/**
 * Opens the picker and waits until the user has finished picking.
 *
 * There is no callback from Google: the only signal is `mediaItemsSet` on the
 * session, so it is polled at the interval Google asks for, and immediately
 * whenever the app comes back to the foreground.
 */
export async function runPicker(
  options: RunPickerOptions
): Promise<PickerOutcome> {
  const { session, mode, webWindow, signal } = options;
  const log = options.log ?? (() => undefined);
  const native = Capacitor.isNativePlatform();
  const url = autoCloseUrl(session.pickerUri);

  let wake: (() => void) | undefined;
  const handles = [
    await App.addListener("appStateChange", state => {
      log(`app ${state.isActive ? "active" : "inactive"}`);
      if (state.isActive) wake?.();
    })
  ];
  if (native) {
    handles.push(
      await Browser.addListener("browserFinished", () => {
        log("browserFinished");
        wake?.();
      })
    );
  }
  const onAbort = () => wake?.();
  signal?.addEventListener("abort", onAbort);

  try {
    if (!native) {
      if (webWindow) webWindow.location.href = url;
      else if (!window.open(url, "_blank")) throw new Error("popup_blocked");
    } else if (mode === "customTab") {
      await Browser.open({ url });
    } else {
      const { completed } = await AppLauncher.openUrl({ url });
      log(`AppLauncher.openUrl completed=${completed}`);
    }

    let pollInterval = durationMs(session.pollingConfig?.pollInterval, 5000);
    const deadline =
      Date.now() + durationMs(session.pollingConfig?.timeoutIn, 30 * 60_000);

    let failures = 0;

    while (Date.now() < deadline) {
      if (signal?.aborted) return "cancelled";
      await new Promise<void>(resolve => {
        const timer = setTimeout(resolve, pollInterval);
        wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      wake = undefined;
      if (signal?.aborted) return "cancelled";

      // The app is usually in the background here: one failed or stalled
      // request must not abandon a pick the user is still making.
      let current: PickingSession;
      const poll = new AbortController();
      const stopPoll = () => poll.abort();
      const pollTimer = setTimeout(stopPoll, POLL_TIMEOUT_MS);
      signal?.addEventListener("abort", stopPoll);
      try {
        current = await getSession(session.id, poll.signal);
        failures = 0;
      } catch (error) {
        if (signal?.aborted) return "cancelled";
        if (isFatalPollError(error) || ++failures >= MAX_POLL_FAILURES) {
          throw error;
        }
        log(`poll failed (${failures}), retrying: ${String(error)}`);
        continue;
      } finally {
        clearTimeout(pollTimer);
        signal?.removeEventListener("abort", stopPoll);
      }
      if (current.mediaItemsSet) return "picked";
      // Google may change the interval; a zero timeout means "stop polling".
      const config = current.pollingConfig;
      if (
        config?.timeoutIn !== undefined &&
        durationMs(config.timeoutIn, 1) === 0
      ) {
        return "timeout";
      }
      pollInterval = durationMs(config?.pollInterval, pollInterval);
    }
    return "timeout";
  } finally {
    signal?.removeEventListener("abort", onAbort);
    await Promise.all(handles.map(handle => handle.remove()));
    if (!native) webWindow?.close();
    // Only dismisses a Custom Tab; it cannot leave the Google Photos app.
    else if (mode === "customTab") await Browser.close().catch(() => undefined);
  }
}
