import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { watch } from "vue";

import { GRID_STEP_MM, MAX_TRAY_PHOTOS } from "@/editor/constants";
import { pageSize } from "@/editor/geometry";
import type { AssetSource, PhotoItem, Point } from "@/editor/types";
import type { PhotoCandidate, PhotoSource } from "@/services/photo-sources";

import { useAssetStore } from "./assets";
import { useDocumentStore } from "./document";
import { useEditorUiStore } from "./editor-ui";
import { useLibraryStore } from "./library";
import type { ImportProgress } from "./library";
import { useViewStore } from "./view";

/** What the library asked of the asset store, which is faked here. */
const calls = vi.hoisted(() => ({
  primed: [] as boolean[],
  released: [] as string[],
  removed: [] as string[]
}));

/**
 * A stand-in for the asset store with the same contract and no decoding: an
 * empty blob is one that cannot be decoded, every photo is 1600 x 1200.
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
    }
    const entries = shallowReactive(new Map<string, FakeAsset>());
    let count = 0;
    return {
      assets: computed(() => [...entries.values()]),
      async add(
        blob: Blob,
        meta: { name?: string; source?: string } = {},
        options: { prime?: boolean } = {}
      ) {
        await Promise.resolve();
        if (blob.size === 0) throw new Error("not an image");
        const asset: FakeAsset = {
          id: `asset-${++count}`,
          blob,
          width: 1600,
          height: 1200,
          name: meta.name ?? "",
          source: meta.source ?? "device"
        };
        entries.set(asset.id, asset);
        calls.primed.push(options.prime === true);
        return asset;
      },
      get: (id: string) => entries.get(id),
      thumbnailUrl: (id: string) =>
        entries.has(id) ? `blob:thumbnail/${id}` : undefined,
      releaseDisplay(id: string) {
        calls.released.push(id);
      },
      remove(id: string) {
        entries.delete(id);
        calls.removed.push(id);
      }
    };
  });
  return { useAssetStore };
});

let library: ReturnType<typeof useLibraryStore>;
let assets: ReturnType<typeof useAssetStore>;
let documentStore: ReturnType<typeof useDocumentStore>;
let ui: ReturnType<typeof useEditorUiStore>;
let view: ReturnType<typeof useViewStore>;

beforeEach(() => {
  setActivePinia(createPinia());
  calls.primed = [];
  calls.released = [];
  calls.removed = [];
  assets = useAssetStore();
  documentStore = useDocumentStore();
  ui = useEditorUiStore();
  view = useViewStore();
  library = useLibraryStore();
});

function photo(name: string, bytes = name): PhotoCandidate {
  return {
    name,
    load: () => Promise.resolve(new Blob([bytes], { type: "image/jpeg" }))
  };
}

function sourceOf(
  candidates: PhotoCandidate[] | null,
  id: AssetSource = "device"
): PhotoSource {
  return { id, pick: () => Promise.resolve(candidates) };
}

/** Imports photos under the given names and returns their asset ids, in order. */
async function importPhotos(...names: string[]): Promise<string[]> {
  const before = new Set(assets.assets.map(asset => asset.id));
  await library.importFrom(sourceOf(names.map(name => photo(name))));
  return assets.assets
    .filter(asset => !before.has(asset.id))
    .map(asset => asset.id);
}

/** Two photos in the tray, none on the page (a single one would be placed). */
async function twoPhotos(): Promise<[string, string]> {
  const [first, second] = await importPhotos("a.jpg", "b.jpg");
  if (first === undefined || second === undefined) {
    throw new Error("the photos were not imported");
  }
  return [first, second];
}

function trayIds(): string[] {
  return library.photos.map(entry => entry.asset.id);
}

function photoItems(): PhotoItem[] {
  return documentStore.pages.flatMap(page =>
    page.items.filter(item => item.type === "photo")
  );
}

