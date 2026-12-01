import { computed, nextTick, onUnmounted, shallowReactive, watch } from "vue";
import type { ComputedRef } from "vue";

import { DISPLAY_RETRY_DELAYS_MS } from "@/editor/constants";
import type { Page } from "@/editor/types";
import { useAssetStore } from "@/stores/assets";

/**
 * The bitmaps the photos of the page shown are drawn from, by asset.
 *
 * Only that page has bitmaps here. The asset store, which owns them, closes
 * the ones it is told are no longer drawn, and a closed bitmap makes the
 * Konva draw throw: so a bitmap first leaves this map, the canvas renders
 * without it, and only then is the store told.
 */
export function useCanvasImages(page: ComputedRef<Page>): {
  images: ReadonlyMap<string, ImageBitmap>;
  /**
   * Resolves once every given asset of the page shown has been tried; the
   * ones that could be decoded are then in `images`.
   */
  ensure: (assetIds: Iterable<string>) => Promise<void>;
} {
  const assets = useAssetStore();

  const images = shallowReactive(new Map<string, ImageBitmap>());
  /** Requests on their way or fulfilled: every key of `images` is in here. */
  const loads = new Map<string, Promise<void>>();
  /** Failures in a row of the requests for an asset of the page. */
  const failures = new Map<string, number>();
  /** The next automatic request for an asset whose last one failed. */
  const retries = new Map<string, ReturnType<typeof setTimeout>>();
  let unmounted = false;

  /**
   * Assets of the photos on the page. An asset that is not registered is
   * left out: an item can be restored before its asset is there, and the
   * image is asked for when the asset shows up.
   */
  const needed = computed(() => {
    const ids = new Set<string>();
    for (const item of page.value.items) {
      if (item.type === "photo" && assets.get(item.assetId)) {
        ids.add(item.assetId);
      }
    }
    return ids;
  });

  function trimSoon(): void {
    // Once the canvas has rendered: until then a Konva node may still hold a
    // bitmap that has just left the map.
    void nextTick(() => assets.trimDisplay(new Set(loads.keys())));
  }

  function cancelRetry(assetId: string): void {
    clearTimeout(retries.get(assetId));
    retries.delete(assetId);
    failures.delete(assetId);
  }

  /**
   * Asks again later for an image of the page that could not be decoded.
   * Nothing else would: moving, resizing or cropping a photo does not change
   * what the page needs, and the photo would stay a grey box.
   */
  function retryLater(assetId: string): void {
    if (unmounted || retries.has(assetId) || !needed.value.has(assetId)) return;
    const failed = failures.get(assetId) ?? 0;
    const delay = DISPLAY_RETRY_DELAYS_MS[failed];
    if (delay === undefined) return;
    failures.set(assetId, failed + 1);
    retries.set(
      assetId,
      setTimeout(() => {
        retries.delete(assetId);
        if (needed.value.has(assetId)) void load(assetId);
      }, delay)
    );
  }

  /** Never rejects: a failure shows as an asset missing from `images`. */
  function load(assetId: string): Promise<void> {
    const known = loads.get(assetId);
    if (known) return known;
    const current = (): boolean => loads.get(assetId) === pending;
    const pending: Promise<void> = assets.display(assetId).then(
      bitmap => {
        if (current() && needed.value.has(assetId)) {
          images.set(assetId, bitmap);
          cancelRetry(assetId);
          return;
        }
        // Decoded for a page that was left meanwhile.
        if (current()) loads.delete(assetId);
        trimSoon();
      },
      () => {
        // A request given up for a page that was left is not one to make
        // again; any other is forgotten, so that it can be.
        if (!current()) return;
        loads.delete(assetId);
        retryLater(assetId);
      }
    );
    loads.set(assetId, pending);
    return pending;
  }

  // Runs on every change of what the page needs: photos added or removed,
  // another page, undo and redo. An image that could not be decoded is asked
  // for again here, and on its own after a while (see retryLater).
  watch(
    needed,
    ids => {
      let dropped = false;
      for (const assetId of images.keys()) {
        if (ids.has(assetId)) continue;
        images.delete(assetId);
        loads.delete(assetId);
        dropped = true;
      }
      // What is left of the page that was shown is still on its way. The
      // store decodes in turn: without a word, every photo of every page
      // passed through would be decoded in full before the first one of the
      // page shown.
      for (const assetId of loads.keys()) {
        if (ids.has(assetId)) continue;
        loads.delete(assetId);
        assets.abandonDisplay(assetId);
      }
      // Every asset with a retry on its way has failures counted.
      for (const assetId of failures.keys()) {
        if (!ids.has(assetId)) cancelRetry(assetId);
      }
      for (const assetId of ids) void load(assetId);
      if (dropped) trimSoon();
    },
    { immediate: true }
  );

  // The Konva nodes are destroyed by now.
  onUnmounted(() => {
    unmounted = true;
    for (const timer of retries.values()) clearTimeout(timer);
    retries.clear();
    failures.clear();
    images.clear();
    loads.clear();
    assets.trimDisplay(new Set());
  });

  async function ensure(assetIds: Iterable<string>): Promise<void> {
    await Promise.all(Array.from(assetIds, load));
  }

  return { images, ensure };
}
