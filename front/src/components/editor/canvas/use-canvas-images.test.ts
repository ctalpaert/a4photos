import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  computed,
  createRenderer,
  defineComponent,
  nextTick,
  shallowReactive,
  shallowRef
} from "vue";
import type { ShallowRef } from "vue";

import { DISPLAY_RETRY_DELAYS_MS } from "@/editor/constants";
import type { Item, Page } from "@/editor/types";

import { useCanvasImages } from "./use-canvas-images";

interface FakeBitmap {
  assetId: string;
  width: number;
}

/** Stands for the asset store: what it is asked, and in which order. */
const fake = {
  registered: shallowReactive(new Set<string>()),
  bitmaps: new Map<string, FakeBitmap>(),
  failing: new Set<string>(),
  /** Decodes held back until the test lets them go, by asset. */
  held: new Map<string, () => void>(),
  /**
   * Held decodes that wait for their turn and have not started: like the
   * store, one of them that was given up rejects when it is let go.
   */
  queued: new Set<string>(),
  abandoned: new Set<string>(),
  displayed: [] as string[],
  events: [] as string[]
};

vi.mock("@/stores/assets", () => ({
  useAssetStore: () => ({
    get: (id: string) => (fake.registered.has(id) ? { id } : undefined),
    async display(id: string): Promise<FakeBitmap> {
      fake.displayed.push(id);
      // Asked for again, it is wanted after all.
      fake.abandoned.delete(id);
      const release = fake.held.get(id);
      if (release) {
        // The requests for one asset share its decode: let go together.
        await new Promise<void>(resolve =>
          fake.held.set(id, () => {
            release();
            resolve();
          })
        );
      }
      if (fake.queued.has(id) && fake.abandoned.has(id)) {
        throw new Error("display abandoned");
      }
      if (fake.failing.has(id)) throw new Error("cannot decode");
      const bitmap = fake.bitmaps.get(id) ?? { assetId: id, width: 2048 };
      fake.bitmaps.set(id, bitmap);
      return bitmap;
    },
    abandonDisplay(id: string): void {
      fake.events.push(`abandon ${id}`);
      fake.abandoned.add(id);
    },
    trimDisplay(keep: ReadonlySet<string>): void {
      fake.events.push(`trim ${[...keep].sort().join()}`);
    }
  })
}));

// A renderer that draws nothing: enough to run a component, with its
// scheduler and its lifecycle, where there is no DOM.
const { createApp } = createRenderer<object, object>({
  patchProp: () => undefined,
  insert: () => undefined,
  remove: () => undefined,
  createElement: () => ({}),
  createText: () => ({}),
  createComment: () => ({}),
  setText: () => undefined,
  setElementText: () => undefined,
  parentNode: () => null,
  nextSibling: () => null
});

function photo(assetId: string, x = 0): Item {
  return {
    id: `item-${assetId}`,
    type: "photo",
    assetId,
    x,
    y: 0,
    width: 100,
    height: 75,
    rotation: 0,
    crop: { x: 0, y: 0, width: 4032, height: 3024 }
  };
}

function text(id: string): Item {
  return {
    id,
    type: "text",
    text: "Hello",
    x: 0,
    y: 0,
    width: 100,
    height: 10,
    rotation: 0,
    fontFamily: "Roboto",
    fontSize: 24,
    color: "#222222",
    align: "left",
    bold: false,
    italic: false
  };
}

function pageOf(id: string, ...items: Item[]): Page {
  return { id, orientation: "portrait", items };
}

interface Mounted {
  page: ShallowRef<Page>;
  images: ReadonlyMap<string, unknown>;
  ensure: (assetIds: Iterable<string>) => Promise<void>;
  unmount: () => void;
}

// A component left mounted would go on asking the store in the next test.
const unmounts = new Set<() => void>();

