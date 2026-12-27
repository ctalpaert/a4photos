import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { watch } from "vue";

import { MAX_TRAY_PHOTOS } from "@/editor/constants";
import type { PhotoItem } from "@/editor/types";
import {
  GoogleAuthError,
  GoogleAuthRequiredError,
  GoogleUnreachableError,
  type DisconnectOutcome
} from "@/services/google-auth";
import { ImageDownloadError } from "@/services/image-download";
import {
  PhotosPickerError,
  type PickedMediaItem,
  type PickingSession
} from "@/services/photos-picker";
import type { PickerOutcome, RunPickerOptions } from "@/services/picker-flow";

import { useAssetStore } from "./assets";
import { useDeviceStore } from "./device";
import { useDocumentStore } from "./document";
import { useGooglePhotosStore, type GooglePhotosPhase } from "./google-photos";
import { useLibraryStore } from "./library";

/** Google, replaced for the tests: the sign-in, the picker, the downloads. */
const google = vi.hoisted(() => ({
  ownWindow: false,
  cachedToken: false,
  preload: vi.fn<() => Promise<void>>(),
  getAccessToken: vi.fn<(interactive: boolean) => Promise<string>>(),
  invalidateToken: vi.fn<(token: string) => Promise<void>>(),
  revoke: vi.fn<() => Promise<{ outcome: DisconnectOutcome }>>(),
  createSession: vi.fn<(maxItemCount?: number) => Promise<PickingSession>>(),
  listPickedItems: vi.fn<(sessionId: string) => Promise<PickedMediaItem[]>>(),
  deleteSession: vi.fn<(id: string) => Promise<void>>(),
  runPicker: vi.fn<(options: RunPickerOptions) => Promise<PickerOutcome>>(),
  preopenWebWindow: vi.fn<() => Window | null>(),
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

vi.mock("@/services/google-auth", async importOriginal => ({
  ...(await importOriginal<typeof import("@/services/google-auth")>()),
  connectOpensWindow: () => google.ownWindow,
  hasCachedToken: () => google.cachedToken,
  preloadGoogleAuth: google.preload,
  getAccessToken: google.getAccessToken,
  invalidateToken: google.invalidateToken,
  disconnect: google.revoke
}));

vi.mock("@/services/photos-picker", async importOriginal => ({
  ...(await importOriginal<typeof import("@/services/photos-picker")>()),
  createSession: google.createSession,
  listPickedItems: google.listPickedItems,
  deleteSession: google.deleteSession
}));

vi.mock("@/services/picker-flow", async importOriginal => ({
  ...(await importOriginal<typeof import("@/services/picker-flow")>()),
  runPicker: google.runPicker,
  preopenWebWindow: google.preopenWebWindow
}));

vi.mock("@/services/image-download", async importOriginal => ({
  ...(await importOriginal<typeof import("@/services/image-download")>()),
  downloadImage: google.downloadImage
}));

/**
 * A stand-in for the asset store with the same contract and no decoding:
 * every photo is 1600 x 1200, and an empty blob cannot be decoded.
 */
vi.mock("./assets", async () => {
  const { defineStore } = await import("pinia");
  const { computed, shallowReactive } = await import("vue");
  const useAssetStore = defineStore("assets", () => {
    interface FakeAsset {
      id: string;
      blob: Blob;
      width: number;
      height: number;
      name: string;
      source: string;
      sourceId?: string;
    }
    const entries = shallowReactive(new Map<string, FakeAsset>());
    let count = 0;
    return {
      assets: computed(() => [...entries.values()]),
      async add(
        blob: Blob,
        meta: { name?: string; source?: string; sourceId?: string } = {}
      ) {
        await Promise.resolve();
        if (blob.size === 0) throw new Error("not an image");
        const asset: FakeAsset = {
          id: `asset-${++count}`,
          blob,
          width: 1600,
          height: 1200,
          name: meta.name ?? "",
          source: meta.source ?? "device",
          ...(meta.sourceId !== undefined && { sourceId: meta.sourceId })
        };
        entries.set(asset.id, asset);
        return asset;
      },
      get: (id: string) => entries.get(id),
      thumbnailUrl: (id: string) =>
        entries.has(id) ? `blob:thumbnail/${id}` : undefined,
      releaseDisplay: () => undefined,
      remove: (id: string) => entries.delete(id)
    };
  });
  return { useAssetStore };
});

const SESSION: PickingSession = {
  id: "session-1",
  pickerUri: "https://photos.google.com/picker/session-1",
  pollingConfig: { pollInterval: "5s", timeoutIn: "1800s" }
};

function photo(id: string): PickedMediaItem {
  return {
    id,
    type: "PHOTO",
    mediaFile: {
      baseUrl: `https://lh3.googleusercontent.com/p/${id}`,
      mimeType: "image/jpeg",
      filename: `${id}.jpg`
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

function urlOf(id: string): string {
  return `https://lh3.googleusercontent.com/p/${id}=w3508-h3508`;
}

let googlePhotos: ReturnType<typeof useGooglePhotosStore>;
let library: ReturnType<typeof useLibraryStore>;
let assets: ReturnType<typeof useAssetStore>;
let documentStore: ReturnType<typeof useDocumentStore>;
let device: ReturnType<typeof useDeviceStore>;

/** Ends the user's visit to the picker, as the wait for it would. */
let finishPicking: (outcome: PickerOutcome) => void;
/** The phases the source went through, as an observer of the store saw them. */
let phases: GooglePhotosPhase[];

/** Lets everything that waits for nothing but its turn run. */
function settle(): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, 0));
}

/** The user picks these items in the picker, which then closes. */
function userPicks(...items: PickedMediaItem[]): void {
  google.listPickedItems.mockResolvedValue(items);
  google.runPicker.mockImplementation(options => {
    options.onOpened?.();
    return Promise.resolve("picked");
  });
}

/** The picker stays open until `finishPicking` or until the wait is given up. */
function userTakesTime(): void {
  google.runPicker.mockImplementation(options => {
    options.onOpened?.();
    return new Promise<PickerOutcome>(resolve => {
      finishPicking = resolve;
      options.signal?.addEventListener("abort", () => resolve("cancelled"));
    });
  });
}

function trayNames(): string[] {
  return library.photos.map(entry => entry.asset.name);
}

function photoItems(): PhotoItem[] {
  return documentStore.pages.flatMap(page =>
    page.items.filter(item => item.type === "photo")
  );
}

/** Fills the tray with photos of the device, `room` places short of full. */
async function fillTray(room: number): Promise<void> {
  await library.importFrom({
    id: "device",
    pick: () =>
      Promise.resolve(
        Array.from({ length: MAX_TRAY_PHOTOS - room }, (_, index) => ({
          name: `device-${index}.jpg`,
          load: () => Promise.resolve(new Blob([`device-${index}`]))
        }))
      )
  });
}

beforeEach(() => {
  setActivePinia(createPinia());
  google.ownWindow = false;
  google.cachedToken = false;
  let tokens = 0;
  google.preload.mockReset().mockResolvedValue();
  google.getAccessToken
    .mockReset()
    .mockImplementation(() => Promise.resolve(`token-${++tokens}`));
  google.invalidateToken.mockReset().mockResolvedValue();
  google.revoke.mockReset().mockResolvedValue({ outcome: "revoked" });
  google.createSession.mockReset().mockResolvedValue(SESSION);
  google.listPickedItems.mockReset().mockResolvedValue([]);
  google.deleteSession.mockReset().mockResolvedValue();
  google.runPicker.mockReset();
  google.preopenWebWindow.mockReset().mockReturnValue(null);
  google.downloadImage
    .mockReset()
    .mockImplementation(url => Promise.resolve(new Blob([`bytes of ${url}`])));
  finishPicking = () => {
    throw new Error("the picker is not open");
  };
  userPicks();

  assets = useAssetStore();
  documentStore = useDocumentStore();
  device = useDeviceStore();
  library = useLibraryStore();
  googlePhotos = useGooglePhotosStore();
  phases = [];
  watch(
    () => googlePhotos.phase,
    phase => phases.push(phase),
    { flush: "sync" }
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("at first", () => {
  it("is idle and not connected", () => {
    expect(googlePhotos.phase).toBe("idle");
    expect(googlePhotos.connected).toBe(false);
    expect(google.getAccessToken).not.toHaveBeenCalled();
  });
});

describe("prepare", () => {
  it("finds out without showing anything that the app is connected", async () => {
    await googlePhotos.prepare();

    expect(googlePhotos.connected).toBe(true);
    expect(google.preload).toHaveBeenCalledOnce();
    expect(google.getAccessToken).toHaveBeenCalledExactlyOnceWith(false);
    expect(phases).toEqual([]);
  });

  it("finds out that the app is not connected", async () => {
    google.getAccessToken.mockRejectedValue(new GoogleAuthRequiredError());

    await googlePhotos.prepare();

    expect(googlePhotos.connected).toBe(false);
  });

  it("takes a failure to ask for not connected, and does not fail", async () => {
    google.preload.mockRejectedValue(new GoogleAuthError("network", "x"));
    google.getAccessToken.mockRejectedValue(new GoogleAuthError("failed", "x"));

    await expect(googlePhotos.prepare()).resolves.toBeUndefined();

    expect(googlePhotos.connected).toBe(false);
  });

  it.each([
    ["the network is down", new GoogleAuthError("network", "x")],
    [
      "Google cannot be reached",
      new GoogleUnreachableError(new TypeError("Failed to fetch"))
    ]
  ])("keeps what it knew of the connection when %s", async (_name, error) => {
    await googlePhotos.connect();
    expect(googlePhotos.connected).toBe(true);
    google.getAccessToken.mockRejectedValue(error);

    await expect(googlePhotos.prepare()).resolves.toBeUndefined();

    expect(googlePhotos.connected).toBe(true);
  });

  it("does not take a network failure for a connection either", async () => {
    google.getAccessToken.mockRejectedValue(
      new GoogleAuthError("network", "x")
    );

    await googlePhotos.prepare();

    expect(googlePhotos.connected).toBe(false);
  });

  it("is no longer connected once Google says the access is gone", async () => {
    await googlePhotos.connect();
    google.getAccessToken.mockRejectedValue(new GoogleAuthRequiredError());

    await googlePhotos.prepare();

    expect(googlePhotos.connected).toBe(false);
  });

  it("does not undo what the user did while it was asking", async () => {
    let answer: (error: Error) => void = () => undefined;
    google.getAccessToken.mockReturnValueOnce(
      new Promise<string>((_resolve, reject) => {
        answer = reject;
      })
    );

    const preparing = googlePhotos.prepare();
    await settle();
    await googlePhotos.connect();
    expect(googlePhotos.connected).toBe(true);
    // The answer to the question asked before the user connected.
    answer(new GoogleAuthRequiredError());
    await preparing;

    expect(googlePhotos.connected).toBe(true);
  });
});

describe("connect", () => {
  it("asks the user for the access", async () => {
    const result = await googlePhotos.connect();

    expect(result).toEqual({ kind: "connected" });
    expect(google.getAccessToken).toHaveBeenCalledExactlyOnceWith(true);
    expect(googlePhotos.connected).toBe(true);
    expect(phases).toEqual(["connecting", "idle"]);
  });

  it("tells why the user is not connected", async () => {
    google.getAccessToken.mockRejectedValue(
      new GoogleAuthError("cancelled", "CANCELED")
    );

    expect(await googlePhotos.connect()).toEqual({
      kind: "failed",
      reason: "sign-in-cancelled"
    });
    expect(googlePhotos.connected).toBe(false);
    expect(googlePhotos.phase).toBe("idle");
  });

  it("does nothing while a visit to the picker is running", async () => {
    userTakesTime();
    const visit = googlePhotos.start();
    await settle();
    google.getAccessToken.mockClear();

    expect(await googlePhotos.connect()).toEqual({ kind: "cancelled" });
    expect(google.getAccessToken).not.toHaveBeenCalled();

    finishPicking("cancelled");
    await visit;
  });
});

describe("disconnect", () => {
  beforeEach(async () => {
    await googlePhotos.connect();
    phases = [];
    google.getAccessToken.mockClear();
  });

  it("revokes the access", async () => {
    expect(await googlePhotos.disconnect()).toBe("revoked");

    expect(google.revoke).toHaveBeenCalledOnce();
    expect(googlePhotos.connected).toBe(false);
    expect(phases).toEqual(["disconnecting", "idle"]);
  });

  it("is over as well when there was nothing to revoke", async () => {
    google.revoke.mockResolvedValue({ outcome: "nothing-to-revoke" });

    expect(await googlePhotos.disconnect()).toBe("nothing-to-revoke");
    expect(googlePhotos.connected).toBe(false);
  });

  it("asks Play services, which holds the tokens, whatever the page holds", async () => {
    google.cachedToken = false;

    expect(await googlePhotos.disconnect()).toBe("revoked");
    expect(google.revoke).toHaveBeenCalledOnce();
  });

  it("stays connected when Google did not revoke and the access is still there", async () => {
    google.revoke.mockResolvedValue({ outcome: "revoke-failed" });

    expect(await googlePhotos.disconnect()).toBe("revoke-failed");

    expect(google.getAccessToken).toHaveBeenCalledExactlyOnceWith(false);
    expect(googlePhotos.connected).toBe(true);
  });

  it("is no longer connected when the token is gone although Google did not revoke", async () => {
    google.revoke.mockResolvedValue({ outcome: "revoke-failed" });
    google.getAccessToken.mockRejectedValue(new GoogleAuthRequiredError());

    expect(await googlePhotos.disconnect()).toBe("revoke-failed");
    expect(googlePhotos.connected).toBe(false);
  });

  it("says so when the access could not even be asked for", async () => {
    google.revoke.mockRejectedValue(new GoogleAuthError("failed", "x"));

    expect(await googlePhotos.disconnect()).toBe("failed");
    expect(googlePhotos.connected).toBe(true);
    expect(googlePhotos.phase).toBe("idle");
  });

  it("does nothing while a visit to the picker is running", async () => {
    userTakesTime();
    const visit = googlePhotos.start();
    await settle();

    expect(await googlePhotos.disconnect()).toBe("busy");
    expect(google.revoke).not.toHaveBeenCalled();

    finishPicking("cancelled");
    await visit;
  });
});

describe("start", () => {
  it("connects when needed, opens the picker, waits, then imports", async () => {
    userTakesTime();
    google.listPickedItems.mockResolvedValue([photo("a"), photo("b")]);

    const visit = googlePhotos.start();
    expect(googlePhotos.phase).toBe("connecting");
    await settle();

    // The picker is open: the app waits, and nothing else can be imported.
    expect(googlePhotos.phase).toBe("waiting");
    expect(googlePhotos.connected).toBe(true);
    expect(library.busy).toBe(true);
    expect(library.progress).toEqual({ phase: "picking", done: 0, total: 0 });
    // In the app the consent is asked on the way, at the first step.
    expect(google.getAccessToken).toHaveBeenCalledExactlyOnceWith(true);

    finishPicking("picked");
    const result = await visit;

    expect(result).toMatchObject({ kind: "imported", ignored: 0 });
    expect(phases).toEqual([
      "connecting",
      "opening",
      "waiting",
      "importing",
      "idle"
    ]);
    expect(library.busy).toBe(false);
  });

  it("puts a single photo straight onto the page", async () => {
    userPicks(photo("a"));

    const result = await googlePhotos.start();

    expect(result).toEqual({
      kind: "imported",
      ignored: 0,
      report: {
        cancelled: false,
        added: 1,
        duplicates: 0,
        failed: 0,
        skipped: 0,
        stopped: 0,
        placedItemId: documentStore.selectedId
      }
    });
    expect(trayNames()).toEqual(["a.jpg"]);
    expect(photoItems().map(item => item.assetId)).toEqual([
      library.photos[0]?.asset.id
    ]);
    expect(assets.assets[0]).toMatchObject({ source: "google", sourceId: "a" });
  });

  it("only fills the tray with several photos", async () => {
    userPicks(photo("a"), photo("b"), photo("c"));

    const result = await googlePhotos.start();

    expect(result).toMatchObject({
      kind: "imported",
      report: { added: 3, placedItemId: null }
    });
    expect(trayNames()).toEqual(["a.jpg", "b.jpg", "c.jpg"]);
    expect(photoItems()).toEqual([]);
    expect(google.downloadImage.mock.calls.map(([url]) => url)).toEqual([
      urlOf("a"),
      urlOf("b"),
      urlOf("c")
    ]);
  });

  it("lets the user pick as many photos as the tray can take", async () => {
    await googlePhotos.start();
    expect(google.createSession).toHaveBeenLastCalledWith(MAX_TRAY_PHOTOS);

    await fillTray(3);
    await googlePhotos.start();

    expect(google.createSession).toHaveBeenLastCalledWith(3);
  });

  it("does not open the picker for a tray that is full", async () => {
    await fillTray(0);

    const result = await googlePhotos.start();

    expect(result).toEqual({ kind: "tray-full" });
    expect(google.getAccessToken).not.toHaveBeenCalled();
    expect(google.createSession).not.toHaveBeenCalled();
    expect(google.runPicker).not.toHaveBeenCalled();
    expect(phases).toEqual([]);
  });

  it("leaves out what is not a photo and tells how many", async () => {
    userPicks(video("v1"), photo("a"), video("v2"), photo("b"));

    const result = await googlePhotos.start();

    expect(result).toMatchObject({
      kind: "imported",
      ignored: 2,
      report: { added: 2 }
    });
    expect(trayNames()).toEqual(["a.jpg", "b.jpg"]);
    expect(google.downloadImage).toHaveBeenCalledTimes(2);
  });

  it("puts on the page the only photo of a selection with a video", async () => {
    userPicks(video("v1"), photo("a"));

    const result = await googlePhotos.start();

    expect(result).toMatchObject({ kind: "imported", ignored: 1 });
    expect(photoItems()).toHaveLength(1);
  });

  it("imports nothing from a selection of videos only", async () => {
    userPicks(video("v1"), video("v2"));

    const result = await googlePhotos.start();

    expect(result).toMatchObject({
      kind: "imported",
      ignored: 2,
      report: { cancelled: false, added: 0 }
    });
    expect(library.photos).toEqual([]);
  });

  it("goes on with the other photos when one cannot be downloaded", async () => {
    userPicks(photo("a"), photo("b"), photo("c"));
    google.downloadImage.mockImplementation(url =>
      url === urlOf("b")
        ? Promise.reject(new ImageDownloadError(404))
        : Promise.resolve(new Blob([`bytes of ${url}`]))
    );

    const result = await googlePhotos.start();

    expect(result).toMatchObject({
      kind: "imported",
      report: { added: 2, failed: 1 }
    });
    expect(trayNames()).toEqual(["a.jpg", "c.jpg"]);
  });

  it("asks for a new token when a download is refused, and gets the photo", async () => {
    userPicks(photo("a"), photo("b"));
    google.downloadImage
      .mockRejectedValueOnce(new ImageDownloadError(401))
      .mockImplementation(url => Promise.resolve(new Blob([`again ${url}`])));

    const result = await googlePhotos.start();

    expect(result).toMatchObject({
      kind: "imported",
      report: { added: 2, failed: 0 }
    });
    // The first step, the first download, its second try, the second download.
    expect(google.downloadImage.mock.calls.map(([, token]) => token)).toEqual([
      "token-2",
      "token-3",
      "token-4"
    ]);
    expect(google.invalidateToken).toHaveBeenCalledExactlyOnceWith("token-2");
  });

  it("does not download again a photo that is in the tray already", async () => {
    userPicks(photo("a"), photo("b"));
    await googlePhotos.start();
    google.downloadImage.mockClear();
    userPicks(photo("b"), photo("c"), photo("a"));

    const result = await googlePhotos.start();

    expect(result).toMatchObject({
      kind: "imported",
      report: { added: 1, duplicates: 2 }
    });
    expect(google.downloadImage.mock.calls.map(([url]) => url)).toEqual([
      urlOf("c")
    ]);
    expect(trayNames()).toEqual(["a.jpg", "b.jpg", "c.jpg"]);
  });

  it("leaves out the photos the tray has no room for", async () => {
    await fillTray(1);
    // More than was asked for: the tray still has the last word.
    userPicks(photo("a"), photo("b"), photo("c"));

    const result = await googlePhotos.start();

    expect(result).toMatchObject({
      kind: "imported",
      report: { added: 1, skipped: 2 }
    });
    expect(google.downloadImage).toHaveBeenCalledOnce();
  });

  describe("when the downloads fail for a reason that holds for them all", () => {
    const offline = (): Error => new TypeError("Failed to fetch");

    it("says nothing of a cause for a photo that alone is not to be had", async () => {
      userPicks(photo("a"), photo("b"));
      google.downloadImage.mockRejectedValueOnce(new ImageDownloadError(404));

      const result = await googlePhotos.start();

      expect(result).toMatchObject({ report: { added: 1, failed: 1 } });
      expect(result).not.toHaveProperty("downloadFailure");
      expect(googlePhotos.connected).toBe(true);
    });

    it("stops at the first photo the lost access refuses", async () => {
      userPicks(photo("a"), photo("b"), photo("c"), photo("d"));
      google.downloadImage.mockImplementation(url =>
        url === urlOf("a")
          ? Promise.resolve(new Blob(["a"]))
          : Promise.reject(new ImageDownloadError(401))
      );

      const result = await googlePhotos.start();

      // The photos given up are failures: the user did not stop anything.
      expect(result).toEqual({
        kind: "imported",
        report: {
          cancelled: false,
          added: 1,
          duplicates: 0,
          failed: 3,
          skipped: 0,
          stopped: 0,
          placedItemId: null
        },
        ignored: 0,
        downloadFailure: "sign-in-required"
      });
      expect(trayNames()).toEqual(["a.jpg"]);
      // "b" and its second try with a new token; "c" and "d" are not tried.
      expect(google.downloadImage.mock.calls.map(([url]) => url)).toEqual([
        urlOf("a"),
        urlOf("b"),
        urlOf("b")
      ]);
      expect(googlePhotos.connected).toBe(false);
      expect(googlePhotos.phase).toBe("idle");
      expect(library.busy).toBe(false);
    });

    it("stops as well when no token can be had for a download", async () => {
      userPicks(photo("a"), photo("b"), photo("c"));
      google.getAccessToken
        .mockResolvedValueOnce("token-1")
        .mockRejectedValue(new GoogleAuthRequiredError());

      const result = await googlePhotos.start();

      expect(result).toMatchObject({
        kind: "imported",
        report: { added: 0, failed: 3, stopped: 0 },
        downloadFailure: "sign-in-required"
      });
      expect(google.downloadImage).not.toHaveBeenCalled();
      expect(googlePhotos.connected).toBe(false);
    });

    it("stops after three downloads in a row that the network failed", async () => {
      userPicks(photo("a"), photo("b"), photo("c"), photo("d"), photo("e"));
      google.downloadImage.mockImplementation(url =>
        url === urlOf("a")
          ? Promise.resolve(new Blob(["a"]))
          : Promise.reject(offline())
      );

      const result = await googlePhotos.start();

      expect(result).toMatchObject({
        kind: "imported",
        report: { added: 1, failed: 4, stopped: 0 },
        downloadFailure: "network"
      });
      expect(google.downloadImage.mock.calls.map(([url]) => url)).toEqual([
        urlOf("a"),
        urlOf("b"),
        urlOf("c"),
        urlOf("d")
      ]);
      // The network says nothing about the access.
      expect(googlePhotos.connected).toBe(true);
    });

    it("goes on when the network comes back before the third failure", async () => {
      userPicks(
        photo("a"),
        photo("b"),
        photo("c"),
        photo("d"),
        photo("e"),
        photo("f")
      );
      const lost = new Set([urlOf("a"), urlOf("b"), urlOf("d"), urlOf("e")]);
      google.downloadImage.mockImplementation(url =>
        lost.has(url)
          ? Promise.reject(offline())
          : Promise.resolve(new Blob([`bytes of ${url}`]))
      );

      const result = await googlePhotos.start();

      expect(result).toMatchObject({
        kind: "imported",
        report: { added: 2, failed: 4, stopped: 0 },
        downloadFailure: "network"
      });
      expect(google.downloadImage).toHaveBeenCalledTimes(6);
      expect(trayNames()).toEqual(["c.jpg", "f.jpg"]);
    });

    it("does not count as a network failure an answer of Google's", async () => {
      userPicks(photo("a"), photo("b"), photo("c"), photo("d"), photo("e"));
      google.downloadImage.mockImplementation(url =>
        Promise.reject(
          url === urlOf("c") ? new ImageDownloadError(404) : offline()
        )
      );

      const result = await googlePhotos.start();

      expect(result).toMatchObject({
        report: { added: 0, failed: 5, stopped: 0 }
      });
      // Not all for want of a network: no cause is given for the five.
      expect(result).not.toHaveProperty("downloadFailure");
      expect(google.downloadImage).toHaveBeenCalledTimes(5);
    });

    it("tells the network when it stopped the run, even after a failure of another kind", async () => {
      userPicks(photo("a"), photo("b"), photo("c"), photo("d"), photo("e"));
      google.downloadImage.mockImplementation(url =>
        Promise.reject(
          url === urlOf("a") ? new ImageDownloadError(404) : offline()
        )
      );

      const result = await googlePhotos.start();

      expect(result).toMatchObject({
        kind: "imported",
        report: { added: 0, failed: 5, stopped: 0 },
        downloadFailure: "network"
      });
      // Stopped at the third network failure in a row: "e" is not tried.
      expect(google.downloadImage).toHaveBeenCalledTimes(4);
    });

    it("tells the lost access rather than the lost network when both happened", async () => {
      userPicks(photo("a"), photo("b"), photo("c"));
      google.downloadImage
        .mockRejectedValueOnce(offline())
        .mockRejectedValue(new ImageDownloadError(401));

      const result = await googlePhotos.start();

      expect(result).toMatchObject({
        report: { failed: 3, stopped: 0 },
        downloadFailure: "sign-in-required"
      });
    });

    it("still reports as stopped what the user stopped", async () => {
      userPicks(photo("a"), photo("b"), photo("c"), photo("d"));
      google.downloadImage.mockImplementation((url, _token, signal) => {
        if (url === urlOf("a")) return Promise.reject(offline());
        if (url !== urlOf("b")) return Promise.resolve(new Blob(["x"]));
        return new Promise<Blob>((_resolve, reject) => {
          signal?.addEventListener("abort", () =>
            // Not an AbortError: what a transport gives when it is cut.
            reject(offline())
          );
        });
      });

      const visit = googlePhotos.start();
      await settle();
      library.stopImport();
      const result = await visit;

      expect(result).toMatchObject({
        kind: "imported",
        report: { added: 0, failed: 1, stopped: 3 },
        downloadFailure: "network"
      });
    });
  });

  describe("when the user does not pick", () => {
    it("stops waiting when the user says so, and imports nothing", async () => {
      userTakesTime();

      const visit = googlePhotos.start();
      await settle();
      expect(googlePhotos.phase).toBe("waiting");
      googlePhotos.cancelWait();
      const result = await visit;

      expect(result).toEqual({ kind: "cancelled" });
      expect(google.runPicker.mock.calls[0]?.[0].signal?.aborted).toBe(true);
      expect(google.listPickedItems).not.toHaveBeenCalled();
      expect(googlePhotos.phase).toBe("idle");
      expect(library.busy).toBe(false);
      expect(library.photos).toEqual([]);
    });

    it("is cancelled as well when the user closes the picker", async () => {
      google.runPicker.mockResolvedValue("closed");

      expect(await googlePhotos.start()).toEqual({ kind: "cancelled" });
      expect(googlePhotos.phase).toBe("idle");
      expect(library.busy).toBe(false);
    });

    it("says so when Google's time limit ran out", async () => {
      google.runPicker.mockResolvedValue("timeout");

      expect(await googlePhotos.start()).toEqual({ kind: "timeout" });
      expect(googlePhotos.phase).toBe("idle");
      expect(library.busy).toBe(false);
    });

    it("takes the closing of the picker for a way out, except on ChromeOS", async () => {
      device.androidApiLevel = 34;
      await googlePhotos.start();
      expect(google.runPicker.mock.lastCall?.[0].closedTabCancels).toBe(true);

      device.kind = "chromeos";
      await googlePhotos.start();
      expect(google.runPicker.mock.lastCall?.[0].closedTabCancels).toBe(false);
    });

    it("does not take it for one where a minimised picker reports the same", async () => {
      // Before Android 14, and as long as the device has not said.
      await googlePhotos.start();
      expect(google.runPicker.mock.lastCall?.[0].closedTabCancels).toBe(false);

      device.androidApiLevel = 33;
      await googlePhotos.start();
      expect(google.runPicker.mock.lastCall?.[0].closedTabCancels).toBe(false);
    });
  });

  describe("when the user stops the import", () => {
    it("keeps the photos that are in and leaves out the others", async () => {
      userPicks(photo("a"), photo("b"), photo("c"), photo("d"));
      let arrive: () => void = () => undefined;
      google.downloadImage.mockImplementation((url, _token, signal) =>
        url === urlOf("b")
          ? new Promise<Blob>((resolve, reject) => {
              arrive = () => resolve(new Blob(["b"]));
              signal?.addEventListener("abort", () =>
                reject(new DOMException("aborted", "AbortError"))
              );
            })
          : Promise.resolve(new Blob([`bytes of ${url}`]))
      );

      const visit = googlePhotos.start();
      await settle();
      expect(googlePhotos.phase).toBe("importing");
      expect(library.progress).toEqual({ phase: "reading", done: 1, total: 4 });

      // The "stop" of the panel, which is the library's for every source.
      library.stopImport();
      const result = await visit;
      arrive();

      expect(result).toMatchObject({
        kind: "imported",
        report: { added: 1, failed: 0, stopped: 3, placedItemId: null }
      });
      expect(trayNames()).toEqual(["a.jpg"]);
      expect(google.downloadImage.mock.calls.map(([url]) => url)).toEqual([
        urlOf("a"),
        urlOf("b")
      ]);
      expect(googlePhotos.phase).toBe("idle");
      expect(library.busy).toBe(false);
      await settle();
      expect(google.deleteSession).toHaveBeenCalledExactlyOnceWith("session-1");
    });

    it("leaves alone an import that is not its own when asked to stop waiting", async () => {
      let arrive: () => void = () => undefined;
      const other = library.importFrom({
        id: "device",
        pick: () =>
          Promise.resolve([
            {
              name: "local-1.jpg",
              load: () =>
                new Promise<Blob>(resolve => {
                  arrive = () => resolve(new Blob(["local-1"]));
                })
            },
            {
              name: "local-2.jpg",
              load: () => Promise.resolve(new Blob(["local-2"]))
            }
          ])
      });
      await settle();

      googlePhotos.cancelWait();
      arrive();

      expect(await other).toMatchObject({ added: 2, stopped: 0 });
    });
  });

  describe("when Google Photos cannot be used", () => {
    it.each([
      [
        "the user backs out of the sign-in",
        new GoogleAuthError("cancelled", "x"),
        "sign-in-cancelled"
      ],
      [
        "the sign-in fails",
        new GoogleAuthError("failed", "status 10"),
        "sign-in-failed"
      ],
      [
        "the sign-in gets no network",
        new GoogleAuthError("network", "x"),
        "network"
      ]
    ] as const)("says so when %s", async (_name, failure, reason) => {
      google.getAccessToken.mockRejectedValue(failure);

      const result = await googlePhotos.start();

      expect(result).toEqual({ kind: "failed", reason });
      expect(googlePhotos.connected).toBe(false);
      expect(google.createSession).not.toHaveBeenCalled();
      expect(google.deleteSession).not.toHaveBeenCalled();
      expect(phases).toEqual(["connecting", "idle"]);
      expect(library.busy).toBe(false);
    });

    it.each([
      [
        "the account has no Google Photos library",
        new PhotosPickerError(400, "FAILED_PRECONDITION", "x"),
        "no-google-photos"
      ],
      [
        "Google opens no more sessions",
        new PhotosPickerError(429, "RESOURCE_EXHAUSTED", "x"),
        "too-many-sessions"
      ],
      [
        "Google cannot be reached",
        new GoogleUnreachableError(new TypeError("Failed to fetch")),
        "network"
      ],
      [
        "Google answers something else",
        new PhotosPickerError(500, "INTERNAL", "x"),
        "unknown"
      ]
    ] as const)("says so when %s", async (_name, failure, reason) => {
      google.createSession.mockRejectedValue(failure);

      const result = await googlePhotos.start();

      expect(result).toEqual({ kind: "failed", reason });
      expect(google.runPicker).not.toHaveBeenCalled();
      expect(googlePhotos.phase).toBe("idle");
      expect(library.busy).toBe(false);
      // The sign-in itself worked.
      expect(googlePhotos.connected).toBe(true);
    });

    it("is no longer connected when the access was taken back on the way", async () => {
      await googlePhotos.connect();
      google.runPicker.mockRejectedValue(new GoogleAuthRequiredError());

      const result = await googlePhotos.start();

      expect(result).toEqual({ kind: "failed", reason: "sign-in-required" });
      expect(googlePhotos.connected).toBe(false);
    });

    it("says so when the selection cannot be listed", async () => {
      google.listPickedItems.mockRejectedValue(
        new GoogleUnreachableError(new TypeError("Failed to fetch"))
      );

      const result = await googlePhotos.start();

      expect(result).toEqual({ kind: "failed", reason: "network" });
      expect(library.photos).toEqual([]);
      expect(library.busy).toBe(false);
    });
  });

  describe("when something else is running", () => {
    it("does nothing during another visit to the picker", async () => {
      userTakesTime();
      const first = googlePhotos.start();
      await settle();

      expect(await googlePhotos.start()).toEqual({ kind: "cancelled" });
      expect(google.createSession).toHaveBeenCalledOnce();
      expect(googlePhotos.phase).toBe("waiting");

      finishPicking("cancelled");
      await first;
    });

    it("does nothing while the library imports from another source", async () => {
      let answer: (candidates: null) => void = () => undefined;
      const other = library.importFrom({
        id: "device",
        pick: () =>
          new Promise(resolve => {
            answer = resolve;
          })
      });

      expect(await googlePhotos.start()).toEqual({ kind: "cancelled" });
      expect(google.getAccessToken).not.toHaveBeenCalled();
      expect(phases).toEqual([]);

      answer(null);
      await other;
    });
  });

  describe("the picker session", () => {
    async function deleted(): Promise<void> {
      await settle();
      expect(google.deleteSession).toHaveBeenCalledExactlyOnceWith("session-1");
    }

    it("is deleted once the photos are in", async () => {
      userPicks(photo("a"), photo("b"));
      google.downloadImage.mockImplementation(url => {
        // Not before the downloads: they are what the session is for.
        expect(google.deleteSession).not.toHaveBeenCalled();
        return Promise.resolve(new Blob([`bytes of ${url}`]));
      });

      await googlePhotos.start();

      await deleted();
    });

    it.each(["cancelled", "closed", "timeout"] as const)(
      "is deleted when the wait ends as %s",
      async outcome => {
        google.runPicker.mockResolvedValue(outcome);

        await googlePhotos.start();

        await deleted();
      }
    );

    it("is deleted when the wait breaks down", async () => {
      google.runPicker.mockRejectedValue(
        new GoogleUnreachableError(new TypeError("Failed to fetch"))
      );

      expect(await googlePhotos.start()).toEqual({
        kind: "failed",
        reason: "network"
      });

      await deleted();
    });

    it("is deleted when the selection cannot be listed", async () => {
      google.listPickedItems.mockRejectedValue(new Error("boom"));

      expect(await googlePhotos.start()).toEqual({
        kind: "failed",
        reason: "unknown"
      });

      await deleted();
    });

    it("is deleted when every download fails", async () => {
      userPicks(photo("a"), photo("b"));
      google.downloadImage.mockRejectedValue(new ImageDownloadError(500));

      expect(await googlePhotos.start()).toMatchObject({
        kind: "imported",
        report: { added: 0, failed: 2 }
      });

      await deleted();
    });

    it("does not hold back the outcome when its deletion hangs", async () => {
      userPicks(photo("a"));
      google.deleteSession.mockReturnValue(new Promise(() => undefined));

      const result = await googlePhotos.start();

      expect(result).toMatchObject({ kind: "imported", report: { added: 1 } });
      expect(googlePhotos.phase).toBe("idle");
      expect(google.deleteSession).toHaveBeenCalledOnce();
    });

    it("leaves the outcome as it is when it cannot be deleted", async () => {
      userPicks(photo("a"));
      google.deleteSession.mockRejectedValue(new Error("gone"));

      expect(await googlePhotos.start()).toMatchObject({ kind: "imported" });
      await settle();
    });
  });
});

describe("in a browser", () => {
  let webWindow: { close: ReturnType<typeof vi.fn<() => void>> };

  beforeEach(() => {
    google.ownWindow = true;
    webWindow = { close: vi.fn() };
    google.preopenWebWindow.mockReturnValue(webWindow as unknown as Window);
  });

  it("only connects at the first click, in the click itself", async () => {
    const visit = googlePhotos.start();
    // Before anything is waited for: Google's window opens in the click.
    expect(google.getAccessToken).toHaveBeenCalledExactlyOnceWith(true);
    expect(googlePhotos.phase).toBe("connecting");

    expect(await visit).toEqual({ kind: "connected" });
    expect(googlePhotos.connected).toBe(true);
    // One window for a click: the picker waits for the next one.
    expect(google.preopenWebWindow).not.toHaveBeenCalled();
    expect(google.createSession).not.toHaveBeenCalled();
    expect(library.busy).toBe(false);
  });

  it("tells why the user is not connected", async () => {
    google.getAccessToken.mockRejectedValue(
      new GoogleAuthError("popup-blocked", "popup_failed_to_open")
    );

    expect(await googlePhotos.start()).toEqual({
      kind: "failed",
      reason: "popup-blocked"
    });
    expect(googlePhotos.connected).toBe(false);
  });

  it("opens the window of the picker in the click, once connected", async () => {
    google.cachedToken = true;
    userPicks(photo("a"), photo("b"));

    const visit = googlePhotos.start();
    expect(google.preopenWebWindow).toHaveBeenCalledOnce();
    const result = await visit;

    expect(result).toMatchObject({ kind: "imported", report: { added: 2 } });
    expect(google.runPicker.mock.calls[0]?.[0].webWindow).toBe(webWindow);
    // No Google window of its own on the way.
    expect(google.getAccessToken.mock.calls.every(([ask]) => !ask)).toBe(true);
  });

  it("says so when the browser blocks the window of the picker", async () => {
    google.cachedToken = true;
    google.preopenWebWindow.mockReturnValue(null);

    expect(await googlePhotos.start()).toEqual({
      kind: "failed",
      reason: "popup-blocked"
    });
    expect(google.createSession).not.toHaveBeenCalled();
    expect(phases).toEqual([]);
    expect(library.busy).toBe(false);
  });

  it("closes the window when the picker could not be shown in it", async () => {
    google.cachedToken = true;
    google.createSession.mockRejectedValue(
      new PhotosPickerError(429, "RESOURCE_EXHAUSTED", "x")
    );

    expect(await googlePhotos.start()).toEqual({
      kind: "failed",
      reason: "too-many-sessions"
    });

    expect(webWindow.close).toHaveBeenCalledOnce();
  });

  it("opens no window for a tray that is full", async () => {
    google.cachedToken = true;
    await fillTray(0);

    expect(await googlePhotos.start()).toEqual({ kind: "tray-full" });
    expect(google.preopenWebWindow).not.toHaveBeenCalled();
  });

  describe("disconnect", () => {
    beforeEach(async () => {
      await googlePhotos.connect();
      phases = [];
      google.getAccessToken.mockClear();
    });

    it("revokes the access with the token it holds", async () => {
      google.cachedToken = true;

      expect(await googlePhotos.disconnect()).toBe("revoked");

      expect(google.revoke).toHaveBeenCalledOnce();
      expect(googlePhotos.connected).toBe(false);
      expect(phases).toEqual(["disconnecting", "idle"]);
    });

    it("does not claim an access is gone when its token has expired", async () => {
      // An hour later: only a Google window would get another token.
      google.cachedToken = false;

      expect(await googlePhotos.disconnect()).toBe("expired");

      expect(google.revoke).not.toHaveBeenCalled();
      expect(google.getAccessToken).not.toHaveBeenCalled();
      expect(googlePhotos.connected).toBe(false);
      expect(phases).toEqual([]);
    });

    it("stays connected, to try again, when Google did not revoke", async () => {
      google.cachedToken = true;
      google.revoke.mockResolvedValue({ outcome: "revoke-failed" });

      expect(await googlePhotos.disconnect()).toBe("revoke-failed");
      expect(googlePhotos.connected).toBe(true);

      google.revoke.mockResolvedValue({ outcome: "revoked" });
      expect(await googlePhotos.disconnect()).toBe("revoked");
      expect(googlePhotos.connected).toBe(false);
    });
  });
});
