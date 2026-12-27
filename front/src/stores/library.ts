import { defineStore } from "pinia";
import { computed, ref, shallowReactive, watch } from "vue";

import { MAX_TRAY_PHOTOS } from "@/editor/constants";
import { isOnPage, pageSize } from "@/editor/geometry";
import type { Asset, AssetSource, Point } from "@/editor/types";
import type { PhotoCandidate, PhotoSource } from "@/services/photo-sources";

import { useAssetStore } from "./assets";
import { useDocumentStore } from "./document";
import { useEditorUiStore } from "./editor-ui";
import { useViewStore } from "./view";

/** A photo of the tray. */
export interface TrayPhoto {
  asset: Asset;
  thumbnailUrl: string;
  /** Number of items, over all pages, that show the photo. */
  usage: number;
}

export interface ImportProgress {
  /** The user is choosing at the source, then the photos are read one by one. */
  phase: "picking" | "reading";
  done: number;
  total: number;
}

export interface ImportReport {
  /** The user backed out, or another import was running: nothing was done. */
  cancelled: boolean;
  added: number;
  /** Photos that were in the tray already. */
  duplicates: number;
  /** Photos that could not be read or decoded. */
  failed: number;
  /** Photos left out because the tray was full. */
  skipped: number;
  /** Photos left out because the user stopped the import before their turn. */
  stopped: number;
  /** The item made of the photo, when a single one was picked. */
  placedItemId: string | null;
}

/**
 * Lets the browser paint the progress and the new thumbnail between two
 * photos. Stores also run where there are no frames (unit tests), and a
 * page that is not shown gets none: the import must not wait for one there.
 */
function nextFrame(): Promise<void> {
  if (typeof requestAnimationFrame !== "function" || document.hidden) {
    return Promise.resolve();
  }
  return new Promise(resolve => {
    requestAnimationFrame(() => resolve());
  });
}

/**
 * The photo tray: what is imported, what the tray shows, and how a photo of
 * the tray gets onto the page. It ties the assets to the document; neither
 * of them knows the other.
 */
