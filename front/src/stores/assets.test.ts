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

import { useAssetStore } from "./assets";

class FakeImage {
  static created = 0;
  /** Number of decodes that fail before one succeeds, for "flaky" images. */
  static failures = 0;
  src = "";

  constructor() {
    FakeImage.created++;
  }

  decode(): Promise<void> {
    const fails =
      this.src.includes("broken") ||
      (this.src.includes("flaky") && FakeImage.failures-- > 0);
    return fails
      ? Promise.reject(new Error("cannot decode"))
      : Promise.resolve();
  }
}

let store: ReturnType<typeof useAssetStore>;
let closed: number;
let revoked: string[];
let createObjectUrl: MockInstance<typeof URL.createObjectURL>;

beforeEach(() => {
  setActivePinia(createPinia());
  closed = 0;
  revoked = [];
  FakeImage.created = 0;
  FakeImage.failures = 0;
  let counter = 0;
  vi.stubGlobal("createImageBitmap", (blob: Blob) =>
    blob.size === 0
      ? Promise.reject(new Error("not an image"))
      : Promise.resolve({ width: 1600, height: 1200, close: () => closed++ })
  );
  vi.stubGlobal("Image", FakeImage);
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

describe("asset store", () => {
  it("adds a blob with its pixel size and an object URL", async () => {
    const blob = new Blob(["bytes"], { type: "image/jpeg" });
    const asset = await store.add(blob);

    expect(asset.blob).toBe(blob);
    expect(asset.width).toBe(1600);
    expect(asset.height).toBe(1200);
    expect(store.get(asset.id)).toBe(asset);
    expect(store.url(asset.id)).toBe("blob:test/image/jpeg/1");
    expect(closed).toBe(1);
  });

  it("gives every asset its own id", async () => {
    const first = await store.add(new Blob(["a"]));
    const second = await store.add(new Blob(["b"]));
    expect(first.id).not.toBe(second.id);
  });

  it("rejects a blob that cannot be decoded and stores nothing", async () => {
    await expect(store.add(new Blob([]))).rejects.toThrow("not an image");
    expect(createObjectUrl).not.toHaveBeenCalled();
  });

  it("returns undefined for an unknown asset", () => {
    expect(store.get("missing")).toBeUndefined();
    expect(store.url("missing")).toBeUndefined();
  });

  it("loads the image element once and caches it", async () => {
    const asset = await store.add(new Blob(["bytes"], { type: "image/png" }));
    const [first, second] = await Promise.all([
      store.image(asset.id),
      store.image(asset.id)
    ]);

    expect(first.src).toBe(store.url(asset.id));
    expect(second).toBe(first);
    expect(await store.image(asset.id)).toBe(first);
    expect(FakeImage.created).toBe(1);
  });

  it("rejects the image of an unknown or undecodable asset", async () => {
    await expect(store.image("missing")).rejects.toThrow("unknown asset");
    const asset = await store.add(new Blob(["bytes"], { type: "broken" }));
    await expect(store.image(asset.id)).rejects.toThrow("cannot decode");
  });

  it("tries again after a decode that failed", async () => {
    FakeImage.failures = 1;
    const asset = await store.add(new Blob(["bytes"], { type: "flaky" }));

    await expect(store.image(asset.id)).rejects.toThrow("cannot decode");
    const image = await store.image(asset.id);
    expect(image.src).toBe(store.url(asset.id));
    expect(FakeImage.created).toBe(2);
    // The image that decoded is the one kept from then on.
    expect(await store.image(asset.id)).toBe(image);
    expect(FakeImage.created).toBe(2);
  });

  it("shares one failure between the requests made while it was pending", async () => {
    FakeImage.failures = 1;
    const asset = await store.add(new Blob(["bytes"], { type: "flaky" }));
    const results = await Promise.allSettled([
      store.image(asset.id),
      store.image(asset.id)
    ]);

    expect(results.map(result => result.status)).toEqual([
      "rejected",
      "rejected"
    ]);
    expect(FakeImage.created).toBe(1);
  });

  it("revokes the URL and forgets a removed asset", async () => {
    const asset = await store.add(new Blob(["bytes"]));
    const url = store.url(asset.id);
    store.remove(asset.id);

    expect(revoked).toEqual([url]);
    expect(store.get(asset.id)).toBeUndefined();
    expect(store.url(asset.id)).toBeUndefined();
    await expect(store.image(asset.id)).rejects.toThrow("unknown asset");
  });

  it("ignores the removal of an unknown asset", () => {
    store.remove("missing");
    expect(revoked).toEqual([]);
  });
});
