import { defineStore } from "pinia";
import { shallowReactive } from "vue";

import { createId } from "@/editor/id";
import type { Asset } from "@/editor/types";

interface Entry {
  asset: Asset;
  url: string;
  image?: Promise<HTMLImageElement>;
}

/**
 * Source images of the document. They are not part of the undo history: an
 * item restored by undo still finds its asset here.
 */
export const useAssetStore = defineStore("assets", () => {
  // Shallow: the entries hold blobs and promises, which must stay raw.
  const entries = shallowReactive(new Map<string, Entry>());

  async function add(blob: Blob): Promise<Asset> {
    const bitmap = await createImageBitmap(blob);
    const asset: Asset = {
      id: createId(),
      blob,
      width: bitmap.width,
      height: bitmap.height
    };
    bitmap.close();
    entries.set(asset.id, { asset, url: URL.createObjectURL(blob) });
    return asset;
  }

  function get(id: string): Asset | undefined {
    return entries.get(id)?.asset;
  }

  function url(id: string): string | undefined {
    return entries.get(id)?.url;
  }

  /** The decoded image element of an asset, ready to be drawn on a canvas. */
  function image(id: string): Promise<HTMLImageElement> {
    const entry = entries.get(id);
    if (!entry) return Promise.reject(new Error(`unknown asset: ${id}`));
    if (entry.image) return entry.image;
    const pending = (async () => {
      const element = new Image();
      element.src = entry.url;
      await element.decode();
      return element;
    })();
    entry.image = pending;
    // A decode can fail for a passing reason (memory pressure on a phone): a
    // failure is not kept, so that the next request tries again.
    pending.catch(() => {
      if (entry.image === pending) delete entry.image;
    });
    return pending;
  }

  function remove(id: string): void {
    const entry = entries.get(id);
    if (!entry) return;
    URL.revokeObjectURL(entry.url);
    entries.delete(id);
  }

  return { add, get, url, image, remove };
});
