import { createPinia, setActivePinia } from "pinia";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  vi
} from "vitest";

import {
  THUMBNAIL_JPEG_QUALITY,
  THUMBNAIL_SHORT_SIDE_PX
} from "@/editor/constants";
import type { Size } from "@/editor/types";

import { useAssetStore } from "./assets";

/** Like a real bitmap, it has no size any more once closed. */
class FakeBitmap {
  closes = 0;

  constructor(
    private readonly size: Size,
    readonly origin: "decode" | "resize"
  ) {
    bitmaps.push(this);
  }

  get width(): number {
    return this.closes > 0 ? 0 : this.size.width;
  }

  get height(): number {
    return this.closes > 0 ? 0 : this.size.height;
  }

  close(): void {
    this.closes++;
    if (this.origin === "decode") fullDecodesOpen--;
  }
}

interface FakeCanvas extends Size {
  calls: string[];
  encoded: { type: string; quality: number | undefined } | null;
}

/** Bytes of a 4032 x 3024 photo reduced for the page: 2048 x 1536. */
const DISPLAY_BYTES = 2048 * 1536 * 4;

let store: ReturnType<typeof useAssetStore>;
let bitmaps: FakeBitmap[];
let canvases: FakeCanvas[];
let sizes: Map<Blob, Size>;
/** Number of decodes of a blob that fail before one succeeds. */
let decodeFailures: Map<Blob, number>;
let failNextResize: boolean;
let failNextEncode: boolean;
let decodes: number;
let fullDecodesOpen: number;
let mostFullDecodesOpen: number;
let revoked: string[];
let createObjectUrl: MockInstance<typeof URL.createObjectURL>;

function tick(): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, 0));
}

function photo(width = 4032, height = 3024): Blob {
  const blob = new Blob([`${width}x${height}`], { type: "image/png" });
  sizes.set(blob, { width, height });
  return blob;
}

async function fakeCreateImageBitmap(
  source: Blob | FakeBitmap,
  options?: ImageBitmapOptions
): Promise<FakeBitmap> {
  // Decoding takes time: whatever may run meanwhile does.
  await tick();
  if (source instanceof FakeBitmap) {
    if (failNextResize) {
      failNextResize = false;
      throw new Error("cannot resize");
    }
    return new FakeBitmap(
      {
        width: options?.resizeWidth ?? source.width,
        height: options?.resizeHeight ?? source.height
      },
      "resize"
    );
  }
  const size = sizes.get(source);
  if (!size) throw new Error("not an image");
  decodes++;
  const failures = decodeFailures.get(source) ?? 0;
  if (failures > 0) {
    decodeFailures.set(source, failures - 1);
    throw new Error("cannot decode");
  }
  fullDecodesOpen++;
  mostFullDecodesOpen = Math.max(mostFullDecodesOpen, fullDecodesOpen);
  return new FakeBitmap(size, "decode");
}

function createFakeCanvas(): FakeCanvas & Record<string, unknown> {
  const canvas: FakeCanvas & Record<string, unknown> = {
    width: 0,
    height: 0,
    calls: [],
    encoded: null,
    getContext: () => ({
      set fillStyle(value: string) {
        canvas.calls.push(`fillStyle ${value}`);
      },
      set imageSmoothingQuality(value: string) {
        canvas.calls.push(`smoothing ${value}`);
      },
      fillRect: (...area: number[]) =>
        canvas.calls.push(`fillRect ${area.join()}`),
      drawImage: (image: FakeBitmap, ...area: number[]) =>
        canvas.calls.push(
          `drawImage ${image.width}x${image.height} ${area.join()}`
        )
    }),
    toBlob(
      callback: (blob: Blob | null) => void,
      type = "image/png",
      quality?: number
    ) {
      canvas.encoded = { type, quality };
      const failed = failNextEncode;
      failNextEncode = false;
      setTimeout(
        () => callback(failed ? null : new Blob(["thumbnail"], { type })),
        0
      );
    }
  };
  canvases.push(canvas);
  return canvas;
}

function openBitmaps(): FakeBitmap[] {
  return bitmaps.filter(bitmap => bitmap.closes === 0);
}

