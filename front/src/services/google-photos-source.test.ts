import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  GoogleAuthError,
  GoogleAuthRequiredError,
  GoogleUnreachableError
} from "./google-auth";
import { abortError, timeoutError } from "./abort";
import {
  downloadFailure,
  GooglePhotosError,
  googlePhotosFailure,
  openGooglePhotos,
  type GooglePhotosPick,
  type GooglePhotosStep
} from "./google-photos-source";
import {
  ImageDownloadError,
  NotAnImageError,
  SlowDownloadError
} from "./image-download";
import {
  PhotosPickerError,
  type PickedMediaItem,
  type PickingSession
} from "./photos-picker";
import {
  PopupBlockedError,
  type PickerOutcome,
  type RunPickerOptions
} from "./picker-flow";

/** Google, replaced for the tests: the sign-in, the picker, the downloads. */
const google = vi.hoisted(() => ({
  ownWindow: false,
  getAccessToken: vi.fn<(interactive: boolean) => Promise<string>>(),
  invalidateToken: vi.fn<(token: string) => Promise<void>>(),
  createSession: vi.fn<(maxItemCount?: number) => Promise<PickingSession>>(),
  listPickedItems: vi.fn<(sessionId: string) => Promise<PickedMediaItem[]>>(),
  deleteSession: vi.fn<(id: string) => Promise<void>>(),
  runPicker: vi.fn<(options: RunPickerOptions) => Promise<PickerOutcome>>(),
  downloadImage:
    vi.fn<(url: string, token: string, signal?: AbortSignal) => Promise<Blob>>()
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: { getPlatform: () => "android", isNativePlatform: () => true },
  CapacitorHttp: {},
  registerPlugin: () => ({})
}));
vi.mock("@capacitor/app", () => ({ App: {} }));
vi.mock("@capacitor/browser", () => ({ Browser: {} }));

vi.mock("./google-auth", async importOriginal => ({
  ...(await importOriginal<typeof import("./google-auth")>()),
  connectOpensWindow: () => google.ownWindow,
  getAccessToken: google.getAccessToken,
  invalidateToken: google.invalidateToken
}));

vi.mock("./photos-picker", async importOriginal => ({
  ...(await importOriginal<typeof import("./photos-picker")>()),
  createSession: google.createSession,
  listPickedItems: google.listPickedItems,
  deleteSession: google.deleteSession
}));

vi.mock("./picker-flow", async importOriginal => ({
  ...(await importOriginal<typeof import("./picker-flow")>()),
  runPicker: google.runPicker
}));

vi.mock("./image-download", async importOriginal => ({
  ...(await importOriginal<typeof import("./image-download")>()),
  downloadImage: google.downloadImage
}));

const SESSION: PickingSession = {
  id: "session-1",
  pickerUri: "https://photos.google.com/picker/session-1",
  pollingConfig: { pollInterval: "5s", timeoutIn: "1800s" }
};

function photo(id: string, filename = `${id}.jpg`): PickedMediaItem {
  return {
    id,
    type: "PHOTO",
    mediaFile: {
      baseUrl: `https://lh3.googleusercontent.com/p/${id}`,
      mimeType: "image/jpeg",
      filename
    }
  };
}

function video(id: string): PickedMediaItem {
  return {
    id,
    type: "VIDEO",
    mediaFile: {
      baseUrl: `https://lh3.googleusercontent.com/p/${id}`,
      mimeType: "video/mp4",
      filename: `${id}.mp4`
    }
  };
}

let steps: GooglePhotosStep[];
let stopWaiting: AbortController;

function open(
  options: {
    maxCount?: number;
    webWindow?: Window | null;
    closedTabCancels?: boolean;
  } = {}
) {
  return openGooglePhotos({
    maxCount: options.maxCount ?? 10,
    webWindow: options.webWindow ?? null,
    signal: stopWaiting.signal,
    closedTabCancels: options.closedTabCancels ?? true,
    onStep: step => steps.push(step)
  });
}

function candidatesOf(pick: GooglePhotosPick) {
  if (pick.outcome !== "picked") throw new Error(`not picked: ${pick.outcome}`);
  return pick.candidates;
}

