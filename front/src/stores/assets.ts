import { defineStore } from "pinia";
import { computed, shallowReactive } from "vue";

import {
  DISPLAY_MAX_LONG_SIDE_PX,
  DISPLAY_SPARE_BYTES
} from "@/editor/constants";
import { createId } from "@/editor/id";
import { PROJECT_LIMITS } from "@/editor/project-schema";
import {
  bitmapBytes,
  decodeFull,
  encodeThumbnail,
  renditionSize,
  scaleBitmap,
  thumbnailSize
} from "@/editor/image-renditions";
import { decodePhotoRegion } from "@/editor/export/photo-decode";
import type { PhotoDecodePlan } from "@/editor/export/photo-decode";
import type { Asset, AssetSource } from "@/editor/types";

interface Entry {
  asset: Asset;
  /** Object URL of the JPEG thumbnail; it lives as long as the asset. */
  thumbnailUrl: string;
  /** The bitmap the photo is drawn from on the page, while it is decoded. */
  display: ImageBitmap | null;
  /** The decode of that bitmap in progress, shared by those who wait for it. */
  pending: Promise<ImageBitmap> | null;
  /** Nobody waits for the pending decode any more: it need not be made. */
  abandoned: boolean;
  /** Rank of the last use of the display bitmap: the highest is the latest. */
  usedAt: number;
}

/** A decoded image that is not registered yet: see `prepare`. */
export interface PreparedAsset {
  readonly asset: Asset;
  readonly thumbnail: Blob;
  /** The display bitmap, when it was asked for. */
  readonly display: ImageBitmap | null;
}

/** The display bitmap of a full decode: `full` itself when it is small enough. */
function toDisplay(full: ImageBitmap): Promise<ImageBitmap> {
  return scaleBitmap(full, renditionSize(full, DISPLAY_MAX_LONG_SIDE_PX));
}

/**
 * Source images of the document, with what is shown of them: a thumbnail for
 * the tray, and a reduced bitmap for the page, decoded when asked for and
 * closed on purpose (a decoded photo is tens of megabytes, which cannot be
 * left to the garbage collector on a phone).
 *
 * They are not part of the undo history: an item restored by undo still
 * finds its asset here.
 */