/** A canvas whose element covers x and y from 0 to 1000, at 2 px per mm. */
function mountCanvas(): void {
  ui.setCanvasBridge({
    containsClient: client =>
      client.x >= 0 && client.x <= 1000 && client.y >= 0 && client.y <= 1000,
    clientToPage: client => ({ x: client.x / 2 - 50, y: client.y / 2 - 50 })
  });
}

function zoomIn(): void {
  view.pageZoom = { scale: 6, origin: { x: 20, y: 30 } };
}

describe("tray", () => {
  it("is empty and idle at first", () => {
    expect(library.photos).toEqual([]);
    expect(library.usage.size).toBe(0);
    expect(library.progress).toBeNull();
    expect(library.busy).toBe(false);
  });

  it("keeps the photos in the order they were imported", async () => {
    await importPhotos("c.jpg", "a.jpg");
    await importPhotos("b.jpg", "d.jpg");

    expect(library.photos.map(entry => entry.asset.name)).toEqual([
      "c.jpg",
      "a.jpg",
      "b.jpg",
      "d.jpg"
    ]);
    for (const entry of library.photos) {
      expect(entry.thumbnailUrl).toBe(`blob:thumbnail/${entry.asset.id}`);
      expect(entry.usage).toBe(0);
    }
  });

  it("counts the items that show a photo, over all pages", async () => {
    const [first, second] = await twoPhotos();

    library.place(first);
    library.place(second);
    documentStore.addPage();
    library.place(first);
    documentStore.addText("Text");

    expect(library.usage.get(first)).toBe(2);
    expect(library.usage.get(second)).toBe(1);
    expect(library.photos.map(entry => entry.usage)).toEqual([2, 1]);
  });

  it("follows delete, undo and redo", async () => {
    const [first] = await twoPhotos();
    const itemId = library.place(first);
    if (itemId === null) throw new Error("the photo was not placed");

    documentStore.removeItem(itemId);
    expect(library.usage.has(first)).toBe(false);
    expect(library.photos[0]?.usage).toBe(0);

    documentStore.undo();
    expect(library.usage.get(first)).toBe(1);
    expect(library.photos[0]?.usage).toBe(1);

    documentStore.redo();
    expect(library.usage.has(first)).toBe(false);
  });
});

describe("place", () => {
  it("adds a photo item of the asset and selects it", async () => {
    const [first] = await twoPhotos();

    const itemId = library.place(first);

    const items = photoItems();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: itemId,
      assetId: first,
      crop: { x: 0, y: 0, width: 1600, height: 1200 }
    });
    expect(documentStore.selectedId).toBe(itemId);
    // The default place of a new photo: the middle of the page.
    const page = pageSize("portrait");
    expect(items[0]).toMatchObject({ x: page.width / 2, y: page.height / 2 });
  });

  it("is one undo step", async () => {
    const [first] = await twoPhotos();
    library.place(first);

    documentStore.undo();

    expect(photoItems()).toEqual([]);
    expect(documentStore.canUndo).toBe(false);
  });

  it("ends a crop in progress, as a step of its own", async () => {
    const [first, second] = await twoPhotos();
    const cropped = library.place(first);
    if (cropped === null) throw new Error("the photo was not placed");
    const crop = { x: 100, y: 0, width: 800, height: 600 };
    // What the canvas does when crop mode ends: it applies the rectangle
    // drawn to the item.
    const stopCanvas = watch(
      () => ui.cropItemId,
      (_current, previous) => {
        if (previous) documentStore.updateItem(previous, { crop });
      },
      { flush: "sync" }
    );
    ui.startCrop(cropped);

    library.place(second);
    stopCanvas();

    expect(ui.cropItemId).toBeNull();
    expect(photoItems()).toHaveLength(2);
    documentStore.undo();
    // The second photo is gone, the crop is kept.
    expect(photoItems()).toHaveLength(1);
    expect(photoItems()[0]?.crop).toEqual(crop);
    documentStore.undo();
    expect(photoItems()[0]?.crop).toEqual({
      x: 0,
      y: 0,
      width: 1600,
      height: 1200
    });
  });

  it("shows the whole page again", async () => {
    const [first] = await twoPhotos();
    zoomIn();

    library.place(first);

    expect(view.pageZoom).toBeNull();
  });

  it("closes the photo dialog", async () => {
    const [first] = await twoPhotos();
    ui.openPhotoDialog();

    library.place(first);

    expect(ui.photoDialogOpen).toBe(false);
  });

  it("returns null for an unknown photo and changes nothing", () => {
    ui.openPhotoDialog();
    zoomIn();
    const zoom = view.pageZoom;

    expect(library.place("missing")).toBeNull();

    expect(photoItems()).toEqual([]);
    expect(documentStore.canUndo).toBe(false);
    expect(ui.photoDialogOpen).toBe(true);
    expect(view.pageZoom).toBe(zoom);
  });

  it("centres the photo on a point and keeps the zoom", async () => {
    const [first] = await twoPhotos();
    zoomIn();
    const zoom = view.pageZoom;

    const itemId = library.place(first, { x: 73, y: 91 });

    expect(photoItems()[0]).toMatchObject({ id: itemId, x: 73, y: 91 });
    expect(documentStore.selectedId).toBe(itemId);
    expect(view.pageZoom).toBe(zoom);
  });
});