beforeEach(() => {
  steps = [];
  stopWaiting = new AbortController();
  google.ownWindow = false;
  let tokens = 0;
  google.getAccessToken
    .mockReset()
    .mockImplementation(() => Promise.resolve(`token-${++tokens}`));
  google.invalidateToken.mockReset().mockResolvedValue();
  google.createSession.mockReset().mockResolvedValue(SESSION);
  google.listPickedItems.mockReset().mockResolvedValue([]);
  google.deleteSession.mockReset().mockResolvedValue();
  google.runPicker.mockReset().mockImplementation(options => {
    options.onOpened?.();
    return Promise.resolve("picked");
  });
  google.downloadImage
    .mockReset()
    .mockImplementation(url => Promise.resolve(new Blob([`bytes of ${url}`])));
});

describe("googlePhotosFailure", () => {
  it.each([
    [
      "the access has to be given again",
      new GoogleAuthRequiredError(),
      "sign-in-required"
    ],
    [
      "the user backed out of the sign-in",
      new GoogleAuthError("cancelled", "x"),
      "sign-in-cancelled"
    ],
    [
      "the sign-in window was blocked",
      new GoogleAuthError("popup-blocked", "x"),
      "popup-blocked"
    ],
    [
      "the sign-in got no network",
      new GoogleAuthError("network", "x"),
      "network"
    ],
    [
      "the sign-in failed",
      new GoogleAuthError("failed", "x"),
      "sign-in-failed"
    ],
    ["the picker window was blocked", new PopupBlockedError(), "popup-blocked"],
    [
      "Google could not be reached",
      new GoogleUnreachableError(new TypeError("Failed to fetch")),
      "network"
    ],
    [
      "the answer was not Google's",
      new PhotosPickerError(0, undefined, "html"),
      "network"
    ],
    [
      "a renewed token is still refused",
      new PhotosPickerError(401, "UNAUTHENTICATED", "x"),
      "sign-in-required"
    ],
    [
      "Google is down",
      new PhotosPickerError(503, "UNAVAILABLE", "x"),
      "unknown"
    ],
    [
      "the scope is missing",
      new PhotosPickerError(403, "PERMISSION_DENIED", "x"),
      "unknown"
    ],
    [
      // Six polls of the picker that got no answer in time.
      "Google stopped answering",
      timeoutError(),
      "network"
    ],
    ["anything else happened", new Error("boom"), "unknown"],
    ["something that is no error was thrown", "boom", "unknown"]
  ] as const)("when %s", (_name, error, reason) => {
    expect(googlePhotosFailure(error)).toBe(reason);
    expect(googlePhotosFailure(error, true)).toBe(reason);
  });

  it("reads Google's refusal of a session for what it means there only", () => {
    const noLibrary = new PhotosPickerError(400, "FAILED_PRECONDITION", "x");
    const tooMany = new PhotosPickerError(429, "RESOURCE_EXHAUSTED", "x");

    expect(googlePhotosFailure(noLibrary, true)).toBe("no-google-photos");
    expect(googlePhotosFailure(tooMany, true)).toBe("too-many-sessions");
    // Elsewhere: a selection not made yet, a quota.
    expect(googlePhotosFailure(noLibrary)).toBe("unknown");
    expect(googlePhotosFailure(tooMany)).toBe("unknown");
  });

  it("takes a session that is no longer there for one that expired", () => {
    const gone = new PhotosPickerError(404, "NOT_FOUND", "x");

    expect(googlePhotosFailure(gone)).toBe("session-expired");
    // No session exists yet when one is asked for: something else is wrong.
    expect(googlePhotosFailure(gone, true)).toBe("unknown");
  });
});

describe("downloadFailure", () => {
  it.each([
    [
      "the access has to be given again",
      new GoogleAuthRequiredError(),
      "sign-in-required"
    ],
    [
      "a renewed token is still refused",
      new ImageDownloadError(401),
      "sign-in-required"
    ],
    ["the photo is no longer there", new ImageDownloadError(404), "other"],
    ["the photo is refused", new ImageDownloadError(403), "other"],
    ["Google is down", new ImageDownloadError(503), "other"],
    ["the answer is not an image", new NotAnImageError("text/html"), "other"],
    [
      "the token could not be asked for",
      new GoogleAuthError("network", "x"),
      "network"
    ],
    [
      "Google could not be reached",
      new GoogleUnreachableError(new TypeError("Failed to fetch")),
      "network"
    ],
    ["the download took too long", timeoutError(), "network"],
    ["the image came too slowly", new SlowDownloadError(), "other"],
    [
      "the device gave no token, the network being there",
      new GoogleAuthError("failed", "x"),
      "other"
    ],
    ["fetch failed", new TypeError("Failed to fetch"), "network"],
    [
      "the native bridge failed",
      new Error("Unable to resolve host"),
      "network"
    ],
    ["something that is no error was thrown", "boom", "network"],
    // Not sorted apart here: the caller sets a stopped download aside.
    ["the download was given up", abortError(), "network"]
  ] as const)("when %s", (_name, error, failure) => {
    expect(downloadFailure(error)).toBe(failure);
  });
});