beforeEach(() => {
  setActivePinia(createPinia());
  bitmaps = [];
  canvases = [];
  sizes = new Map();
  decodeFailures = new Map();
  failNextResize = false;
  failNextEncode = false;
  decodes = 0;
  fullDecodesOpen = 0;
  mostFullDecodesOpen = 0;
  revoked = [];
  let counter = 0;
  vi.stubGlobal("createImageBitmap", fakeCreateImageBitmap);
  vi.stubGlobal("document", { createElement: createFakeCanvas });
  createObjectUrl = vi
    .spyOn(URL, "createObjectURL")
    .mockImplementation(
      blob => `blob:test/${(blob as Blob).type}/${++counter}`
    );
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(url => {
    revoked.push(url);
  });
  store = useAssetStore();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("asset store: add", () => {
  it("stores the blob with its name, source, pixel size and a thumbnail URL", async () => {
    const blob = photo();
    const asset = await store.add(blob, {
      name: "beach.png",
      source: "sample"
    });

    expect(asset.blob).toBe(blob);
    expect(asset.width).toBe(4032);
    expect(asset.height).toBe(3024);
    expect(asset.name).toBe("beach.png");
    expect(asset.source).toBe("sample");
    expect(store.get(asset.id)).toBe(asset);
    // The URL is the one of the JPEG thumbnail, not of the original.
    expect(store.thumbnailUrl(asset.id)).toBe("blob:test/image/jpeg/1");
    expect(createObjectUrl).toHaveBeenCalledTimes(1);
  });

  it("decodes the image once and closes that bitmap exactly once", async () => {
    await store.add(photo());

    expect(decodes).toBe(1);
    expect(bitmaps).toHaveLength(1);
    expect(bitmaps[0]?.closes).toBe(1);
  });

  it("names an image '' and takes it for a device photo by default", async () => {
    const asset = await store.add(photo());
    expect(asset.name).toBe("");
    expect(asset.source).toBe("device");
  });

  it("draws the thumbnail on white, at the tile size, as a JPEG", async () => {
    await store.add(photo());

    const [canvas] = canvases;
    expect(canvases).toHaveLength(1);
    expect(canvas?.width).toBe(427);
    expect(canvas?.height).toBe(THUMBNAIL_SHORT_SIDE_PX);
    expect(canvas?.calls).toEqual([
      "fillStyle #ffffff",
      "fillRect 0,0,427,320",
      "smoothing high",
      "drawImage 4032x3024 0,0,427,320"
    ]);
    expect(canvas?.encoded).toEqual({
      type: "image/jpeg",
      quality: THUMBNAIL_JPEG_QUALITY
    });
  });

  it("gives every asset its own id", async () => {
    const first = await store.add(photo());
    const second = await store.add(photo());
    expect(first.id).not.toBe(second.id);
  });

  it("rejects a blob that cannot be decoded and stores nothing", async () => {
    await expect(store.add(new Blob([]))).rejects.toThrow("not an image");

    expect(store.assets).toEqual([]);
    expect(createObjectUrl).not.toHaveBeenCalled();
    expect(bitmaps).toEqual([]);
  });

  it("rejects when the thumbnail cannot be encoded, and leaks nothing", async () => {
    failNextEncode = true;
    await expect(store.add(photo(), {}, { prime: true })).rejects.toThrow(
      "thumbnail could not be encoded"
    );

    expect(store.assets).toEqual([]);
    expect(createObjectUrl).not.toHaveBeenCalled();
    expect(bitmaps).toHaveLength(1);
    expect(bitmaps[0]?.closes).toBe(1);
  });

  it("rejects when the primed bitmap cannot be made, and leaks nothing", async () => {
    failNextResize = true;
    await expect(store.add(photo(), {}, { prime: true })).rejects.toThrow(
      "cannot resize"
    );

    expect(store.assets).toEqual([]);
    expect(createObjectUrl).not.toHaveBeenCalled();
    expect(openBitmaps()).toEqual([]);
    expect(bitmaps[0]?.closes).toBe(1);
  });

  it("keeps a display bitmap when primed, without a second decode", async () => {
    const asset = await store.add(photo(), {}, { prime: true });

    const [full, reduced] = bitmaps;
    expect(bitmaps).toHaveLength(2);
    expect(full?.closes).toBe(1);
    expect(reduced?.closes).toBe(0);
    expect(reduced?.width).toBe(2048);
    expect(reduced?.height).toBe(1536);

    expect(await store.display(asset.id)).toBe(reduced);
    expect(decodes).toBe(1);
  });

  it("keeps the decoded bitmap itself when a primed image is small enough", async () => {
    const asset = await store.add(photo(1600, 1200), {}, { prime: true });

    expect(bitmaps).toHaveLength(1);
    expect(bitmaps[0]?.closes).toBe(0);
    expect(await store.display(asset.id)).toBe(bitmaps[0]);
    // The pixel size was read before anything could close the bitmap.
    expect(asset.width).toBe(1600);
    expect(asset.height).toBe(1200);
  });

  it("lists the assets in the order they were added", async () => {
    const first = await store.add(photo(), { name: "first" });
    const second = await store.add(photo(), { name: "second" });
    const third = await store.add(photo(), { name: "third" });
    expect(store.assets).toEqual([first, second, third]);

    store.remove(second.id);
    const fourth = await store.add(photo(), { name: "fourth" });
    expect(store.assets).toEqual([first, third, fourth]);
  });

  it("returns undefined for an unknown asset", () => {
    expect(store.get("missing")).toBeUndefined();
    expect(store.thumbnailUrl("missing")).toBeUndefined();
  });
});

describe("asset store: display", () => {
  it("gives a bitmap with its long side reduced, and closes the full one", async () => {
    const asset = await store.add(photo());
    const bitmap = await store.display(asset.id);

    expect(bitmap.width).toBe(2048);
    expect(bitmap.height).toBe(1536);
    // One full decode for the import, one for the display bitmap.
    expect(decodes).toBe(2);
    expect(openBitmaps()).toEqual([bitmap]);
  });

  it("gives the decoded bitmap itself for a small image", async () => {
    const asset = await store.add(photo(1600, 1200));
    const bitmap = await store.display(asset.id);

    expect(bitmap.width).toBe(1600);
    expect(bitmap.height).toBe(1200);
    expect(openBitmaps()).toEqual([bitmap]);
  });

  it("decodes once and shares the request in progress", async () => {
    const asset = await store.add(photo());
    const [first, second] = await Promise.all([
      store.display(asset.id),
      store.display(asset.id)
    ]);

    expect(second).toBe(first);
    expect(await store.display(asset.id)).toBe(first);
    expect(decodes).toBe(2);
  });

  it("rejects for an unknown asset", async () => {
    await expect(store.display("missing")).rejects.toThrow("unknown asset");
  });

  it("tries again after a decode that failed", async () => {
    const blob = photo();
    const asset = await store.add(blob);
    decodeFailures.set(blob, 1);

    await expect(store.display(asset.id)).rejects.toThrow("cannot decode");
    const bitmap = await store.display(asset.id);
    expect(bitmap.width).toBe(2048);
    expect(decodes).toBe(3);
    // The bitmap that was decoded is the one kept from then on.
    expect(await store.display(asset.id)).toBe(bitmap);
    expect(decodes).toBe(3);
  });

  it("shares one failure between the requests made while it was pending", async () => {
    const blob = photo();
    const asset = await store.add(blob);
    decodeFailures.set(blob, 1);
    const results = await Promise.allSettled([
      store.display(asset.id),
      store.display(asset.id)
    ]);

    expect(results.map(result => result.status)).toEqual([
      "rejected",
      "rejected"
    ]);
    expect(decodes).toBe(2);
  });

  it("closes the full bitmap when it cannot be reduced, and tries again", async () => {
    const asset = await store.add(photo());
    failNextResize = true;

    await expect(store.display(asset.id)).rejects.toThrow("cannot resize");
    expect(openBitmaps()).toEqual([]);
    expect((await store.display(asset.id)).width).toBe(2048);
  });

  it("runs one full decode at a time", async () => {
    const first = await store.add(photo());
    const second = await store.add(photo());
    mostFullDecodesOpen = 0;

    // An import, three displays and a failure, all asked for at once.
    const broken = photo();
    decodeFailures.set(broken, 1);
    const results = await Promise.allSettled([
      store.display(first.id),
      store.add(broken),
      store.display(second.id),
      store.add(photo(), {}, { prime: true }),
      store.display(first.id)
    ]);

    expect(results.map(result => result.status)).toEqual([
      "fulfilled",
      "rejected",
      "fulfilled",
      "fulfilled",
      "fulfilled"
    ]);
    expect(mostFullDecodesOpen).toBe(1);
    expect(fullDecodesOpen).toBe(0);
  });

  it("closes a bitmap decoded for an asset removed meanwhile", async () => {
    const asset = await store.add(photo());
    const pending = store.display(asset.id);
    store.remove(asset.id);

    await expect(pending).rejects.toThrow("unknown asset");
    expect(openBitmaps()).toEqual([]);
  });
});

describe("asset store: abandonDisplay", () => {
  it("skips a decode that waits for its turn, and rejects its requests", async () => {
    const first = await store.add(photo());
    const second = await store.add(photo());
    decodes = 0;

    const shown = store.display(first.id);
    const left = store.display(second.id);
    store.abandonDisplay(second.id);

    await expect(left).rejects.toThrow("display abandoned");
    expect((await shown).width).toBe(2048);
    // Nothing was decoded for the photo nobody waits for.
    expect(decodes).toBe(1);
    expect(openBitmaps()).toEqual([await shown]);
  });

  it("lets the decodes asked for after it go first in effect", async () => {
    const assets = [
      await store.add(photo()),
      await store.add(photo()),
      await store.add(photo())
    ];
    decodes = 0;
    const order: string[] = [];
    const requests = assets.map(asset =>
      store.display(asset.id).then(
        () => order.push(`shown ${asset.id}`),
        () => order.push(`dropped ${asset.id}`)
      )
    );
    const [first, second, third] = assets.map(asset => asset.id);
    if (first === undefined || second === undefined) {
      throw new Error("the photos were not added");
    }
    store.abandonDisplay(first);
    store.abandonDisplay(second);

    await Promise.all(requests);
    expect(order).toEqual([
      `dropped ${first}`,
      `dropped ${second}`,
      `shown ${third}`
    ]);
    expect(decodes).toBe(1);
  });

  it("decodes after all when the bitmap is asked for again before its turn", async () => {
    const first = await store.add(photo());
    const second = await store.add(photo());
    decodes = 0;

    const shown = store.display(first.id);
    const left = store.display(second.id);
    store.abandonDisplay(second.id);
    const back = store.display(second.id);

    // The request that was given up is the one shared: both are served by
    // one decode.
    const bitmap = await back;
    expect(bitmap.width).toBe(2048);
    expect(await left).toBe(bitmap);
    await shown;
    expect(decodes).toBe(2);
  });

  it("decodes anew a bitmap asked for after its decode was skipped", async () => {
    const first = await store.add(photo());
    const second = await store.add(photo());
    const shown = store.display(first.id);
    const left = store.display(second.id);
    store.abandonDisplay(second.id);
    await expect(left).rejects.toThrow("display abandoned");
    await shown;
    decodes = 0;

    const bitmap = await store.display(second.id);
    expect(bitmap.width).toBe(2048);
    expect(decodes).toBe(1);
  });

  it("lets a decode that has started go on to its end", async () => {
    const asset = await store.add(photo());
    const pending = store.display(asset.id);
    // The job has taken its turn and is decoding.
    await tick();
    store.abandonDisplay(asset.id);

    const bitmap = await pending;
    expect(bitmap.width).toBe(2048);
    // The bitmap is kept like any other, and the next request finds it.
    expect(await store.display(asset.id)).toBe(bitmap);
    expect(openBitmaps()).toEqual([bitmap]);
  });

  it("ignores an asset that is unknown or has no decode pending", async () => {
    const asset = await store.add(photo());
    const bitmap = await store.display(asset.id);
    decodes = 0;

    store.abandonDisplay("missing");
    store.abandonDisplay(asset.id);

    expect(await store.display(asset.id)).toBe(bitmap);
    store.releaseDisplay(asset.id);
    // Not pending when it was abandoned: the next decode is made.
    store.abandonDisplay(asset.id);
    expect((await store.display(asset.id)).width).toBe(2048);
    expect(decodes).toBe(1);
  });
});

describe("asset store: trimDisplay", () => {
  async function addDisplayed(count: number): Promise<string[]> {
    const ids: string[] = [];
    for (let index = 0; index < count; index++) {
      const asset = await store.add(photo());
      await store.display(asset.id);
      ids.push(asset.id);
    }
    return ids;
  }

  async function isDecoded(id: string): Promise<boolean> {
    const before = decodes;
    await store.display(id);
    return decodes === before;
  }

  it("never closes a kept bitmap, whatever the budget", async () => {
    const ids = await addDisplayed(3);
    const kept = await Promise.all(ids.map(id => store.display(id)));

    store.trimDisplay(new Set(ids), 0);

    expect(kept.map(bitmap => bitmap.width)).toEqual([2048, 2048, 2048]);
    expect(openBitmaps()).toHaveLength(3);
  });

  it("keeps the others while they fit in the spare budget", async () => {
    await addDisplayed(3);

    store.trimDisplay(new Set(), 3 * DISPLAY_BYTES);
    expect(openBitmaps()).toHaveLength(3);

    // The default budget holds more than three reduced photos.
    store.trimDisplay(new Set());
    expect(openBitmaps()).toHaveLength(3);
  });

  it("closes the least recently used first beyond the budget", async () => {
    const [first, second, third] = await addDisplayed(3);
    // The first is asked for again: the second is now the oldest.
    const firstBitmap = await store.display(first ?? "");
    const thirdBitmap = await store.display(third ?? "");

    store.trimDisplay(new Set(), 2 * DISPLAY_BYTES);

    expect(openBitmaps()).toEqual([firstBitmap, thirdBitmap]);
    expect(await isDecoded(second ?? "")).toBe(false);
  });

  it("closes every other bitmap without a budget", async () => {
    const [first, second, third] = await addDisplayed(3);
    const kept = await store.display(second ?? "");

    store.trimDisplay(new Set([second ?? ""]), 0);

    expect(openBitmaps()).toEqual([kept]);
    expect(await isDecoded(second ?? "")).toBe(true);
    expect(await isDecoded(first ?? "")).toBe(false);
    expect(await isDecoded(third ?? "")).toBe(false);
  });

  it("counts a kept bitmap as used at the time it was kept", async () => {
    const [first, second, third] = await addDisplayed(3);

    // The first was asked for before the others, but it is still shown.
    store.trimDisplay(new Set([first ?? ""]), 2 * DISPLAY_BYTES);
    expect(openBitmaps()).toHaveLength(3);

    store.trimDisplay(new Set(), DISPLAY_BYTES);
    expect(await isDecoded(first ?? "")).toBe(true);
    expect(await isDecoded(second ?? "")).toBe(false);
    expect(await isDecoded(third ?? "")).toBe(false);
  });

  it("decodes again a bitmap that was closed", async () => {
    const [id = ""] = await addDisplayed(1);
    const before = await store.display(id);

    store.trimDisplay(new Set(), 0);
    expect(before.width).toBe(0);

    const after = await store.display(id);
    expect(after).not.toBe(before);
    expect(after.width).toBe(2048);
  });

  it("ignores assets that are unknown or have no bitmap", async () => {
    const asset = await store.add(photo());
    store.trimDisplay(new Set(["missing"]), 0);
    expect(store.get(asset.id)).toBe(asset);
    expect(openBitmaps()).toEqual([]);
  });
});

describe("asset store: releaseDisplay and remove", () => {
  it("closes one display bitmap at once and decodes it again later", async () => {
    const asset = await store.add(photo(), {}, { prime: true });
    const bitmap = await store.display(asset.id);

    store.releaseDisplay(asset.id);
    expect(bitmap.width).toBe(0);
    expect(store.get(asset.id)).toBe(asset);
    expect(revoked).toEqual([]);

    expect(await store.display(asset.id)).not.toBe(bitmap);
    store.releaseDisplay("missing");
  });

  it("closes the display bitmap, revokes the thumbnail URL and forgets a removed asset", async () => {
    const asset = await store.add(photo(), {}, { prime: true });
    const url = store.thumbnailUrl(asset.id);
    store.remove(asset.id);

    expect(openBitmaps()).toEqual([]);
    expect(revoked).toEqual([url]);
    expect(store.get(asset.id)).toBeUndefined();
    expect(store.thumbnailUrl(asset.id)).toBeUndefined();
    expect(store.assets).toEqual([]);
    await expect(store.display(asset.id)).rejects.toThrow("unknown asset");
  });

  it("ignores the removal of an unknown asset", () => {
    store.remove("missing");
    expect(revoked).toEqual([]);
  });
});