describe("placeAtClient", () => {
  /** Client point of a page point, for the canvas of `mountCanvas`. */
  function clientOf(point: Point): Point {
    return { x: (point.x + 50) * 2, y: (point.y + 50) * 2 };
  }

  it("adds nothing without a canvas", async () => {
    const [first] = await twoPhotos();

    expect(library.placeAtClient(first, { x: 10, y: 10 })).toBeNull();
    expect(photoItems()).toEqual([]);
  });

  it("adds nothing outside the canvas", async () => {
    const [first] = await twoPhotos();
    mountCanvas();
    ui.openPhotoDialog();

    expect(library.placeAtClient(first, { x: -5, y: 300 })).toBeNull();
    expect(library.placeAtClient(first, { x: 300, y: 1001 })).toBeNull();

    expect(photoItems()).toEqual([]);
    expect(documentStore.canUndo).toBe(false);
    expect(ui.photoDialogOpen).toBe(true);
  });

  it("centres the photo on the page point under the pointer", async () => {
    const [first] = await twoPhotos();
    mountCanvas();
    zoomIn();
    const zoom = view.pageZoom;

    const itemId = library.placeAtClient(first, clientOf({ x: 83, y: 121 }));

    expect(photoItems()[0]).toMatchObject({ id: itemId, x: 83, y: 121 });
    expect(view.pageZoom).toBe(zoom);
  });

  it("keeps a photo dropped near an edge on the page", async () => {
    const [first] = await twoPhotos();
    mountCanvas();

    library.placeAtClient(first, clientOf({ x: 0, y: 0 }));

    expect(photoItems()[0]).toMatchObject({ x: 0, y: 0 });
    expect(photoItems()).toHaveLength(1);
  });

  it("snaps the edges of the photo when the grid is on", async () => {
    const [first] = await twoPhotos();
    mountCanvas();
    ui.toggleGrid();

    library.placeAtClient(first, clientOf({ x: 83, y: 121 }));

    const item = photoItems()[0];
    if (!item) throw new Error("the photo was not placed");
    const left = item.x - item.width / 2;
    const top = item.y - item.height / 2;
    expect(left / GRID_STEP_MM).toBeCloseTo(Math.round(left / GRID_STEP_MM));
    expect(top / GRID_STEP_MM).toBeCloseTo(Math.round(top / GRID_STEP_MM));
    expect(Math.abs(item.x - 83)).toBeLessThanOrEqual(GRID_STEP_MM / 2);
    expect(Math.abs(item.y - 121)).toBeLessThanOrEqual(GRID_STEP_MM / 2);
  });

  it("uses the default place on the work area around the page", async () => {
    const [first] = await twoPhotos();
    mountCanvas();
    zoomIn();

    // Over the canvas element, left of the page.
    const itemId = library.placeAtClient(first, clientOf({ x: -20, y: 100 }));

    const page = pageSize("portrait");
    expect(photoItems()[0]).toMatchObject({
      id: itemId,
      x: page.width / 2,
      y: page.height / 2
    });
    expect(view.pageZoom).toBeNull();
  });

  it("returns null for an unknown photo", () => {
    mountCanvas();
    expect(library.placeAtClient("missing", { x: 300, y: 300 })).toBeNull();
  });
});

