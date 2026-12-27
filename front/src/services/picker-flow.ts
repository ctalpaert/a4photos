import { App } from "@capacitor/app";
import { Browser } from "@capacitor/browser";
import { Capacitor } from "@capacitor/core";

import { withTimeout } from "./abort";
import type { DeviceInfo } from "./device-kind";
import { GoogleAuthRequiredError } from "./google-auth";
import {
  durationMs,
  getSession,
  PhotosPickerError,
  type PickingSession
} from "./photos-picker";

const POLL_TIMEOUT_MS = 20_000;
const MAX_POLL_FAILURES = 6;
/** What Google's sessions ask for today, used when a session does not say. */
const DEFAULT_POLL_INTERVAL_MS = 5000;
const DEFAULT_TIMEOUT_MS = 30 * 60_000;
/**
 * How many looks at the session, after the picker tab was closed, must show
 * no selection before the user is taken to have backed out. More than one:
 * the session may show a selection a moment after the tab that made it is
 * gone.
 */
const CLOSED_TAB_LOOKS = 2;
/**
 * The least time between two of these looks. The closing of the tab comes
 * with more than one reason to poll at once (the end of the tab, then the
 * app back in front): polls made back to back are one look, and give the
 * session no time to show anything.
 */
const CLOSED_TAB_LOOK_SPACING_MS = 5000;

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

/**
 * How the wait for the user's selection ended:
 * - `picked`: the session holds the selection;
 * - `cancelled`: the app stopped waiting (its own "cancel" control);
 * - `closed`: the user closed the picker tab without choosing;
 * - `timeout`: Google's time limit for the session ran out.
 */
export type PickerOutcome = "picked" | "cancelled" | "closed" | "timeout";

/** Web: the browser did not let the picker window open. */
export class PopupBlockedError extends Error {
  constructor() {
    super("popup_blocked");
    this.name = "PopupBlockedError";
  }
}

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

/**
 * The first Android (14) on which the browser tab of the app only reports
 * its end once it has ended. Before it, @capacitor/browser also reports a
 * tab the user has merely minimised to a floating window, where the picker
 * lives on, and cannot tell the one from the other.
 */
const CLOSED_TAB_REPORTED_FROM_API = 34;

/**
 * Whether this device reports the closing of the picker tab when it
 * happens, and not before: what `closedTabCancels` asks for. Not ChromeOS,
 * which shows the picker in a window of its own and is not known to report
 * its closing reliably; not an Android that did not give its version.
 */
export function closedTabIsReported(device: DeviceInfo): boolean {
  return (
    device.kind !== "chromeos" &&
    device.androidApiLevel !== null &&
    device.androidApiLevel >= CLOSED_TAB_REPORTED_FROM_API
  );
}

export interface RunPickerOptions {
  session: PickingSession;
  webWindow?: Window | null;
  /** Abort to stop waiting (user pressed "cancel" in the app). */
  signal?: AbortSignal;
  /**
   * Whether the picker tab closing with nothing picked means the user backed
   * out. Only where the tab is known to report its end when it is closed,
   * and not before: taken on trust elsewhere, it would end a selection the
   * user is still making.
   */
  closedTabCancels?: boolean;
  /** Called once the picker page is open: the wait starts. */
  onOpened?: () => void;
}

/**
 * Opens the picker in an in-app browser tab (a window of its own on the
 * web) and waits until the user has finished picking.
 *
 * There is no callback from Google: the only signal is `mediaItemsSet` on the
 * session, so it is polled at the interval Google asks for, and immediately
 * whenever the app comes back to the foreground or the tab is closed.
 */
export async function runPicker(
  options: RunPickerOptions
): Promise<PickerOutcome> {
  const { session, webWindow, signal } = options;
  const native = Capacitor.isNativePlatform();
  const url = autoCloseUrl(session.pickerUri);

  let wake: (() => void) | undefined;
  // A reason to poll at once that came while a poll was on its way: the
  // next one must not wait for its turn.
  let wakePending = false;
  const pollNow = (): void => {
    if (wake) wake();
    else wakePending = true;
  };
  let tabClosed = false;
  // Whether the app is in front, as far as it is told. Behind the picker
  // tab of a phone the system may refuse the app the network (Android 15,
  // Battery Saver, Data Saver): a poll that fails there says nothing about
  // the connection, and must not end a selection the user is still making.
  // ChromeOS reports no change of state while the picker is in front: there
  // the app stays "in front", and the polling alone tells that the user is
  // done.
  let active = true;
  let failures = 0;
  const handles = [
    await App.addListener("appStateChange", state => {
      active = state.isActive;
      if (!active) return;
      // The failures counted so far may be from behind the tab.
      failures = 0;
      pollNow();
    })
  ];
  if (native) {
    handles.push(
      await Browser.addListener("browserFinished", () => {
        tabClosed = true;
        pollNow();
      })
    );
  }
  const onAbort = (): void => pollNow();
  signal?.addEventListener("abort", onAbort);

  try {
    // Given up while the session was being opened: no tab to flash by.
    if (signal?.aborted) return "cancelled";
    if (native) await Browser.open({ url });
    else if (webWindow) webWindow.location.href = url;
    else if (!window.open(url, "_blank")) throw new PopupBlockedError();
    options.onOpened?.();
    // The wait starts here: nothing that came before is a reason to poll.
    wakePending = false;

    let pollInterval = durationMs(
      session.pollingConfig?.pollInterval,
      DEFAULT_POLL_INTERVAL_MS
    );
    const deadline =
      Date.now() +
      durationMs(session.pollingConfig?.timeoutIn, DEFAULT_TIMEOUT_MS);

    let looksSinceClosed = 0;
    let lastLookAt = 0;

    while (Date.now() < deadline) {
      if (signal?.aborted) return "cancelled";
      if (!wakePending) {
        await new Promise<void>(resolve => {
          const timer = setTimeout(resolve, pollInterval);
          wake = () => {
            clearTimeout(timer);
            resolve();
          };
        });
        wake = undefined;
      }
      wakePending = false;
      if (signal?.aborted) return "cancelled";

      // One failed or stalled request must not abandon a pick the user is
      // still making. Polling goes on behind the tab all the same: where
      // the network is allowed, it is the only way to notice a selection
      // made in a tab that does not close itself.
      let current: PickingSession;
      const closedBefore = tabClosed;
      const startedAt = Date.now();
      try {
        current = await withTimeout(
          limit => getSession(session.id, limit),
          POLL_TIMEOUT_MS,
          signal
        );
        failures = 0;
      } catch (error) {
        if (signal?.aborted) return "cancelled";
        if (isFatalPollError(error)) throw error;
        // Only the failures met with the app in front are held against the
        // connection; Google's time limit still ends the wait.
        if (active && ++failures >= MAX_POLL_FAILURES) throw error;
        continue;
      }
      if (current.mediaItemsSet) return "picked";
      if (
        options.closedTabCancels === true &&
        closedBefore &&
        (looksSinceClosed === 0 ||
          startedAt - lastLookAt >= CLOSED_TAB_LOOK_SPACING_MS)
      ) {
        lastLookAt = startedAt;
        if (++looksSinceClosed >= CLOSED_TAB_LOOKS) return "closed";
      }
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
    // Dismisses the tab when the user left it open: the app is in front
    // again. Not a tab that has reported its end: the plugin still holds it
    // for a moment, and asked to close it then, it opens the picker anew.
    else if (!tabClosed) await Browser.close().catch(() => undefined);
  }
}