describe("a visit to the picker", () => {
  it("connects, opens a session for the room there is, and waits", async () => {
    google.runPicker.mockImplementation(options => {
      expect(steps).toEqual(["connecting", "opening"]);
      options.onOpened?.();
      expect(steps).toEqual(["connecting", "opening", "waiting"]);
      return Promise.resolve("picked");
    });
    const run = open({ maxCount: 42, closedTabCancels: false });

    await run.pick();

    // In the app the consent is a screen of the system: asked on the way.
    expect(google.getAccessToken).toHaveBeenCalledExactlyOnceWith(true);
    expect(google.createSession).toHaveBeenCalledExactlyOnceWith(42);
    expect(google.runPicker).toHaveBeenCalledExactlyOnceWith({
      session: SESSION,
      webWindow: null,
      signal: stopWaiting.signal,
      closedTabCancels: false,
      onOpened: expect.any(Function)
    });
    expect(steps).toEqual(["connecting", "opening", "waiting", "listing"]);
  });

  it("opens no Google window of its own in a browser", async () => {
    google.ownWindow = true;
    const webWindow = { close: vi.fn() } as unknown as Window;

    await open({ webWindow }).pick();

    expect(google.getAccessToken).toHaveBeenCalledExactlyOnceWith(false);
    expect(google.runPicker.mock.calls[0]?.[0].webWindow).toBe(webWindow);
  });

  it("gives the photos picked, each with its name and identifier", async () => {
    google.listPickedItems.mockResolvedValue([
      photo("id-1", "IMG_0001.jpg"),
      photo("id-2", "IMG_0002.heic")
    ]);

    const pick = await open().pick();

    expect(google.listPickedItems).toHaveBeenCalledExactlyOnceWith("session-1");
    expect(pick).toMatchObject({ outcome: "picked", ignored: 0 });
    expect(
      candidatesOf(pick).map(({ name, sourceId }) => ({ name, sourceId }))
    ).toEqual([
      { name: "IMG_0001.jpg", sourceId: "id-1" },
      { name: "IMG_0002.heic", sourceId: "id-2" }
    ]);
    // Nothing is downloaded until a photo is asked for.
    expect(google.downloadImage).not.toHaveBeenCalled();
  });

  it("leaves out what is not a photo, and counts it", async () => {
    google.listPickedItems.mockResolvedValue([
      video("v-1"),
      photo("id-1"),
      video("v-2"),
      photo("id-2")
    ]);

    const pick = await open().pick();

    expect(pick).toMatchObject({ outcome: "picked", ignored: 2 });
    expect(candidatesOf(pick).map(candidate => candidate.sourceId)).toEqual([
      "id-1",
      "id-2"
    ]);
  });

  it("gives no photo for a selection of videos only", async () => {
    google.listPickedItems.mockResolvedValue([video("v-1")]);

    expect(await open().pick()).toEqual({
      outcome: "picked",
      candidates: [],
      ignored: 1
    });
  });

  it("names a photo that has no file name with an empty name", async () => {
    google.listPickedItems.mockResolvedValue([
      {
        id: "id-1",
        type: "PHOTO",
        mediaFile: { baseUrl: "https://lh3.test/p/1", mimeType: "image/jpeg" }
      }
    ]);

    expect(candidatesOf(await open().pick())[0]?.name).toBe("");
  });

  it.each(["cancelled", "closed", "timeout"] as const)(
    "lists nothing when the wait ends as %s",
    async outcome => {
      google.runPicker.mockResolvedValue(outcome);

      expect(await open().pick()).toEqual({ outcome });
      expect(google.listPickedItems).not.toHaveBeenCalled();
      expect(steps).not.toContain("listing");
    }
  );

  it("opens no session when the wait was given up during the sign-in", async () => {
    google.getAccessToken.mockImplementation(() => {
      stopWaiting.abort();
      return Promise.resolve("token");
    });

    expect(await open().pick()).toEqual({ outcome: "cancelled" });
    expect(google.createSession).not.toHaveBeenCalled();
    expect(google.runPicker).not.toHaveBeenCalled();
  });

  describe("when it fails", () => {
    async function failure(run = open()): Promise<unknown> {
      return run.pick().catch((error: unknown) => error);
    }

    it("says that the user backed out of the sign-in", async () => {
      const cause = new GoogleAuthError("cancelled", "CANCELED");
      google.getAccessToken.mockRejectedValue(cause);

      const error = await failure();

      expect(error).toBeInstanceOf(GooglePhotosError);
      expect(error).toMatchObject({ reason: "sign-in-cancelled", cause });
      expect(google.createSession).not.toHaveBeenCalled();
      expect(steps).toEqual(["connecting"]);
    });

    it("says that the access has to be given again", async () => {
      google.getAccessToken.mockRejectedValue(new GoogleAuthRequiredError());

      expect(await failure()).toMatchObject({ reason: "sign-in-required" });
    });

    it("says that the account has no Google Photos library", async () => {
      google.createSession.mockRejectedValue(
        new PhotosPickerError(400, "FAILED_PRECONDITION", "no library")
      );

      const error = await failure();

      expect(error).toBeInstanceOf(GooglePhotosError);
      expect(error).toMatchObject({ reason: "no-google-photos" });
      expect(google.runPicker).not.toHaveBeenCalled();
    });

    it("says that Google opens no more sessions for now", async () => {
      google.createSession.mockRejectedValue(
        new PhotosPickerError(429, "RESOURCE_EXHAUSTED", "too many")
      );

      expect(await failure()).toMatchObject({ reason: "too-many-sessions" });
    });

    it("says that Google could not be reached", async () => {
      google.createSession.mockRejectedValue(
        new GoogleUnreachableError(new TypeError("Failed to fetch"))
      );

      expect(await failure()).toMatchObject({ reason: "network" });
    });

    it("says that the picker window was blocked", async () => {
      google.runPicker.mockRejectedValue(new PopupBlockedError());

      expect(await failure()).toMatchObject({ reason: "popup-blocked" });
    });

    it("says that the wait broke down", async () => {
      google.runPicker.mockRejectedValue(
        new GoogleUnreachableError(new TypeError("Failed to fetch"))
      );

      expect(await failure()).toMatchObject({ reason: "network" });
    });

    it("does not take a failed listing for an account without a library", async () => {
      google.listPickedItems.mockRejectedValue(
        new PhotosPickerError(400, "FAILED_PRECONDITION", "not picked yet")
      );

      expect(await failure()).toMatchObject({ reason: "unknown" });
    });
  });
});