describe("remove", () => {
  it("refuses a photo that is on a page", async () => {
    const [first] = await twoPhotos();
    library.place(first);
    documentStore.addPage();

    expect(library.remove(first)).toBe(false);

    expect(trayIds()).toContain(first);
    expect(assets.get(first)).toBeDefined();
    expect(calls.removed).toEqual([]);
  });

  it("returns false for an unknown photo", () => {
    expect(library.remove("missing")).toBe(false);
    expect(calls.released).toEqual([]);
  });

  it("frees at once a photo that was never placed", async () => {
    const [first, second] = await twoPhotos();

    expect(library.remove(first)).toBe(true);

    expect(trayIds()).toEqual([second]);
    expect(assets.get(first)).toBeUndefined();
    expect(calls.released).toEqual([first]);
    expect(calls.removed).toEqual([first]);
  });

  it("hides but keeps a photo the history still references", async () => {
    const [first, second] = await twoPhotos();
    const itemId = library.place(first);
    if (itemId === null) throw new Error("the photo was not placed");
    documentStore.removeItem(itemId);

    expect(library.remove(first)).toBe(true);

    expect(trayIds()).toEqual([second]);
    expect(assets.get(first)).toBeDefined();
    expect(calls.released).toEqual([first]);
    expect(calls.removed).toEqual([]);
  });

  it("brings the tile back with the item that undo restores", async () => {
    const [first, second] = await twoPhotos();
    const itemId = library.place(first);
    if (itemId === null) throw new Error("the photo was not placed");
    documentStore.removeItem(itemId);
    library.remove(first);

    documentStore.undo();

    expect(photoItems().map(item => item.assetId)).toEqual([first]);
    expect(trayIds()).toEqual([first, second]);
    expect(library.photos[0]?.usage).toBe(1);
    expect(assets.get(first)).toBeDefined();

    // Back for good: deleting the item again leaves the photo in the tray.
    documentStore.redo();
    expect(trayIds()).toEqual([first, second]);
    library.purge();
    expect(assets.get(first)).toBeDefined();
  });

  it("frees a hidden photo once nothing references it", async () => {
    const [first, second] = await twoPhotos();
    const itemId = library.place(first);
    if (itemId === null) throw new Error("the photo was not placed");
    documentStore.removeItem(itemId);
    library.remove(first);

    library.purge();
    expect(assets.get(first)).toBeDefined();

    documentStore.loadProject({ version: 1, pages: [] });
    library.purge();

    expect(assets.get(first)).toBeUndefined();
    expect(assets.get(second)).toBeDefined();
    expect(calls.removed).toEqual([first]);
  });

  it("frees the hidden photos when another one is removed", async () => {
    const [first, second] = await twoPhotos();
    const itemId = library.place(first);
    if (itemId === null) throw new Error("the photo was not placed");
    documentStore.removeItem(itemId);
    library.remove(first);
    documentStore.loadProject({ version: 1, pages: [] });

    library.remove(second);

    expect(calls.removed.toSorted()).toEqual([first, second].toSorted());
    expect(library.photos).toEqual([]);
  });

  it("never purges a photo that is in the tray", async () => {
    const [first, second] = await twoPhotos();

    library.purge();

    expect(trayIds()).toEqual([first, second]);
    expect(calls.removed).toEqual([]);
  });
});

