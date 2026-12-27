import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GoogleAuthRequiredError } from "./google-auth";
import { PhotosPickerError, type PickingSession } from "./photos-picker";
import {
  autoCloseUrl,
  closedTabIsReported,
  PopupBlockedError,
  preopenWebWindow,
  runPicker,
  type PickerOutcome
} from "./picker-flow";

type Listener = (event: { isActive: boolean }) => void;

/** The native side: the app's state, the in-app browser tab, the session. */
const native = vi.hoisted(() => ({
  isNative: true,
  listeners: new Map<string, (event: { isActive: boolean }) => void>(),
  removed: [] as string[],
  browserOpen: vi.fn<(options: { url: string }) => Promise<void>>(),
  browserClose: vi.fn<() => Promise<void>>(),
  getSession:
    vi.fn<(id: string, signal?: AbortSignal) => Promise<PickingSession>>()
}));

function listen(event: string, listener: Listener) {
  native.listeners.set(event, listener);
  return Promise.resolve({
    remove() {
      native.listeners.delete(event);
      native.removed.push(event);
      return Promise.resolve();
    }
  });
}

vi.mock("@capacitor/core", () => ({
  Capacitor: {
    isNativePlatform: () => native.isNative,
    getPlatform: () => (native.isNative ? "android" : "web")
  },
  registerPlugin: () => ({})
}));

vi.mock("@capacitor/app", () => ({ App: { addListener: listen } }));

vi.mock("@capacitor/browser", () => ({
  Browser: {
    addListener: listen,
    open: native.browserOpen,
    close: native.browserClose
  }
}));

vi.mock("./photos-picker", async importOriginal => ({
  ...(await importOriginal<typeof import("./photos-picker")>()),
  getSession: native.getSession
}));

const PICKER_URI = "https://photos.google.com/picker/session-1";

function session(config: PickingSession["pollingConfig"] = {}): PickingSession {
  return {
    id: "session-1",
    pickerUri: PICKER_URI,
    pollingConfig: { pollInterval: "5s", timeoutIn: "1800s", ...config }
  };
}

/** What a poll answers while the user has not chosen. */
function pending(config: PickingSession["pollingConfig"] = {}): PickingSession {
  return { ...session(config), mediaItemsSet: false };
}

const PICKED: PickingSession = {
  id: "session-1",
  pickerUri: PICKER_URI,
  mediaItemsSet: true
};

function emit(event: "appStateChange" | "browserFinished", isActive = true) {
  native.listeners.get(event)?.({ isActive });
}

/** Lets the flow run as far as it can without time passing. */
async function settle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
}

/** The outcome of a flow, or what it has not ended with yet. */
function track(flow: Promise<PickerOutcome>): { outcome: unknown } {
  const state: { outcome: unknown } = { outcome: "running" };
  flow.then(
    outcome => {
      state.outcome = outcome;
    },
    (error: unknown) => {
      state.outcome = error;
    }
  );
  return state;
}