function mount(initial: Page): Mounted {
  const page = shallowRef(initial);
  let canvasImages: ReturnType<typeof useCanvasImages> | undefined;
  const app = createApp(
    defineComponent({
      setup() {
        const used = useCanvasImages(computed(() => page.value));
        canvasImages = used;
        // What the canvas does: its nodes take the bitmaps of the map.
        return () => {
          fake.events.push(`render ${[...used.images.keys()].sort().join()}`);
          return null;
        };
      }
    })
  );
  app.mount({});
  if (!canvasImages) throw new Error("the component was not set up");
  const { images, ensure } = canvasImages;
  const unmount = (): void => {
    if (unmounts.delete(unmount)) app.unmount();
  };
  unmounts.add(unmount);
  return { page, images, ensure, unmount };
}

/** Lets the scheduler, the decodes and what follows them run to their end. */
async function settle(): Promise<void> {
  await nextTick();
  await new Promise(resolve => setTimeout(resolve, 0));
  await nextTick();
}

function keys(images: ReadonlyMap<string, unknown>): string[] {
  return [...images.keys()].sort();
}

beforeEach(() => {
  fake.registered.clear();
  for (const id of ["a", "b", "c", "d"]) fake.registered.add(id);
  fake.bitmaps.clear();
  fake.failing.clear();
  fake.held.clear();
  fake.queued.clear();
  fake.abandoned.clear();
  fake.displayed = [];
  fake.events = [];
});

afterEach(() => {
  for (const unmount of unmounts) unmount();
  vi.useRealTimers();
});

/** Lets go of a decode that was held back. */
function release(assetId: string): void {
  fake.held.get(assetId)?.();
  fake.held.delete(assetId);
}

/** Like settle, where the timers are faked: no time passes. */
async function flush(): Promise<void> {
  await nextTick();
  await vi.advanceTimersByTimeAsync(0);
  await nextTick();
}

function requestsFor(assetId: string): number {
  return fake.displayed.filter(id => id === assetId).length;
}

const [FIRST_RETRY_MS = 0, SECOND_RETRY_MS = 0] = DISPLAY_RETRY_DELAYS_MS;
const ALL_RETRIES_MS = DISPLAY_RETRY_DELAYS_MS.reduce(
  (total, delay) => total + delay,
  0
);