describe("the download of a photo", () => {
  async function pickTwo() {
    google.listPickedItems.mockResolvedValue([photo("id-1"), photo("id-2")]);
    const run = open();
    const candidates = candidatesOf(await run.pick());
    google.getAccessToken.mockClear();
    return candidates;
  }

  it("asks for the photo no larger than a page, with a token of its own", async () => {
    const [first, second] = await pickTwo();
    const stop = new AbortController();

    const blob = await first?.load(stop.signal);
    await second?.load(stop.signal);

    expect(await blob?.text()).toBe(
      "bytes of https://lh3.googleusercontent.com/p/id-1=w3508-h3508"
    );
    // Never the token of the photo before: it may have expired since.
    expect(google.getAccessToken.mock.calls).toEqual([[false], [false]]);
    expect(google.downloadImage.mock.calls).toEqual([
      [
        "https://lh3.googleusercontent.com/p/id-1=w3508-h3508",
        "token-2",
        stop.signal
      ],
      [
        "https://lh3.googleusercontent.com/p/id-2=w3508-h3508",
        "token-3",
        stop.signal
      ]
    ]);
  });

  it("asks for a new token once when Google refuses the first", async () => {
    const [first] = await pickTwo();
    google.downloadImage
      .mockRejectedValueOnce(new ImageDownloadError(401))
      .mockResolvedValueOnce(new Blob(["second try"]));

    const blob = await first?.load(new AbortController().signal);

    expect(await blob?.text()).toBe("second try");
    expect(google.invalidateToken).toHaveBeenCalledExactlyOnceWith("token-2");
    expect(google.downloadImage.mock.calls.map(([, token]) => token)).toEqual([
      "token-2",
      "token-3"
    ]);
  });

  it("tries again with the token it has when that one cannot be forgotten", async () => {
    const [first] = await pickTwo();
    google.invalidateToken.mockRejectedValueOnce(
      new Error("CLEAR_TOKEN_FAILED")
    );
    google.downloadImage
      .mockRejectedValueOnce(new ImageDownloadError(401))
      .mockResolvedValueOnce(new Blob(["second try"]));

    const blob = await first?.load(new AbortController().signal);

    expect(await blob?.text()).toBe("second try");
    expect(google.downloadImage).toHaveBeenCalledTimes(2);
  });

  it("fails the photo when the new token is refused too", async () => {
    const [first] = await pickTwo();
    google.downloadImage.mockRejectedValue(new ImageDownloadError(401));

    await expect(
      first?.load(new AbortController().signal)
    ).rejects.toMatchObject({ status: 401 });
    expect(google.downloadImage).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["another refusal", new ImageDownloadError(403)],
    ["a network failure", new TypeError("Failed to fetch")],
    ["a stop", new DOMException("aborted", "AbortError")]
  ])("does not try again after %s", async (_name, failure) => {
    const [first] = await pickTwo();
    google.downloadImage.mockRejectedValue(failure);

    await expect(first?.load(new AbortController().signal)).rejects.toBe(
      failure
    );
    expect(google.downloadImage).toHaveBeenCalledOnce();
    expect(google.invalidateToken).not.toHaveBeenCalled();
  });

  it("fails the photo, without a download, when the access is gone", async () => {
    const [first] = await pickTwo();
    google.getAccessToken.mockRejectedValue(new GoogleAuthRequiredError());

    await expect(
      first?.load(new AbortController().signal)
    ).rejects.toBeInstanceOf(GoogleAuthRequiredError);
    expect(google.downloadImage).not.toHaveBeenCalled();
  });
});