beforeEach(() => {
  vi.useFakeTimers();
  native.isNative = true;
  native.listeners.clear();
  native.removed = [];
  native.browserOpen.mockReset().mockResolvedValue();
  native.browserClose.mockReset().mockResolvedValue();
  native.getSession.mockReset().mockResolvedValue(pending());
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("autoCloseUrl", () => {
  it("asks Google to close the picker once the user is done", () => {
    expect(autoCloseUrl(PICKER_URI)).toBe(`${PICKER_URI}/autoclose`);
    expect(autoCloseUrl(`${PICKER_URI}/`)).toBe(`${PICKER_URI}/autoclose`);
    expect(autoCloseUrl(`${PICKER_URI}?hl=fr`)).toBe(
      `${PICKER_URI}/autoclose?hl=fr`
    );
  });

  it("leaves alone a URL that asks for it already", () => {
    expect(autoCloseUrl(`${PICKER_URI}/autoclose`)).toBe(
      `${PICKER_URI}/autoclose`
    );
  });
});

describe("closedTabIsReported", () => {
  it("trusts the closing of the tab from Android 14 on", () => {
    expect(closedTabIsReported({ kind: "other", androidApiLevel: 34 })).toBe(
      true
    );
    expect(closedTabIsReported({ kind: "other", androidApiLevel: 37 })).toBe(
      true
    );
  });

  it("does not trust it before, where a minimised tab reports the same", () => {
    for (const androidApiLevel of [28, 33]) {
      expect(closedTabIsReported({ kind: "other", androidApiLevel })).toBe(
        false
      );
    }
  });

  it("does not trust it on an Android that did not give its version", () => {
    expect(closedTabIsReported({ kind: "other", androidApiLevel: null })).toBe(
      false
    );
  });

  it("does not trust it on ChromeOS, whatever its Android", () => {
    for (const androidApiLevel of [33, 34, 36, null]) {
      expect(closedTabIsReported({ kind: "chromeos", androidApiLevel })).toBe(
        false
      );
    }
  });
});

describe("runPicker in the app", () => {
  it("opens the picker in a browser tab of the app and tells when it is open", async () => {
    const onOpened = vi.fn();

    const flow = track(runPicker({ session: session(), onOpened }));
    await settle();

    expect(native.browserOpen).toHaveBeenCalledExactlyOnceWith({
      url: `${PICKER_URI}/autoclose`
    });
    expect(onOpened).toHaveBeenCalledOnce();
    expect(flow.outcome).toBe("running");
    expect(native.getSession).not.toHaveBeenCalled();
  });

  it("polls the session at Google's interval until the user has picked", async () => {
    native.getSession
      .mockResolvedValueOnce(pending())
      .mockResolvedValueOnce(pending())
      .mockResolvedValueOnce(PICKED);

    const flow = track(runPicker({ session: session() }));
    await vi.advanceTimersByTimeAsync(4999);
    expect(native.getSession).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(native.getSession).toHaveBeenCalledTimes(1);
    expect(native.getSession.mock.calls[0]?.[0]).toBe("session-1");
    await vi.advanceTimersByTimeAsync(5000);
    expect(flow.outcome).toBe("running");
    await vi.advanceTimersByTimeAsync(5000);

    expect(flow.outcome).toBe("picked");
    expect(native.getSession).toHaveBeenCalledTimes(3);
  });

  it("closes the tab and stops listening however it ends", async () => {
    native.getSession.mockResolvedValue(PICKED);

    const flow = track(runPicker({ session: session() }));
    await vi.advanceTimersByTimeAsync(5000);

    expect(flow.outcome).toBe("picked");
    expect(native.browserClose).toHaveBeenCalledOnce();
    expect(native.removed.toSorted()).toEqual([
      "appStateChange",
      "browserFinished"
    ]);
    expect(native.listeners.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("follows the interval Google asks for along the way", async () => {
    native.getSession
      .mockResolvedValueOnce(pending({ pollInterval: "2s" }))
      .mockResolvedValue(PICKED);

    const flow = track(
      runPicker({ session: session({ pollInterval: "10s" }) })
    );
    await vi.advanceTimersByTimeAsync(10_000);
    expect(native.getSession).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2000);

    expect(flow.outcome).toBe("picked");
  });

  it("polls every five seconds when the session does not say", async () => {
    native.getSession.mockResolvedValue(PICKED);
    const bare: PickingSession = { id: "session-1", pickerUri: PICKER_URI };

    const flow = track(runPicker({ session: bare }));
    await vi.advanceTimersByTimeAsync(4999);
    expect(flow.outcome).toBe("running");
    await vi.advanceTimersByTimeAsync(1);

    expect(flow.outcome).toBe("picked");
  });

  it("polls at once when the app comes back to the front", async () => {
    native.getSession.mockResolvedValue(PICKED);

    const flow = track(runPicker({ session: session() }));
    await vi.advanceTimersByTimeAsync(1000);
    emit("appStateChange", false);
    await settle();
    expect(native.getSession).not.toHaveBeenCalled();

    emit("appStateChange", true);
    await settle();

    expect(flow.outcome).toBe("picked");
  });

  it("polls again at once when the app came back while a poll was on its way", async () => {
    let answer: (session: PickingSession) => void = () => undefined;
    native.getSession
      .mockReturnValueOnce(
        new Promise(resolve => {
          answer = resolve;
        })
      )
      .mockResolvedValue(PICKED);

    const flow = track(runPicker({ session: session() }));
    await vi.advanceTimersByTimeAsync(5000);
    emit("appStateChange", false);
    emit("appStateChange", true);
    // Asked before the user was done: the answer is still "not yet".
    answer(pending());
    await settle();

    expect(native.getSession).toHaveBeenCalledTimes(2);
    expect(flow.outcome).toBe("picked");
  });

  it("does not take what came before the tab was open for a reason to poll", async () => {
    let opened: () => void = () => undefined;
    native.browserOpen.mockReturnValue(
      new Promise(resolve => {
        opened = resolve;
      })
    );

    const flow = track(runPicker({ session: session() }));
    await settle();
    emit("appStateChange", true);
    opened();
    await vi.advanceTimersByTimeAsync(4999);
    expect(native.getSession).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(native.getSession).toHaveBeenCalledOnce();
    expect(flow.outcome).toBe("running");
  });

  it("polls at once when the tab is closed, and finds the selection", async () => {
    native.getSession.mockResolvedValue(PICKED);

    const flow = track(
      runPicker({ session: session(), closedTabCancels: true })
    );
    await vi.advanceTimersByTimeAsync(1000);
    emit("browserFinished");
    await settle();

    expect(flow.outcome).toBe("picked");
    // Asked to close a tab that has just ended, the plugin may open it anew.
    expect(native.browserClose).not.toHaveBeenCalled();
  });

  it("does not close a tab that ended while a poll was on its way", async () => {
    let answer: (session: PickingSession) => void = () => undefined;
    native.getSession.mockReturnValueOnce(
      new Promise(resolve => {
        answer = resolve;
      })
    );

    const flow = track(runPicker({ session: session() }));
    await vi.advanceTimersByTimeAsync(5000);
    emit("browserFinished");
    answer(PICKED);
    await settle();

    expect(flow.outcome).toBe("picked");
    expect(native.browserClose).not.toHaveBeenCalled();
  });

  describe("when the tab is closed with nothing picked", () => {
    it("takes the user to have backed out after a second look", async () => {
      const flow = track(
        runPicker({ session: session(), closedTabCancels: true })
      );
      await vi.advanceTimersByTimeAsync(1000);
      emit("browserFinished");
      await settle();
      // One poll is not enough: the selection may show a moment later.
      expect(native.getSession).toHaveBeenCalledTimes(1);
      expect(flow.outcome).toBe("running");

      await vi.advanceTimersByTimeAsync(5000);

      expect(native.getSession).toHaveBeenCalledTimes(2);
      expect(flow.outcome).toBe("closed");
      expect(native.listeners.size).toBe(0);
      expect(native.browserClose).not.toHaveBeenCalled();
    });

    it("still finds a selection that shows at the second look", async () => {
      native.getSession
        .mockResolvedValueOnce(pending())
        .mockResolvedValueOnce(PICKED);

      const flow = track(
        runPicker({ session: session(), closedTabCancels: true })
      );
      await vi.advanceTimersByTimeAsync(1000);
      emit("browserFinished");
      await vi.advanceTimersByTimeAsync(5000);

      expect(flow.outcome).toBe("picked");
    });

    it("does not count the polls made while the tab was open", async () => {
      const flow = track(
        runPicker({ session: session(), closedTabCancels: true })
      );
      await vi.advanceTimersByTimeAsync(15_000);
      expect(native.getSession).toHaveBeenCalledTimes(3);
      expect(flow.outcome).toBe("running");

      emit("browserFinished");
      await settle();
      expect(flow.outcome).toBe("running");
      await vi.advanceTimersByTimeAsync(5000);

      expect(flow.outcome).toBe("closed");
      expect(native.getSession).toHaveBeenCalledTimes(5);
    });

    it("does not count a poll that was on its way when the tab closed", async () => {
      let answer: (session: PickingSession) => void = () => undefined;
      native.getSession.mockReturnValueOnce(
        new Promise(resolve => {
          answer = resolve;
        })
      );

      const flow = track(
        runPicker({ session: session(), closedTabCancels: true })
      );
      await vi.advanceTimersByTimeAsync(5000);
      emit("browserFinished");
      answer(pending());
      await settle();
      // The closing is looked into at once, with a poll of its own.
      expect(native.getSession).toHaveBeenCalledTimes(2);
      expect(flow.outcome).toBe("running");
      await vi.advanceTimersByTimeAsync(4999);
      expect(flow.outcome).toBe("running");

      await vi.advanceTimersByTimeAsync(1);

      expect(native.getSession).toHaveBeenCalledTimes(3);
      expect(flow.outcome).toBe("closed");
    });

    describe("on a phone, where the app comes back as the tab ends", () => {
      /**
       * The tab is closed one second into the wait; the app is back in
       * front while the poll made for it is on its way, which answers
       * "not yet". Ends with the poll made at once for the return answered.
       */
      async function closeTabThenComeBack(): Promise<{ outcome: unknown }> {
        let answer: (session: PickingSession) => void = () => undefined;
        native.getSession.mockReturnValueOnce(
          new Promise(resolve => {
            answer = resolve;
          })
        );

        const flow = track(
          runPicker({ session: session(), closedTabCancels: true })
        );
        await settle();
        emit("appStateChange", false);
        await vi.advanceTimersByTimeAsync(1000);
        emit("browserFinished");
        await settle();
        expect(native.getSession).toHaveBeenCalledTimes(1);
        emit("appStateChange", true);
        answer(pending());
        await settle();
        return flow;
      }

      it("does not take two polls made back to back for two looks", async () => {
        const flow = await closeTabThenComeBack();
        // The return of the app is looked into at once, as ever.
        expect(native.getSession).toHaveBeenCalledTimes(2);
        expect(flow.outcome).toBe("running");

        await vi.advanceTimersByTimeAsync(4999);
        expect(native.getSession).toHaveBeenCalledTimes(2);
        expect(flow.outcome).toBe("running");
        await vi.advanceTimersByTimeAsync(1);

        expect(native.getSession).toHaveBeenCalledTimes(3);
        expect(flow.outcome).toBe("closed");
        expect(native.browserClose).not.toHaveBeenCalled();
      });

      it("finds a selection that shows two seconds after the closing", async () => {
        const flow = await closeTabThenComeBack();
        await vi.advanceTimersByTimeAsync(2000);
        native.getSession.mockResolvedValue(PICKED);
        expect(flow.outcome).toBe("running");

        await vi.advanceTimersByTimeAsync(3000);

        expect(flow.outcome).toBe("picked");
        expect(native.getSession).toHaveBeenCalledTimes(3);
      });

      it("takes a poll that takes its time for a look all the same", async () => {
        // Each answer comes after 300 ms, as on a real network.
        native.getSession.mockImplementation(
          () =>
            new Promise(resolve => {
              setTimeout(() => resolve(pending()), 300);
            })
        );

        const flow = track(
          runPicker({ session: session(), closedTabCancels: true })
        );
        await vi.advanceTimersByTimeAsync(1000);
        emit("browserFinished");
        await vi.advanceTimersByTimeAsync(50);
        emit("appStateChange", true);
        // Polls at the closing and 300 ms later, then one interval later.
        await vi.advanceTimersByTimeAsync(5549);
        expect(native.getSession).toHaveBeenCalledTimes(2);
        expect(flow.outcome).toBe("running");
        await vi.advanceTimersByTimeAsync(1);
        expect(native.getSession).toHaveBeenCalledTimes(3);
        await vi.advanceTimersByTimeAsync(300);

        expect(flow.outcome).toBe("closed");
      });
    });

    it("looks again at Google's pace when it is faster, and still waits", async () => {
      native.getSession.mockResolvedValue(pending({ pollInterval: "2s" }));

      const flow = track(
        runPicker({
          session: session({ pollInterval: "2s" }),
          closedTabCancels: true
        })
      );
      await vi.advanceTimersByTimeAsync(1000);
      emit("browserFinished");
      // Polls at the closing, then two and four seconds later: too soon.
      await vi.advanceTimersByTimeAsync(5999);
      expect(native.getSession).toHaveBeenCalledTimes(3);
      expect(flow.outcome).toBe("running");
      await vi.advanceTimersByTimeAsync(1);

      expect(native.getSession).toHaveBeenCalledTimes(4);
      expect(flow.outcome).toBe("closed");
    });

    it("does not count a poll that failed", async () => {
      native.getSession
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValue(pending());

      const flow = track(
        runPicker({ session: session(), closedTabCancels: true })
      );
      await vi.advanceTimersByTimeAsync(1000);
      emit("browserFinished");
      await vi.advanceTimersByTimeAsync(5000);
      expect(native.getSession).toHaveBeenCalledTimes(2);
      expect(flow.outcome).toBe("running");

      await vi.advanceTimersByTimeAsync(5000);

      expect(flow.outcome).toBe("closed");
    });

    it("keeps waiting where the closing of the tab is not to be trusted", async () => {
      const flow = track(runPicker({ session: session() }));
      await vi.advanceTimersByTimeAsync(1000);
      emit("browserFinished");
      await vi.advanceTimersByTimeAsync(60_000);

      expect(flow.outcome).toBe("running");
      // It still looks at once: the selection may be there.
      expect(native.getSession).toHaveBeenCalledTimes(13);
    });
  });

  describe("when the app stops waiting", () => {
    it("ends as cancelled, at once", async () => {
      const controller = new AbortController();

      const flow = track(
        runPicker({ session: session(), signal: controller.signal })
      );
      await vi.advanceTimersByTimeAsync(1000);
      controller.abort();
      await settle();

      expect(flow.outcome).toBe("cancelled");
      expect(native.getSession).not.toHaveBeenCalled();
      expect(native.browserClose).toHaveBeenCalledOnce();
      expect(vi.getTimerCount()).toBe(0);
    });

    it("ends at once even while a poll hangs", async () => {
      const controller = new AbortController();
      native.getSession.mockReturnValue(new Promise(() => undefined));

      const flow = track(
        runPicker({ session: session(), signal: controller.signal })
      );
      await vi.advanceTimersByTimeAsync(5000);
      expect(native.getSession).toHaveBeenCalledOnce();
      controller.abort();
      await settle();

      expect(flow.outcome).toBe("cancelled");
      expect(native.getSession.mock.calls[0]?.[1]?.aborted).toBe(true);
    });

    it("does not even open the tab for a signal that has aborted already", async () => {
      const controller = new AbortController();
      controller.abort();
      const onOpened = vi.fn<() => void>();

      const flow = track(
        runPicker({ session: session(), signal: controller.signal, onOpened })
      );
      await settle();

      expect(flow.outcome).toBe("cancelled");
      expect(native.browserOpen).not.toHaveBeenCalled();
      expect(onOpened).not.toHaveBeenCalled();
      expect(native.getSession).not.toHaveBeenCalled();
      expect(native.removed.toSorted()).toEqual([
        "appStateChange",
        "browserFinished"
      ]);
    });
  });

  describe("when the user never chooses", () => {
    it("gives up at the end of Google's time limit", async () => {
      const flow = track(runPicker({ session: session({ timeoutIn: "12s" }) }));
      await vi.advanceTimersByTimeAsync(10_000);
      expect(flow.outcome).toBe("running");
      await vi.advanceTimersByTimeAsync(5000);

      expect(flow.outcome).toBe("timeout");
      expect(native.browserClose).toHaveBeenCalledOnce();
    });

    it("gives up when Google says to stop polling", async () => {
      native.getSession.mockResolvedValue(pending({ timeoutIn: "0s" }));

      const flow = track(runPicker({ session: session() }));
      await vi.advanceTimersByTimeAsync(5000);

      expect(flow.outcome).toBe("timeout");
    });

    it("waits half an hour when the session gives no limit", async () => {
      const bare: PickingSession = { id: "session-1", pickerUri: PICKER_URI };

      const flow = track(runPicker({ session: bare }));
      await vi.advanceTimersByTimeAsync(30 * 60_000 - 5000);
      expect(flow.outcome).toBe("running");
      await vi.advanceTimersByTimeAsync(5000);

      expect(flow.outcome).toBe("timeout");
    });
  });

  describe("when a poll fails", () => {
    it("goes on after a failure that may pass", async () => {
      native.getSession
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockRejectedValueOnce(
          new PhotosPickerError(503, "UNAVAILABLE", "down")
        )
        .mockRejectedValueOnce(new PhotosPickerError(429, undefined, "slow"))
        .mockResolvedValue(PICKED);

      const flow = track(runPicker({ session: session() }));
      await vi.advanceTimersByTimeAsync(20_000);

      expect(flow.outcome).toBe("picked");
    });

    it("gives up after six failures in a row", async () => {
      const failure = new TypeError("Failed to fetch");
      native.getSession.mockRejectedValue(failure);

      const flow = track(runPicker({ session: session() }));
      await vi.advanceTimersByTimeAsync(25_000);
      expect(flow.outcome).toBe("running");
      await vi.advanceTimersByTimeAsync(5000);

      expect(flow.outcome).toBe(failure);
      expect(native.getSession).toHaveBeenCalledTimes(6);
      expect(native.browserClose).toHaveBeenCalledOnce();
      expect(native.listeners.size).toBe(0);
    });

    describe("while the app is behind the picker", () => {
      const failure = new TypeError("Failed to fetch");

      it("does not hold the failures against the connection", async () => {
        native.getSession.mockRejectedValue(failure);

        const flow = track(runPicker({ session: session() }));
        await vi.advanceTimersByTimeAsync(1000);
        emit("appStateChange", false);
        await vi.advanceTimersByTimeAsync(5 * 60_000);

        // It goes on asking: where the network is allowed, that is how a
        // selection is noticed.
        expect(native.getSession).toHaveBeenCalledTimes(60);
        expect(flow.outcome).toBe("running");
        expect(native.browserClose).not.toHaveBeenCalled();
      });

      it("finds the selection as soon as the app is back", async () => {
        native.getSession.mockRejectedValue(failure);

        const flow = track(runPicker({ session: session() }));
        await vi.advanceTimersByTimeAsync(1000);
        emit("appStateChange", false);
        await vi.advanceTimersByTimeAsync(60_000);
        native.getSession.mockResolvedValue(PICKED);
        emit("appStateChange", true);
        await settle();

        expect(flow.outcome).toBe("picked");
      });

      it("forgets the failures of before when the app is back", async () => {
        native.getSession.mockRejectedValue(failure);

        const flow = track(runPicker({ session: session() }));
        // Four failures in front, then many behind the tab.
        await vi.advanceTimersByTimeAsync(20_000);
        emit("appStateChange", false);
        await vi.advanceTimersByTimeAsync(60_000);
        expect(native.getSession).toHaveBeenCalledTimes(16);

        // Back in front: the poll made at once is the first of six.
        emit("appStateChange", true);
        await settle();
        expect(native.getSession).toHaveBeenCalledTimes(17);
        await vi.advanceTimersByTimeAsync(20_000);
        expect(native.getSession).toHaveBeenCalledTimes(21);
        expect(flow.outcome).toBe("running");

        await vi.advanceTimersByTimeAsync(5000);

        expect(flow.outcome).toBe(failure);
        expect(native.getSession).toHaveBeenCalledTimes(22);
      });

      it("counts a poll that fails once the app is back, whenever it was sent", async () => {
        let fail: (error: Error) => void = () => undefined;
        native.getSession
          .mockReturnValueOnce(
            new Promise((_resolve, reject) => {
              fail = reject;
            })
          )
          .mockRejectedValue(failure);

        const flow = track(runPicker({ session: session() }));
        emit("appStateChange", false);
        await vi.advanceTimersByTimeAsync(5000);
        emit("appStateChange", true);
        fail(failure);
        // That one, the one made at once for the return, and four more.
        await vi.advanceTimersByTimeAsync(15_000);
        expect(flow.outcome).toBe("running");

        await vi.advanceTimersByTimeAsync(5000);

        expect(flow.outcome).toBe(failure);
        expect(native.getSession).toHaveBeenCalledTimes(6);
      });

      it("still gives up at once on what retrying cannot fix", async () => {
        const gone = new PhotosPickerError(404, "NOT_FOUND", "gone");
        native.getSession.mockRejectedValue(gone);

        const flow = track(runPicker({ session: session() }));
        emit("appStateChange", false);
        await vi.advanceTimersByTimeAsync(5000);

        expect(flow.outcome).toBe(gone);
        expect(native.getSession).toHaveBeenCalledOnce();
      });

      it("still gives up at the end of Google's time limit", async () => {
        native.getSession.mockRejectedValue(failure);

        const flow = track(
          runPicker({ session: session({ timeoutIn: "60s" }) })
        );
        emit("appStateChange", false);
        await vi.advanceTimersByTimeAsync(55_000);
        expect(flow.outcome).toBe("running");
        await vi.advanceTimersByTimeAsync(5000);

        expect(flow.outcome).toBe("timeout");
      });
    });

    it("starts counting again after a poll that worked", async () => {
      const failure = new TypeError("Failed to fetch");
      for (let round = 0; round < 2; round++) {
        for (let failed = 0; failed < 5; failed++) {
          native.getSession.mockRejectedValueOnce(failure);
        }
        native.getSession.mockResolvedValueOnce(pending());
      }
      native.getSession.mockResolvedValue(PICKED);

      const flow = track(runPicker({ session: session() }));
      await vi.advanceTimersByTimeAsync(13 * 5000);

      expect(flow.outcome).toBe("picked");
    });

    it.each([
      ["the session is gone", new PhotosPickerError(404, "NOT_FOUND", "gone")],
      ["the access was taken back", new GoogleAuthRequiredError()]
    ])("gives up at once when %s", async (_name, failure) => {
      native.getSession.mockRejectedValue(failure);

      const flow = track(runPicker({ session: session() }));
      await vi.advanceTimersByTimeAsync(5000);

      expect(flow.outcome).toBe(failure);
      expect(native.getSession).toHaveBeenCalledOnce();
    });

    it("gives up a poll that stalls, and polls again", async () => {
      native.getSession
        .mockReturnValueOnce(new Promise(() => undefined))
        .mockResolvedValue(PICKED);

      const flow = track(runPicker({ session: session() }));
      await vi.advanceTimersByTimeAsync(5000);
      await vi.advanceTimersByTimeAsync(19_999);
      expect(native.getSession).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(native.getSession.mock.calls[0]?.[1]?.aborted).toBe(true);
      await vi.advanceTimersByTimeAsync(5000);

      expect(flow.outcome).toBe("picked");
    });
  });

  it("fails when the tab cannot be opened, and cleans up", async () => {
    const failure = new Error("Unable to display URL");
    native.browserOpen.mockRejectedValue(failure);
    const onOpened = vi.fn();

    const flow = track(runPicker({ session: session(), onOpened }));
    await settle();

    expect(flow.outcome).toBe(failure);
    expect(onOpened).not.toHaveBeenCalled();
    expect(native.listeners.size).toBe(0);
  });
});

describe("runPicker in a browser", () => {
  interface FakeWindow {
    location: { href: string };
    close: ReturnType<typeof vi.fn<() => void>>;
  }

  let opened: FakeWindow[];
  let blocked: boolean;

  function fakeWindow(href: string): FakeWindow {
    return { location: { href }, close: vi.fn() };
  }

  beforeEach(() => {
    native.isNative = false;
    opened = [];
    blocked = false;
    vi.stubGlobal("window", {
      open(url: string) {
        if (blocked) return null;
        const created = fakeWindow(url);
        opened.push(created);
        return created;
      }
    });
  });

  it("opens a window in the click, before the picker address is known", () => {
    const preopened = preopenWebWindow();

    expect(preopened).toBe(opened[0]);
    expect(opened[0]?.location.href).toBe("about:blank");

    blocked = true;
    expect(preopenWebWindow()).toBeNull();
  });

  it("opens no window ahead in the app", () => {
    native.isNative = true;

    expect(preopenWebWindow()).toBeNull();
    expect(opened).toEqual([]);
  });

  it("shows the picker in the window opened ahead, and closes it at the end", async () => {
    native.getSession.mockResolvedValue(PICKED);
    const preopened = fakeWindow("about:blank");
    const onOpened = vi.fn();

    const flow = track(
      runPicker({
        session: session(),
        webWindow: preopened as unknown as Window,
        onOpened
      })
    );
    await settle();
    expect(preopened.location.href).toBe(`${PICKER_URI}/autoclose`);
    expect(onOpened).toHaveBeenCalledOnce();
    expect(preopened.close).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5000);

    expect(flow.outcome).toBe("picked");
    expect(preopened.close).toHaveBeenCalledOnce();
    expect(opened).toEqual([]);
    expect(native.browserOpen).not.toHaveBeenCalled();
    expect(native.browserClose).not.toHaveBeenCalled();
    // No tab of the app's to listen to.
    expect(native.removed).toEqual(["appStateChange"]);
  });

  it("opens a window itself when none was opened ahead", async () => {
    const flow = track(runPicker({ session: session() }));
    await settle();

    expect(opened.map(created => created.location.href)).toEqual([
      `${PICKER_URI}/autoclose`
    ]);
    expect(flow.outcome).toBe("running");
  });

  it("says so when the browser blocks the window", async () => {
    blocked = true;

    const flow = track(runPicker({ session: session() }));
    await settle();

    expect(flow.outcome).toBeInstanceOf(PopupBlockedError);
    expect(native.getSession).not.toHaveBeenCalled();
    expect(native.listeners.size).toBe(0);
  });

  it("polls at once when the page of the app is shown again", async () => {
    native.getSession.mockResolvedValue(PICKED);

    const flow = track(
      runPicker({
        session: session(),
        webWindow: fakeWindow("about:blank") as unknown as Window
      })
    );
    await vi.advanceTimersByTimeAsync(1000);
    emit("appStateChange", true);
    await settle();

    expect(flow.outcome).toBe("picked");
  });
});