export const useAssetStore = defineStore("assets", () => {
  // Shallow: the entries hold blobs, bitmaps and promises, which must stay
  // raw. Thumbnails follow the map; display bitmaps are not reactive.
  const entries = shallowReactive(new Map<string, Entry>());

  let uses = 0;
  let lastDecode: Promise<unknown> = Promise.resolve();

  /** In the order they were added. */
  const assets = computed(() =>
    Array.from(entries.values(), entry => entry.asset)
  );

  /**
   * Runs a job that decodes an image in full once the jobs before it are
   * over: two full decodes at the same time are more than a phone can take.
   */
  function decodeInTurn<T>(job: () => Promise<T>): Promise<T> {
    const result = lastDecode.then(job);
    lastDecode = result.catch(() => undefined);
    return result;
  }

  /**
   * Decodes an image, in turn with the others, and registers nothing: what
   * a document being opened is made of is only registered once all of it
   * could be decoded. The one full decode gives the pixel size, the
   * thumbnail and, with `prime`, the display bitmap: for a photo that goes
   * onto the page at once, which would otherwise be decoded a second time.
   * `id` keeps the id of a saved asset. Rejects when the image cannot be
   * decoded.
   *
   * What comes back is registered with replaceAll, or given to discard.
   */
  async function prepare(
    blob: Blob,
    meta: {
      id?: string;
      name?: string;
      source?: AssetSource;
      sourceId?: string;
    } = {},
    options: { prime?: boolean } = {}
  ): Promise<PreparedAsset> {
    const decoded = await decodeInTurn(async () => {
      const full = await decodeFull(blob);
      let primed: ImageBitmap | null = null;
      try {
        const size = { width: full.width, height: full.height };
        const thumbnail = await encodeThumbnail(full, thumbnailSize(size));
        if (options.prime === true) primed = await toDisplay(full);
        return { size, thumbnail, display: primed };
      } finally {
        // A small image is its own display bitmap: it then stays open.
        if (primed !== full) full.close();
      }
    });
    const asset: Asset = {
      id: meta.id ?? createId(),
      blob,
      ...decoded.size,
      // No longer than a file may hold, or the document could not be saved.
      name: (meta.name ?? "").slice(0, PROJECT_LIMITS.nameLength),
      source: meta.source ?? "device",
      ...(meta.sourceId !== undefined && { sourceId: meta.sourceId })
    };
    return { asset, thumbnail: decoded.thumbnail, display: decoded.display };
  }

  function register(prepared: PreparedAsset): Asset {
    const { asset } = prepared;
    entries.set(asset.id, {
      asset,
      thumbnailUrl: URL.createObjectURL(prepared.thumbnail),
      display: prepared.display,
      pending: null,
      abandoned: false,
      usedAt: ++uses
    });
    return asset;
  }

  /** Registers an image: see prepare for what its decode gives. */
  async function add(
    blob: Blob,
    meta: { name?: string; source?: AssetSource; sourceId?: string } = {},
    options: { prime?: boolean } = {}
  ): Promise<Asset> {
    // The id is not the caller's to choose here: an import never replaces.
    const { name, source, sourceId } = meta;
    return register(
      await prepare(
        blob,
        {
          ...(name !== undefined && { name }),
          ...(source !== undefined && { source }),
          ...(sourceId !== undefined && { sourceId })
        },
        options
      )
    );
  }

  /** Closes what a prepared asset holds, when it will not be registered. */
  function discard(prepared: PreparedAsset): void {
    prepared.display?.close();
  }

  function get(id: string): Asset | undefined {
    return entries.get(id)?.asset;
  }

  function thumbnailUrl(id: string): string | undefined {
    return entries.get(id)?.thumbnailUrl;
  }

  function closeDisplay(entry: Entry): void {
    entry.display?.close();
    entry.display = null;
  }

  /**
   * The bitmap an asset is drawn from on the page, its long side reduced to
   * DISPLAY_MAX_LONG_SIDE_PX. It stays valid until trimDisplay, releaseDisplay
   * or remove closes it: whoever draws it says so through trimDisplay.
   */
  function display(id: string): Promise<ImageBitmap> {
    const entry = entries.get(id);
    if (!entry) return Promise.reject(new Error(`unknown asset: ${id}`));
    entry.usedAt = ++uses;
    // Asked for again: a decode that was given up and has not started yet
    // is wanted after all.
    entry.abandoned = false;
    if (entry.display) return Promise.resolve(entry.display);
    if (entry.pending) return entry.pending;

    const pending = decodeInTurn(async () => {
      // Its turn comes after every decode asked for before it: by then the
      // page it was for may have been left, and a full decode for nobody
      // would only keep the photos of the page shown waiting.
      if (entry.abandoned) throw new Error(`display abandoned: ${id}`);
      const full = await decodeFull(entry.asset.blob);
      let bitmap: ImageBitmap;
      try {
        bitmap = await toDisplay(full);
      } catch (error) {
        full.close();
        throw error;
      }
      if (bitmap !== full) full.close();
      if (entries.get(id) !== entry) {
        // Removed while it was being decoded: nobody would ever close it.
        bitmap.close();
        throw new Error(`unknown asset: ${id}`);
      }
      entry.display = bitmap;
      return bitmap;
    });
    entry.pending = pending;
    // A decode can fail for a passing reason (memory pressure on a phone): a
    // failure is not kept, so that the next request tries again.
    const settle = (): void => {
      if (entry.pending === pending) entry.pending = null;
    };
    pending.then(settle, settle);
    return pending;
  }

  /**
   * A part of the original of an asset, for a page that is exported: see
   * PhotoDecodePlan. It is decoded in turn with the other full decodes (a
   * display bitmap the canvas asks for again must not be decoded beside
   * it), and it is not kept: the caller closes it. Rejects for an unknown
   * asset and when the original cannot be decoded.
   */
  function exportBitmap(
    id: string,
    plan: PhotoDecodePlan
  ): Promise<ImageBitmap> {
    const entry = entries.get(id);
    if (!entry) return Promise.reject(new Error(`unknown asset: ${id}`));
    const { asset } = entry;
    return decodeInTurn(() => decodePhotoRegion(asset.blob, asset, plan));
  }

  /**
   * Gives up the decode of a display bitmap that is waiting for its turn:
   * the requests made for it are rejected without decoding anything, unless
   * display() asks for it again first. A decode that has already started
   * goes on to its end, and one that is not pending is left alone.
   */
  function abandonDisplay(id: string): void {
    const entry = entries.get(id);
    if (entry?.pending) entry.abandoned = true;
  }

  /**
   * Closes the display bitmaps that are not in `keep`, the least recently
   * used first, as far as needed for the others to fit in `spareBytes`. The
   * ones left make undoing a deletion or coming back to a page immediate.
   *
   * @param keep assets whose bitmap is being drawn, or is about to be
   */
  function trimDisplay(
    keep: ReadonlySet<string>,
    spareBytes: number = DISPLAY_SPARE_BYTES
  ): void {
    // What is on the screen now is the most recently used of all.
    const now = ++uses;
    const spare: { entry: Entry; bytes: number }[] = [];
    for (const [id, entry] of entries) {
      if (!entry.display) continue;
      if (keep.has(id)) entry.usedAt = now;
      else spare.push({ entry, bytes: bitmapBytes(entry.display) });
    }
    spare.sort((a, b) => b.entry.usedAt - a.entry.usedAt);
    let total = 0;
    for (const { entry, bytes } of spare) {
      total += bytes;
      if (total > spareBytes) closeDisplay(entry);
    }
  }

  /** Closes the display bitmap of an asset now; display() decodes it again. */
  function releaseDisplay(id: string): void {
    const entry = entries.get(id);
    if (entry) closeDisplay(entry);
  }

  function remove(id: string): void {
    const entry = entries.get(id);
    if (!entry) return;
    closeDisplay(entry);
    URL.revokeObjectURL(entry.thumbnailUrl);
    entries.delete(id);
  }

  /**
   * Removes every asset, then registers the given ones in order: another
   * document takes the place of the one that was open. Whoever draws a
   * bitmap must have let go of it before (see use-canvas-images).
   */
  function replaceAll(prepared: readonly PreparedAsset[]): void {
    for (const entry of entries.values()) {
      closeDisplay(entry);
      URL.revokeObjectURL(entry.thumbnailUrl);
      // A decode that waits for its turn is not made; one on its way finds
      // its entry gone, even if an asset of the same id took its place (the
      // same file opened again), and closes its bitmap.
      entry.abandoned = true;
    }
    entries.clear();
    for (const one of prepared) register(one);
  }

  return {
    assets,
    add,
    get,
    thumbnailUrl,
    display,
    exportBitmap,
    abandonDisplay,
    trimDisplay,
    releaseDisplay,
    remove,
    prepare,
    discard,
    replaceAll
  };
});