describe("the end of a visit", () => {
  it("deletes the session, once", async () => {
    const run = open();
    await run.pick();
    expect(google.deleteSession).not.toHaveBeenCalled();

    await run.close();
    await run.close();

    expect(google.deleteSession).toHaveBeenCalledExactlyOnceWith("session-1");
  });

  it.each(["cancelled", "closed", "timeout"] as const)(
    "deletes the session of a wait that ended as %s",
    async outcome => {
      google.runPicker.mockResolvedValue(outcome);
      const run = open();
      await run.pick();

      await run.close();

      expect(google.deleteSession).toHaveBeenCalledExactlyOnceWith("session-1");
    }
  );

  it("deletes the session of a visit that failed after it was opened", async () => {
    google.runPicker.mockRejectedValue(new Error("boom"));
    const run = open();
    await run.pick().catch(() => undefined);

    await run.close();

    expect(google.deleteSession).toHaveBeenCalledExactlyOnceWith("session-1");
  });

  it("has nothing to delete when no session was opened", async () => {
    google.createSession.mockRejectedValue(
      new PhotosPickerError(429, "RESOURCE_EXHAUSTED", "too many")
    );
    const run = open();
    await run.pick().catch(() => undefined);

    await run.close();

    expect(google.deleteSession).not.toHaveBeenCalled();
  });

  it("does not fail when the session cannot be deleted", async () => {
    google.deleteSession.mockRejectedValue(new GoogleAuthRequiredError());
    const run = open();
    await run.pick();

    await expect(run.close()).resolves.toBeUndefined();
  });

  it("closes the window opened for a picker that was never shown", async () => {
    google.ownWindow = true;
    google.createSession.mockRejectedValue(
      new GoogleUnreachableError(new TypeError("Failed to fetch"))
    );
    const close = vi.fn();
    const run = open({ webWindow: { close } as unknown as Window });
    await run.pick().catch(() => undefined);

    await run.close();

    expect(close).toHaveBeenCalledOnce();
  });
});