describe("useCanvasImages", () => {
  it("loads the bitmap of every photo of the page, once for each asset", async () => {
    const { images } = mount(
      pageOf("1", photo("a"), text("t"), photo("b"), {
        ...photo("a"),
        id: "again"
      })
    );
    expect(keys(images)).toEqual([]);

    await settle();
    expect(keys(images)).toEqual(["a", "b"]);
    expect(images.get("a")).toBe(fake.bitmaps.get("a"));
    expect(fake.displayed).toEqual(["a", "b"]);
    expect(fake.events.at(-1)).toBe("render a,b");
  });

  it("does not ask again, nor tell the store, when the photos only change", async () => {
    const { page, images } = mount(pageOf("1", photo("a"), photo("b")));
    await settle();

    page.value = pageOf("1", photo("a", 40), photo("b", 20), text("t"));
    await settle();

    expect(keys(images)).toEqual(["a", "b"]);
    expect(fake.displayed).toEqual(["a", "b"]);
    expect(fake.events.filter(event => event.startsWith("trim"))).toEqual([]);
  });

  it("asks for an image when its asset shows up", async () => {
    fake.registered.delete("a");
    const { images } = mount(pageOf("1", photo("a")));
    await settle();
    expect(fake.displayed).toEqual([]);

    fake.registered.add("a");
    await settle();
    expect(fake.displayed).toEqual(["a"]);
    expect(keys(images)).toEqual(["a"]);
  });

  it("drops the bitmaps of the page left, and tells the store once the canvas has rendered", async () => {
    const { page, images } = mount(pageOf("1", photo("a"), photo("b")));
    await settle();
    fake.events = [];

    page.value = pageOf("2", photo("b"), photo("c"));
    await nextTick();
    // The canvas has rendered without the bitmap that left; the store has
    // not been told yet.
    expect(fake.events).toEqual(["render b"]);

    await settle();
    expect(keys(images)).toEqual(["b", "c"]);
    expect(fake.events).toEqual(["render b", "trim b,c", "render b,c"]);
  });

  it("brings back at once the photo of an undone deletion", async () => {
    const { page, images } = mount(pageOf("1", photo("a"), photo("b")));
    await settle();
    const bitmap = images.get("a");

    page.value = pageOf("1", photo("b"));
    await settle();
    expect(keys(images)).toEqual(["b"]);
    expect(fake.events).toContain("trim b");

    page.value = pageOf("1", photo("a"), photo("b"));
    await settle();
    expect(images.get("a")).toBe(bitmap);
    expect(fake.displayed).toEqual(["a", "b", "a"]);
  });

  it("drops the bitmap of an asset that left the store", async () => {
    const { images } = mount(pageOf("1", photo("a"), photo("b")));
    await settle();

    fake.registered.delete("a");
    await settle();
    expect(keys(images)).toEqual(["b"]);
    expect(fake.events).toContain("trim b");
  });

  it("asks again at the next change of the page for an image that failed", async () => {
    fake.failing.add("a");
    const { page, images } = mount(pageOf("1", photo("a"), photo("b")));
    await settle();
    expect(keys(images)).toEqual(["b"]);
    expect(fake.displayed).toEqual(["a", "b"]);

    fake.failing.delete("a");
    page.value = pageOf("1", photo("a", 10), photo("b"));
    await settle();
    expect(keys(images)).toEqual(["a", "b"]);
    expect(fake.displayed).toEqual(["a", "b", "a"]);
  });

  it("leaves out a bitmap decoded for a page left meanwhile, and tells the store", async () => {
    fake.held.set("a", () => undefined);
    const { page, images } = mount(pageOf("1", photo("a")));
    await settle();

    page.value = pageOf("2", photo("b"));
    await settle();
    fake.events = [];
    fake.held.get("a")?.();
    fake.held.delete("a");
    await settle();

    expect(keys(images)).toEqual(["b"]);
    expect(fake.events).toEqual(["trim b"]);

    // Back on the page, the image is asked for anew.
    page.value = pageOf("1", photo("a"));
    await settle();
    expect(keys(images)).toEqual(["a"]);
    expect(fake.displayed).toEqual(["a", "b", "a"]);
  });

  describe("decodes on their way when the page is left", () => {
    it("gives up the ones nobody waits for any more", async () => {
      vi.useFakeTimers();
      for (const id of ["a", "b"]) {
        fake.held.set(id, () => undefined);
        fake.queued.add(id);
      }
      const { page, images } = mount(pageOf("1", photo("a"), photo("b")));
      await flush();

      page.value = pageOf("2", photo("b"), photo("c"));
      await flush();
      // The photo of both pages is still wanted.
      expect(fake.events.filter(event => event.startsWith("abandon"))).toEqual([
        "abandon a"
      ]);

      release("a");
      release("b");
      await flush();
      expect(keys(images)).toEqual(["b", "c"]);
      // Given up is not failed: it is not asked for again on its own.
      await vi.advanceTimersByTimeAsync(2 * ALL_RETRIES_MS);
      expect(fake.displayed).toEqual(["a", "b", "c"]);
    });

    it("gives up every page passed through, and asks anew on the way back", async () => {
      for (const id of ["a", "b", "c"]) {
        fake.held.set(id, () => undefined);
        fake.queued.add(id);
      }
      const { page, images } = mount(pageOf("1", photo("a")));
      await settle();
      page.value = pageOf("2", photo("b"));
      await settle();
      page.value = pageOf("3", photo("c"));
      await settle();
      page.value = pageOf("4", photo("d"));
      await settle();

      expect(fake.events.filter(event => event.startsWith("abandon"))).toEqual([
        "abandon a",
        "abandon b",
        "abandon c"
      ]);
      expect(keys(images)).toEqual(["d"]);

      for (const id of ["a", "b", "c"]) release(id);
      await settle();
      expect(keys(images)).toEqual(["d"]);

      page.value = pageOf("1", photo("a"));
      await settle();
      expect(keys(images)).toEqual(["a"]);
      expect(fake.displayed).toEqual(["a", "b", "c", "d", "a"]);
    });

    it("keeps the one asked for again before its turn came", async () => {
      fake.held.set("a", () => undefined);
      fake.queued.add("a");
      const { page, images } = mount(pageOf("1", photo("a")));
      await settle();
      page.value = pageOf("2", photo("b"));
      await settle();
      page.value = pageOf("1", photo("a"));
      await settle();
      expect(fake.displayed).toEqual(["a", "b", "a"]);

      release("a");
      await settle();
      expect(keys(images)).toEqual(["a"]);
      // The bitmap is drawn: the request made for the first visit, which
      // also got it, must not have it closed.
      expect(fake.events.filter(event => event.startsWith("trim")).at(-1)).toBe(
        "trim a"
      );
    });

    it("gives up nothing while the photos of the page only change", async () => {
      fake.held.set("b", () => undefined);
      const { page } = mount(pageOf("1", photo("a"), photo("b")));
      await settle();

      page.value = pageOf("1", photo("a", 40), photo("b", 20));
      await settle();
      page.value = pageOf("1", photo("a", 40), photo("b", 20), photo("c"));
      await settle();

      expect(fake.events.filter(event => event.startsWith("abandon"))).toEqual(
        []
      );
    });

    it("gives up the decode of a photo deleted before it was shown", async () => {
      fake.held.set("b", () => undefined);
      const { page } = mount(pageOf("1", photo("a"), photo("b")));
      await settle();

      page.value = pageOf("1", photo("a"));
      await settle();

      expect(fake.events).toContain("abandon b");
    });
  });

  describe("an image that could not be decoded", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    it("is asked for again on its own, although nothing changes on the page", async () => {
      fake.failing.add("a");
      const { images } = mount(pageOf("1", photo("a"), photo("b")));
      await flush();
      expect(keys(images)).toEqual(["b"]);

      // Nothing is added to the page or removed from it meanwhile: a photo
      // that is only moved or resized does not change what the page needs.
      await vi.advanceTimersByTimeAsync(FIRST_RETRY_MS - 1);
      expect(requestsFor("a")).toBe(1);
      fake.failing.delete("a");
      await vi.advanceTimersByTimeAsync(1);
      await flush();

      expect(requestsFor("a")).toBe(2);
      expect(keys(images)).toEqual(["a", "b"]);
      // Decoded: there is nothing left to ask for.
      await vi.advanceTimersByTimeAsync(2 * ALL_RETRIES_MS);
      expect(requestsFor("a")).toBe(2);
    });

    it("waits longer after each failure, then stops", async () => {
      fake.failing.add("a");
      const { images } = mount(pageOf("1", photo("a")));
      await flush();

      await vi.advanceTimersByTimeAsync(FIRST_RETRY_MS);
      expect(requestsFor("a")).toBe(2);
      await vi.advanceTimersByTimeAsync(SECOND_RETRY_MS - 1);
      expect(requestsFor("a")).toBe(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(requestsFor("a")).toBe(3);

      await vi.advanceTimersByTimeAsync(10 * ALL_RETRIES_MS);
      expect(requestsFor("a")).toBe(1 + DISPLAY_RETRY_DELAYS_MS.length);
      expect(keys(images)).toEqual([]);
    });

    it("is still asked for at a change of the page once the retries are spent", async () => {
      fake.failing.add("a");
      const { page, images } = mount(pageOf("1", photo("a")));
      await flush();
      await vi.advanceTimersByTimeAsync(10 * ALL_RETRIES_MS);
      const spent = requestsFor("a");

      fake.failing.delete("a");
      page.value = pageOf("1", photo("a"), photo("b"));
      await flush();

      expect(requestsFor("a")).toBe(spent + 1);
      expect(keys(images)).toEqual(["a", "b"]);
    });

    it("starts counting anew once the image was decoded", async () => {
      fake.failing.add("a");
      const { page } = mount(pageOf("1", photo("a")));
      await flush();
      fake.failing.delete("a");
      await vi.advanceTimersByTimeAsync(FIRST_RETRY_MS);
      await flush();
      expect(requestsFor("a")).toBe(2);

      // Closed by the store and asked for again later, it fails anew.
      page.value = pageOf("2", photo("b"));
      await flush();
      fake.failing.add("a");
      page.value = pageOf("1", photo("a"));
      await flush();
      await vi.advanceTimersByTimeAsync(10 * ALL_RETRIES_MS);

      expect(requestsFor("a")).toBe(3 + DISPLAY_RETRY_DELAYS_MS.length);
    });

    it("is not asked for again once its page was left", async () => {
      fake.failing.add("a");
      const { page } = mount(pageOf("1", photo("a")));
      await flush();

      page.value = pageOf("2", photo("b"));
      await flush();
      await vi.advanceTimersByTimeAsync(10 * ALL_RETRIES_MS);

      expect(requestsFor("a")).toBe(1);
    });

    it("gets all its retries again on a later visit of its page", async () => {
      fake.failing.add("a");
      const { page } = mount(pageOf("1", photo("a")));
      await flush();
      await vi.advanceTimersByTimeAsync(10 * ALL_RETRIES_MS);
      page.value = pageOf("2", photo("b"));
      await flush();

      page.value = pageOf("1", photo("a"));
      await flush();
      await vi.advanceTimersByTimeAsync(10 * ALL_RETRIES_MS);

      expect(requestsFor("a")).toBe(2 * (1 + DISPLAY_RETRY_DELAYS_MS.length));
    });

    it("is not asked for again after the canvas was unmounted", async () => {
      fake.failing.add("a");
      const { unmount } = mount(pageOf("1", photo("a")));
      await flush();

      unmount();
      await vi.advanceTimersByTimeAsync(10 * ALL_RETRIES_MS);

      expect(requestsFor("a")).toBe(1);
    });

    it("does not make ensure wait for the retries", async () => {
      fake.failing.add("a");
      const { images, ensure } = mount(pageOf("1", photo("a")));

      // No time passes: one attempt, and the failure is known.
      await expect(ensure(["a"])).resolves.toBeUndefined();
      expect(keys(images)).toEqual([]);
      expect(requestsFor("a")).toBe(1);

      // A failed attempt of ensure does not add a second retry.
      await ensure(["a"]);
      expect(requestsFor("a")).toBe(2);
      await vi.advanceTimersByTimeAsync(FIRST_RETRY_MS);
      expect(requestsFor("a")).toBe(3);
      await vi.advanceTimersByTimeAsync(SECOND_RETRY_MS - 1);
      expect(requestsFor("a")).toBe(3);
    });
  });

  it("keeps a bitmap on its way in what the store must not close", async () => {
    const { page } = mount(pageOf("1", photo("a")));
    await settle();
    fake.held.set("c", () => undefined);

    page.value = pageOf("2", photo("b"), photo("c"));
    await settle();

    expect(fake.events).toContain("trim b,c");
  });

  describe("ensure", () => {
    it("resolves once every image was tried, the decoded ones being in the map", async () => {
      fake.failing.add("b");
      const { images, ensure } = mount(pageOf("1", photo("a"), photo("b")));

      await expect(ensure(["a", "b"])).resolves.toBeUndefined();
      expect(keys(images)).toEqual(["a"]);
      // The requests made when the page was shown are the ones waited for.
      expect(fake.displayed).toEqual(["a", "b"]);
    });

    it("tries again an image that failed", async () => {
      fake.failing.add("a");
      const { images, ensure } = mount(pageOf("1", photo("a")));
      await settle();

      fake.failing.delete("a");
      await ensure(["a"]);
      expect(keys(images)).toEqual(["a"]);
      expect(fake.displayed).toEqual(["a", "a"]);
    });

    it("leaves out an asset that is unknown or not on the page", async () => {
      fake.failing.add("missing");
      const { images, ensure } = mount(pageOf("1", photo("a")));

      await ensure(["a", "missing", "d"]);
      expect(keys(images)).toEqual(["a"]);
    });
  });

  it("lets go of every bitmap when the canvas is unmounted", async () => {
    const { images, unmount } = mount(pageOf("1", photo("a"), photo("b")));
    await settle();
    fake.events = [];

    unmount();
    await settle();
    expect(keys(images)).toEqual([]);
    expect(fake.events).toEqual(["trim "]);
  });

  it("stores nothing that is decoded after the canvas was unmounted", async () => {
    fake.held.set("a", () => undefined);
    const { images, unmount } = mount(pageOf("1", photo("a")));
    await settle();

    unmount();
    await settle();
    fake.events = [];
    fake.held.get("a")?.();
    await settle();

    expect(keys(images)).toEqual([]);
    expect(fake.events).toEqual(["trim "]);
  });
});