describe("importFrom", () => {
  it("reports a cancelled pick and leaves no progress", async () => {
    const report = await library.importFrom(sourceOf(null));

    expect(report).toEqual({
      cancelled: true,
      added: 0,
      duplicates: 0,
      failed: 0,
      skipped: 0,
      placedItemId: null
    });
    expect(library.progress).toBeNull();
    expect(library.busy).toBe(false);
    expect(library.photos).toEqual([]);
  });

  it("clears the progress and rethrows when the picker fails", async () => {
    const failing: PhotoSource = {
      id: "device",
      pick: () => Promise.reject(new Error("no picker"))
    };

    await expect(library.importFrom(failing)).rejects.toThrow("no picker");

    expect(library.progress).toBeNull();
    expect(library.busy).toBe(false);
  });

  it("returns at once while another import is running", async () => {
    let answer: (candidates: PhotoCandidate[] | null) => void = () => {};
    const slow: PhotoSource = {
      id: "device",
      pick: () =>
        new Promise(resolve => {
          answer = resolve;
        })
    };
    const pick = vi.fn(() => Promise.resolve([photo("b.jpg"), photo("c.jpg")]));

    const first = library.importFrom(slow);
    expect(library.busy).toBe(true);
    const second = await library.importFrom({ id: "device", pick });

    expect(second.cancelled).toBe(true);
    expect(pick).not.toHaveBeenCalled();
    // The running import is not disturbed.
    expect(library.progress).toEqual({ phase: "picking", done: 0, total: 0 });

    answer([photo("a.jpg"), photo("d.jpg")]);
    expect((await first).added).toBe(2);
    expect(library.busy).toBe(false);
  });

  it("places a single photo at once, with its display bitmap ready", async () => {
    ui.openPhotoDialog();
    zoomIn();

    const report = await library.importFrom(sourceOf([photo("a.jpg")]));

    expect(report).toEqual({
      cancelled: false,
      added: 1,
      duplicates: 0,
      failed: 0,
      skipped: 0,
      placedItemId: documentStore.selectedId
    });
    expect(report.placedItemId).not.toBeNull();
    expect(photoItems().map(item => item.assetId)).toEqual(trayIds());
    expect(calls.primed).toEqual([true]);
    expect(library.photos[0]).toMatchObject({
      asset: { name: "a.jpg", source: "device" },
      usage: 1
    });
    expect(ui.photoDialogOpen).toBe(false);
    expect(view.pageZoom).toBeNull();
  });

  it("only fills the tray with several photos, in their order", async () => {
    ui.openPhotoDialog();

    const report = await library.importFrom(
      sourceOf([photo("b.jpg"), photo("a.jpg"), photo("c.jpg")], "sample")
    );

    expect(report).toMatchObject({ added: 3, placedItemId: null });
    expect(library.photos.map(entry => entry.asset.name)).toEqual([
      "b.jpg",
      "a.jpg",
      "c.jpg"
    ]);
    expect(library.photos.map(entry => entry.asset.source)).toEqual([
      "sample",
      "sample",
      "sample"
    ]);
    expect(photoItems()).toEqual([]);
    expect(documentStore.canUndo).toBe(false);
    expect(calls.primed).toEqual([false, false, false]);
    expect(ui.photoDialogOpen).toBe(true);
  });

  it("reads one photo at a time and shows how far it is", async () => {
    const seen: (ImportProgress | null)[] = [];
    let loading = 0;
    let mostAtOnce = 0;
    const tracked = (name: string): PhotoCandidate => ({
      name,
      async load() {
        seen.push(library.progress && { ...library.progress });
        mostAtOnce = Math.max(mostAtOnce, ++loading);
        await Promise.resolve();
        loading--;
        return new Blob([name]);
      }
    });
    const source: PhotoSource = {
      id: "device",
      pick() {
        seen.push(library.progress && { ...library.progress });
        return Promise.resolve([tracked("a"), tracked("b"), tracked("c")]);
      }
    };

    const running = library.importFrom(source);
    expect(library.busy).toBe(true);
    await running;
    seen.push(library.progress);

    expect(seen).toEqual([
      { phase: "picking", done: 0, total: 0 },
      { phase: "reading", done: 0, total: 3 },
      { phase: "reading", done: 1, total: 3 },
      { phase: "reading", done: 2, total: 3 },
      null
    ]);
    expect(mostAtOnce).toBe(1);
  });

  it("reaches n / n before the progress is cleared", async () => {
    const seen: (ImportProgress | null)[] = [];
    const stop = library.$subscribe(() => {
      seen.push(library.progress && { ...library.progress });
    });

    await library.importFrom(sourceOf([photo("a.jpg"), photo("b.jpg")]));
    stop();

    expect(seen).toContainEqual({ phase: "reading", done: 2, total: 2 });
    expect(seen.at(-1)).toBeNull();
  });

  it("counts a photo that cannot be read and keeps the others", async () => {
    const unreadable: PhotoCandidate = {
      name: "gone.jpg",
      load: () => Promise.reject(new Error("HTTP 404"))
    };
    const undecodable: PhotoCandidate = {
      name: "empty.jpg",
      load: () => Promise.resolve(new Blob([]))
    };

    const report = await library.importFrom(
      sourceOf([photo("a.jpg"), unreadable, undecodable, photo("b.jpg")])
    );

    expect(report).toMatchObject({ cancelled: false, added: 2, failed: 2 });
    expect(library.photos.map(entry => entry.asset.name)).toEqual([
      "a.jpg",
      "b.jpg"
    ]);
    expect(library.progress).toBeNull();
  });

  it("places nothing when the single photo cannot be read", async () => {
    const report = await library.importFrom(
      sourceOf([{ name: "empty.jpg", load: () => Promise.resolve(new Blob()) }])
    );

    expect(report).toMatchObject({ added: 0, failed: 1, placedItemId: null });
    expect(photoItems()).toEqual([]);
  });

  it("does not add again a photo of the same source, name and size", async () => {
    await importPhotos("a.jpg", "b.jpg");

    const report = await library.importFrom(
      sourceOf([
        photo("a.jpg"),
        // Same name, other content; same content, other name.
        photo("b.jpg", "longer bytes"),
        photo("c.jpg", "b.jpg")
      ])
    );

    expect(report).toMatchObject({ added: 2, duplicates: 1, failed: 0 });
    expect(library.photos.map(entry => entry.asset.name)).toEqual([
      "a.jpg",
      "b.jpg",
      "b.jpg",
      "c.jpg"
    ]);
  });

  it("takes the same file of another source for another photo", async () => {
    await importPhotos("a.jpg", "b.jpg");

    const report = await library.importFrom(
      sourceOf([photo("a.jpg"), photo("b.jpg")], "google")
    );

    expect(report).toMatchObject({ added: 2, duplicates: 0 });
    expect(library.photos).toHaveLength(4);
  });

  it("places the photo that is there already when it is picked alone", async () => {
    const [first] = await twoPhotos();

    const report = await library.importFrom(sourceOf([photo("a.jpg")]));

    expect(report).toMatchObject({ added: 0, duplicates: 1 });
    expect(report.placedItemId).toBe(documentStore.selectedId);
    expect(photoItems().map(item => item.assetId)).toEqual([first]);
    expect(library.photos).toHaveLength(2);
  });

  it("shows a hidden photo again when it is picked once more", async () => {
    const [first, second] = await twoPhotos();
    const itemId = library.place(first);
    if (itemId === null) throw new Error("the photo was not placed");
    documentStore.removeItem(itemId);
    library.remove(first);
    expect(trayIds()).toEqual([second]);

    const report = await library.importFrom(
      sourceOf([photo("a.jpg"), photo("c.jpg")])
    );

    expect(report).toMatchObject({ added: 1, duplicates: 1 });
    expect(trayIds()[0]).toBe(first);
    expect(library.photos.map(entry => entry.asset.name)).toEqual([
      "a.jpg",
      "b.jpg",
      "c.jpg"
    ]);
    library.purge();
    expect(assets.get(first)).toBeDefined();
  });

  it("frees the hidden photos nothing references before it picks", async () => {
    const [first] = await twoPhotos();
    const itemId = library.place(first);
    if (itemId === null) throw new Error("the photo was not placed");
    documentStore.removeItem(itemId);
    library.remove(first);
    documentStore.loadProject({ version: 1, pages: [] });

    await library.importFrom(sourceOf(null));

    expect(assets.get(first)).toBeUndefined();
  });

  it("skips the photos beyond the limit of the tray", async () => {
    const names = Array.from(
      { length: MAX_TRAY_PHOTOS - 2 },
      (_, index) => `photo-${index}.jpg`
    );
    await importPhotos(...names);
    const loaded: string[] = [];
    const tracked = (name: string): PhotoCandidate => ({
      name,
      load() {
        loaded.push(name);
        return Promise.resolve(new Blob([name]));
      }
    });

    const report = await library.importFrom(
      sourceOf(["w", "x", "y", "z"].map(tracked))
    );

    expect(report).toMatchObject({ added: 2, skipped: 2, failed: 0 });
    expect(library.photos).toHaveLength(MAX_TRAY_PHOTOS);
    // The surplus is not even read.
    expect(loaded).toEqual(["w", "x"]);

    const full = await library.importFrom(sourceOf([photo("one-more.jpg")]));
    expect(full).toMatchObject({ added: 0, skipped: 1, placedItemId: null });
    expect(library.photos).toHaveLength(MAX_TRAY_PHOTOS);
    expect(library.progress).toBeNull();
  });

  describe("with little room left in the tray", () => {
    /** Fills the tray up to `room` places from the limit. */
    async function fillTray(room: number): Promise<string[]> {
      return importPhotos(
        ...Array.from(
          { length: MAX_TRAY_PHOTOS - room },
          (_, index) => `photo-${index}.jpg`
        )
      );
    }

    function tracked(loaded: string[], candidate: PhotoCandidate) {
      return {
        name: candidate.name,
        load() {
          loaded.push(candidate.name);
          return candidate.load();
        }
      };
    }

    it("does not count a photo that is there already against the room", async () => {
      await fillTray(2);
      const loaded: string[] = [];

      const report = await library.importFrom(
        sourceOf(
          [
            photo("photo-0.jpg"),
            photo("photo-1.jpg"),
            photo("x.jpg"),
            photo("y.jpg"),
            photo("z.jpg")
          ].map(candidate => tracked(loaded, candidate))
        )
      );

      expect(report).toMatchObject({
        added: 2,
        duplicates: 2,
        skipped: 1,
        failed: 0
      });
      expect(library.photos).toHaveLength(MAX_TRAY_PHOTOS);
      expect(library.photos.slice(-2).map(entry => entry.asset.name)).toEqual([
        "x.jpg",
        "y.jpg"
      ]);
      // Once the tray is full the rest is not read.
      expect(loaded).toEqual(["photo-0.jpg", "photo-1.jpg", "x.jpg", "y.jpg"]);
    });

    it("adds a new photo picked after one that is there, with one place left", async () => {
      await fillTray(1);

      const report = await library.importFrom(
        sourceOf([photo("photo-0.jpg"), photo("new.jpg")])
      );

      expect(report).toMatchObject({ added: 1, duplicates: 1, skipped: 0 });
      expect(library.photos).toHaveLength(MAX_TRAY_PHOTOS);
      expect(library.photos.at(-1)?.asset.name).toBe("new.jpg");
    });

    it("does not count a photo that cannot be read against the room", async () => {
      await fillTray(1);

      const report = await library.importFrom(
        sourceOf([
          { name: "empty.jpg", load: () => Promise.resolve(new Blob()) },
          {
            name: "gone.jpg",
            load: () => Promise.reject(new Error("offline"))
          },
          photo("new.jpg"),
          photo("late.jpg")
        ])
      );

      expect(report).toMatchObject({ added: 1, failed: 2, skipped: 1 });
      expect(library.photos.at(-1)?.asset.name).toBe("new.jpg");
    });

    it("counts the photos that are there among the surplus of a full tray", async () => {
      await fillTray(0);
      const loaded: string[] = [];

      const report = await library.importFrom(
        sourceOf(
          [photo("photo-0.jpg"), photo("new.jpg")].map(candidate =>
            tracked(loaded, candidate)
          )
        )
      );

      expect(report).toMatchObject({ added: 0, duplicates: 0, skipped: 2 });
      expect(loaded).toEqual([]);
    });

    it("shows the progress over all the photos picked", async () => {
      await fillTray(1);
      const seen: (ImportProgress | null)[] = [];
      const stop = library.$subscribe(() => {
        seen.push(library.progress && { ...library.progress });
      });

      await library.importFrom(
        sourceOf([photo("photo-0.jpg"), photo("new.jpg"), photo("late.jpg")])
      );
      stop();

      expect(seen).toContainEqual({ phase: "reading", done: 0, total: 3 });
      expect(seen).toContainEqual({ phase: "reading", done: 2, total: 3 });
      expect(seen.at(-1)).toBeNull();
    });

    /**
     * A tray one place from the limit, with two removed photos the history
     * can bring back: undo puts the second one on the page again.
     */
    async function nearlyFullWithHidden(): Promise<[string, string]> {
      const [first, second] = await fillTray(0);
      if (first === undefined || second === undefined) {
        throw new Error("the photos were not imported");
      }
      for (const assetId of [first, second]) {
        const itemId = library.place(assetId);
        if (itemId === null) throw new Error("the photo was not placed");
        documentStore.removeItem(itemId);
        library.remove(assetId);
      }
      await library.importFrom(
        sourceOf([photo("filler.jpg"), photo("photo-5.jpg")])
      );
      expect(library.photos).toHaveLength(MAX_TRAY_PHOTOS - 1);
      return [first, second];
    }

    /** A photo during whose reading undo fills the last place of the tray. */
    function readDuringUndo(candidate: PhotoCandidate): PhotoCandidate {
      return {
        name: candidate.name,
        load() {
          documentStore.undo();
          return candidate.load();
        }
      };
    }

    it("leaves out a new photo when the tray filled up while it was read", async () => {
      await nearlyFullWithHidden();

      const report = await library.importFrom(
        sourceOf([readDuringUndo(photo("new.jpg")), photo("late.jpg")])
      );

      expect(report).toMatchObject({ added: 0, duplicates: 0, skipped: 2 });
      expect(library.photos).toHaveLength(MAX_TRAY_PHOTOS);
    });

    it("leaves a removed photo out of a tray that filled up while it was read", async () => {
      const [first, second] = await nearlyFullWithHidden();

      const report = await library.importFrom(
        sourceOf([readDuringUndo(photo("photo-0.jpg"))])
      );

      expect(report).toMatchObject({
        added: 0,
        duplicates: 0,
        skipped: 1,
        placedItemId: null
      });
      expect(library.photos).toHaveLength(MAX_TRAY_PHOTOS);
      expect(trayIds()).toContain(second);
      expect(trayIds()).not.toContain(first);
    });

    it("still counts as there a photo of a full tray that was read before it filled", async () => {
      await nearlyFullWithHidden();

      const report = await library.importFrom(
        sourceOf([readDuringUndo(photo("photo-5.jpg")), photo("late.jpg")])
      );

      expect(report).toMatchObject({ added: 0, duplicates: 1, skipped: 1 });
    });
  });
});