export const useLibraryStore = defineStore("library", () => {
  const assetStore = useAssetStore();
  const documentStore = useDocumentStore();
  const editorUi = useEditorUiStore();
  const view = useViewStore();

  /**
   * Photos removed from the tray whose asset is still there: undo or redo
   * can bring back an item that shows it, and that item needs its image.
   */
  const hidden = shallowReactive(new Set<string>());

  /** The ids of `hidden`, for what is kept of the work in progress. */
  const hiddenIds = computed(() => Array.from(hidden));

  const progress = ref<ImportProgress | null>(null);
  /**
   * No import can start: the document is being replaced (opened, restored),
   * and a photo that came in meanwhile would land in either of the two.
   */
  const locked = ref(false);
  const busy = computed(() => progress.value !== null || locked.value);
  /** Aborted when the user stops the import that is reading its photos. */
  let stop: AbortController | null = null;

  const usage = computed<ReadonlyMap<string, number>>(() => {
    const counts = new Map<string, number>();
    for (const page of documentStore.pages) {
      for (const item of page.items) {
        if (item.type !== "photo") continue;
        counts.set(item.assetId, (counts.get(item.assetId) ?? 0) + 1);
      }
    }
    return counts;
  });

  /**
   * The tray, in the order the photos were imported: every photo that was
   * not removed from it, and every photo a page shows.
   */
  const photos = computed<TrayPhoto[]>(() => {
    const tray: TrayPhoto[] = [];
    for (const asset of assetStore.assets) {
      const count = usage.value.get(asset.id) ?? 0;
      if (count === 0 && hidden.has(asset.id)) continue;
      const thumbnailUrl = assetStore.thumbnailUrl(asset.id);
      if (thumbnailUrl === undefined) continue;
      tray.push({ asset, thumbnailUrl, usage: count });
    }
    return tray;
  });

  // A removed photo that undo or redo puts on a page again is back in the
  // tray for good: it stays when its item is deleted once more.
  watch(
    usage,
    counts => {
      for (const id of hidden) {
        if (counts.has(id)) hidden.delete(id);
      }
    },
    { flush: "sync" }
  );

  /** Photos the tray can still take. */
  const freeSlots = computed(() =>
    Math.max(0, MAX_TRAY_PHOTOS - photos.value.length)
  );

  /** Frees the removed photos that nothing can bring back any more. */
  function purge(): void {
    for (const id of hidden) {
      if (documentStore.referencesAsset(id)) continue;
      hidden.delete(id);
      assetStore.remove(id);
    }
  }

  /**
   * Removes a photo from the tray. Only a photo that is on no page can go;
   * returns false otherwise.
   */
  function remove(assetId: string): boolean {
    if (!assetStore.get(assetId) || usage.value.has(assetId)) return false;
    hidden.add(assetId);
    assetStore.releaseDisplay(assetId);
    purge();
    return true;
  }

  /**
   * Puts a photo of the tray on the page shown and selects it: centred on
   * `at` (page millimetres), or at the default place of a new photo. Returns
   * the id of the item, or null for an unknown photo and for a page that
   * has as many items as a file may hold.
   */
  function place(assetId: string, at?: Point): string | null {
    const asset = assetStore.get(assetId);
    if (!asset || !documentStore.canAddItem) return null;
    editorUi.settleEdits();
    // The default place is around the middle of the page, which a zoomed
    // view may not show; a photo dropped at a point is under the pointer.
    if (!at) view.zoomToFit();
    const itemId = documentStore.addPhoto(
      asset.id,
      asset.width,
      asset.height,
      at ? { centre: at, snapToGrid: editorUi.gridEnabled } : undefined
    );
    editorUi.closePhotoDialog();
    return itemId;
  }

  /**
   * Drops a photo at a point of the browser viewport: on the page, centred
   * there; on the work area around the page, at the default place, the wish
   * to add it being clear; anywhere else nothing is added (null).
   */
  function placeAtClient(assetId: string, client: Point): string | null {
    const point = editorUi.pageFromClient(client);
    if (!point) return null;
    const page = pageSize(documentStore.currentPage.orientation);
    return place(assetId, isOnPage(point, page) ? point : undefined);
  }

  /**
   * The asset of a photo that was imported before. A source that names its
   * photos tells by the name alone, before the photo is fetched; for the
   * others the file has to be read: same name, same number of bytes.
   */
  function findDuplicate(
    source: AssetSource,
    candidate: PhotoCandidate,
    blob: Blob | null
  ): Asset | undefined {
    return assetStore.assets.find(asset => {
      if (asset.source !== source) return false;
      if (candidate.sourceId !== undefined) {
        return asset.sourceId === candidate.sourceId;
      }
      return (
        blob !== null &&
        asset.sourceId === undefined &&
        asset.name === candidate.name &&
        asset.blob.size === blob.size
      );
    });
  }

  /**
   * Lets the user choose photos at a source and adds them to the tray, one
   * at a time: each photo is fully decoded once, which takes tens of
   * megabytes. A single photo goes straight onto the page; several only
   * fill the tray, where they would otherwise pile up on the page.
   *
   * A failure of the source itself is rethrown; a photo that cannot be read
   * is counted and the others are kept.
   */
  async function importFrom(source: PhotoSource): Promise<ImportReport> {
    const report: ImportReport = {
      cancelled: false,
      added: 0,
      duplicates: 0,
      failed: 0,
      skipped: 0,
      stopped: 0,
      placedItemId: null
    };
    if (busy.value) return { ...report, cancelled: true };

    progress.value = { phase: "picking", done: 0, total: 0 };
    const stopping = new AbortController();
    try {
      purge();
      const candidates = await source.pick();
      if (!candidates) return { ...report, cancelled: true };

      const single = candidates.length === 1;
      let lastAsset: Asset | null = null;
      // Asked again for each photo: only a photo that gets a tile takes one
      // of the places left. One that was there already, or that cannot be
      // read, leaves its place to the photos picked after it.
      const trayFull = (): boolean => freeSlots.value === 0;

      stop = stopping;
      progress.value = { phase: "reading", done: 0, total: candidates.length };
      for (const [index, candidate] of candidates.entries()) {
        if (stopping.signal.aborted) {
          report.stopped += candidates.length - index;
          break;
        }
        if (trayFull()) {
          // The surplus is not even read: for a cloud photo that is a
          // download, for some formats a conversion, and all for nothing.
          report.skipped += candidates.length - index;
          break;
        }
        try {
          // A photo known by its name at the source is not fetched again.
          let existing = findDuplicate(source.id, candidate, null);
          let blob: Blob | null = null;
          if (!existing) {
            blob = await candidate.load(stopping.signal);
            existing = findDuplicate(source.id, candidate, blob);
          }
          // Undo or redo may have filled the tray while the photo was read.
          if (existing && !(hidden.has(existing.id) && trayFull())) {
            hidden.delete(existing.id);
            report.duplicates++;
            lastAsset = existing;
          } else if (blob === null || trayFull()) {
            // Also a removed photo that would take a tile again: the only
            // one that gets here without having been read.
            report.skipped++;
          } else {
            // A photo placed at once is on the canvas the next moment: its
            // display bitmap is made from the decode the import needs anyway.
            lastAsset = await assetStore.add(
              blob,
              {
                name: candidate.name,
                source: source.id,
                ...(candidate.sourceId !== undefined && {
                  sourceId: candidate.sourceId
                })
              },
              { prime: single }
            );
            report.added++;
          }
        } catch {
          // A load given up because the user stopped is no failure of the
          // photo; one that failed for its own reasons still is.
          if (stopping.signal.aborted) report.stopped++;
          else report.failed++;
        }
        progress.value = {
          phase: "reading",
          done: index + 1,
          total: candidates.length
        };
        await nextFrame();
      }

      if (single && lastAsset) report.placedItemId = place(lastAsset.id);
      return report;
    } finally {
      stop = null;
      progress.value = null;
    }
  }

  /** Replaces the set of removed photos: another document is there. */
  function reset(removed: Iterable<string> = []): void {
    hidden.clear();
    for (const id of removed) hidden.add(id);
  }

  /** While locked, importFrom gives up at once and `busy` is true. */
  function lock(): void {
    locked.value = true;
  }

  function unlock(): void {
    locked.value = false;
  }

  /**
   * Stops the import that is reading its photos: the one being read is
   * given up where its source can, the ones after it are left out, and the
   * ones already in the tray stay. Nothing to stop while the user is still
   * choosing: that is the source's to end.
   */
  function stopImport(): void {
    stop?.abort();
  }

  return {
    photos,
    usage,
    progress,
    busy,
    freeSlots,
    importFrom,
    stopImport,
    place,
    placeAtClient,
    remove,
    purge,
    hiddenIds,
    reset,
    lock,
    unlock
  };
});
