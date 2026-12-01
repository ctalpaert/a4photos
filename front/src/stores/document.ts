import { defineStore } from "pinia";
import { computed, ref, shallowRef } from "vue";

import { constrainDrag } from "@/editor/canvas/placement";
import {
  DEFAULT_FONT_FAMILY,
  DEFAULT_FONT_SIZE_PT,
  DEFAULT_ORIENTATION,
  DEFAULT_TEXT_ALIGN,
  DEFAULT_TEXT_COLOR,
  DEFAULT_TEXT_WIDTH_MM,
  HISTORY_LIMIT,
  NEW_PHOTO_PAGE_FRACTION,
  STACK_OFFSET_MM,
  TEXT_LINE_HEIGHT
} from "@/editor/constants";
import {
  clampCentreToPage,
  fitWithin,
  normaliseRotation,
  pageSize,
  ptToMm
} from "@/editor/geometry";
import { createId } from "@/editor/id";
import type {
  Item,
  ItemPatch,
  Orientation,
  Page,
  Point,
  Project,
  Size
} from "@/editor/types";

/** One history entry: the pages as JSON and the page shown with them. */
interface Snapshot {
  pages: string;
  currentPageIndex: number;
}

function createPage(orientation: Orientation): Page {
  return { id: createId(), orientation, items: [] };
}

function clonePages(pages: Page[]): Page[] {
  return JSON.parse(JSON.stringify(pages)) as Page[];
}

/**
 * Centre of a new item of the given size: the centre of the page, or the
 * first place of a cascade that no other item has as its exact centre, so
 * that items added in a row do not hide each other.
 *
 * The cascade runs down and to the right in steps of STACK_OFFSET_MM for as
 * long as the item lies fully on the page, then starts again from the middle
 * of the page one step further to the left, and at last to the right.
 */
function freeCentre(page: Page, size: Size): Point {
  const { width, height } = pageSize(page.orientation);
  const centre: Point = { x: width / 2, y: height / 2 };
  // Whole steps the item can move away from the centre and stay on the page.
  const columns = Math.max(
    Math.floor((width - size.width) / 2 / STACK_OFFSET_MM),
    0
  );
  const rows = Math.max(
    Math.floor((height - size.height) / 2 / STACK_OFFSET_MM),
    0
  );
  const starts = [
    ...Array.from({ length: columns + 1 }, (_, index) => -index),
    ...Array.from({ length: columns }, (_, index) => index + 1)
  ];
  for (const start of starts) {
    for (let row = 0; row <= rows && start + row <= columns; row++) {
      const x = centre.x + (start + row) * STACK_OFFSET_MM;
      const y = centre.y + row * STACK_OFFSET_MM;
      if (!page.items.some(item => item.x === x && item.y === y)) {
        return { x, y };
      }
    }
  }
  // Every place is taken: stacking is accepted.
  return centre;
}

export const useDocumentStore = defineStore("document", () => {
  const pages = ref<Page[]>([createPage(DEFAULT_ORIENTATION)]);
  const currentPageIndex = ref(0);
  const selectedId = ref<string | null>(null);

  const past = shallowRef<Snapshot[]>([]);
  const future = shallowRef<Snapshot[]>([]);
  /** State at the last undo step; transient changes make the pages differ from it. */
  let committed = snapshot();

  const currentPage = computed<Page>(() => {
    const page = pages.value[currentPageIndex.value];
    if (!page) throw new Error("the document has no current page");
    return page;
  });
  const selectedItem = computed<Item | null>(
    () => findItem(selectedId.value) ?? null
  );
  const pageCount = computed(() => pages.value.length);
  const canUndo = computed(() => past.value.length > 0);
  const canRedo = computed(() => future.value.length > 0);

  function snapshot(): Snapshot {
    return {
      pages: JSON.stringify(pages.value),
      currentPageIndex: currentPageIndex.value
    };
  }

  function findItem(id: string | null): Item | undefined {
    return currentPage.value.items.find(item => item.id === id);
  }

  /**
   * Pushes an undo step if the pages changed since the last one. The step
   * remembers the page that was shown before the change, so that undoing
   * brings the user back to where the change happened.
   */
  function record(pageIndexBefore: number): void {
    const current = snapshot();
    if (current.pages === committed.pages) return;
    past.value = [
      ...past.value,
      { pages: committed.pages, currentPageIndex: pageIndexBefore }
    ].slice(-HISTORY_LIMIT);
    future.value = [];
    committed = current;
  }

  function commit(): void {
    record(currentPageIndex.value);
  }

  /**
   * Drops what a gesture changed since the last undo step, as if the gesture
   * had not been made. The page shown and the history are kept: the page
   * recorded with the last step may be another one, navigation not being a
   * step.
   */
  function discardTransient(): void {
    if (snapshot().pages === committed.pages) return;
    pages.value = JSON.parse(committed.pages) as Page[];
    if (!selectedItem.value) selectedId.value = null;
  }

  /**
   * Changes the pages and the index of the page shown. They are two writes,
   * made in the order that leaves a page under the index between them: a
   * synchronous watcher that reads the current page runs right there, inside
   * the action, and would otherwise make it throw half way.
   *
   * @param count number of pages once `change` has run
   * @param index page shown after the change, one of those `count` pages
   */
  function showAfter(count: number, index: number, change: () => void): void {
    if (currentPageIndex.value < count) {
      change();
      currentPageIndex.value = index;
    } else {
      // The index is lowered first: it is under `count`, so under the number
      // of pages there are now, which is higher.
      currentPageIndex.value = index;
      change();
    }
  }

  function restore(target: Snapshot): void {
    const restored = JSON.parse(target.pages) as Page[];
    showAfter(restored.length, target.currentPageIndex, () => {
      pages.value = restored;
    });
    committed = target;
    if (!selectedItem.value) selectedId.value = null;
  }

  // Undo and redo go from step to step. Changes that were never committed (a
  // gesture in progress) first become a step of their own: undo then reverts
  // that gesture and nothing else, and redo has nothing to restore, as after
  // any new change.
  function undo(): void {
    commit();
    const previous = past.value.at(-1);
    if (!previous) return;
    past.value = past.value.slice(0, -1);
    future.value = [...future.value, committed];
    restore(previous);
  }

  function redo(): void {
    commit();
    const next = future.value.at(-1);
    if (!next) return;
    future.value = future.value.slice(0, -1);
    past.value = [...past.value, committed];
    restore(next);
  }

  /**
   * Adds an empty page and shows it: after the last page, or at the given
   * index, brought back into the document when it is outside.
   */
  function addPage(
    orientation: Orientation = DEFAULT_ORIENTATION,
    index: number = pages.value.length
  ): void {
    const pageIndexBefore = currentPageIndex.value;
    const position = Math.min(Math.max(index, 0), pages.value.length);
    pages.value.splice(position, 0, createPage(orientation));
    currentPageIndex.value = position;
    selectedId.value = null;
    record(pageIndexBefore);
  }

  function removePage(index: number): void {
    if (pages.value.length <= 1 || !pages.value[index]) return;
    const pageIndexBefore = currentPageIndex.value;
    const remaining = pages.value.length - 1;
    // The page shown stays the same one, unless it is the one removed: the
    // next page then takes its place, or the previous one after the last.
    const shown =
      index < pageIndexBefore
        ? pageIndexBefore - 1
        : Math.min(pageIndexBefore, remaining - 1);
    showAfter(remaining, shown, () => {
      pages.value.splice(index, 1);
    });
    if (index === pageIndexBefore) selectedId.value = null;
    record(pageIndexBefore);
  }

  function goToPage(index: number): void {
    if (index === currentPageIndex.value || !pages.value[index]) return;
    currentPageIndex.value = index;
    selectedId.value = null;
  }

  function setOrientation(orientation: Orientation): void {
    const page = currentPage.value;
    if (page.orientation === orientation) return;
    page.orientation = orientation;
    for (const item of page.items) {
      const { x, y } = clampCentreToPage(item, orientation);
      item.x = x;
      item.y = y;
    }
    commit();
  }

  function addItem(item: Item): string {
    currentPage.value.items.push(item);
    selectedId.value = item.id;
    commit();
    return item.id;
  }

  /**
   * Adds a photo to the page shown: where the next free place is, or, for a
   * photo dropped on the page, with its centre as close to the given point
   * as a dragged item could be left (on the page, edges on the grid when it
   * snaps).
   */
  function addPhoto(
    assetId: string,
    pixelWidth: number,
    pixelHeight: number,
    options: { centre?: Point; snapToGrid?: boolean } = {}
  ): string {
    const page = currentPage.value;
    const available = pageSize(page.orientation);
    const size = fitWithin(
      pixelWidth,
      pixelHeight,
      available.width * NEW_PHOTO_PAGE_FRACTION,
      available.height * NEW_PHOTO_PAGE_FRACTION
    );
    return addItem({
      id: createId(),
      type: "photo",
      ...(options.centre
        ? constrainDrag(
            { ...size, ...options.centre, rotation: 0 },
            page.orientation,
            options.snapToGrid === true
          )
        : freeCentre(page, size)),
      ...size,
      rotation: 0,
      assetId,
      crop: { x: 0, y: 0, width: pixelWidth, height: pixelHeight }
    });
  }

  function addText(defaultText: string): string {
    const size: Size = {
      width: DEFAULT_TEXT_WIDTH_MM,
      // One line; the canvas writes the measured height back once rendered.
      height: ptToMm(DEFAULT_FONT_SIZE_PT) * TEXT_LINE_HEIGHT
    };
    return addItem({
      id: createId(),
      type: "text",
      ...freeCentre(currentPage.value, size),
      ...size,
      rotation: 0,
      text: defaultText,
      fontFamily: DEFAULT_FONT_FAMILY,
      fontSize: DEFAULT_FONT_SIZE_PT,
      color: DEFAULT_TEXT_COLOR,
      align: DEFAULT_TEXT_ALIGN,
      bold: false,
      italic: false
    });
  }

  /**
   * Patches an item, as one undo step unless an option says otherwise:
   * - transient: a move of a gesture in progress, which commit() ends;
   * - derived: a value that follows from the item itself (the measured height
   *   of a text), written back by the canvas. It is never a step: outside a
   *   gesture it joins the last step, so that a later commit() with nothing
   *   else to record does not create a step that undoes nothing visible.
   */
  function updateItem(
    id: string,
    patch: ItemPatch,
    options: { transient?: boolean; derived?: boolean } = {}
  ): void {
    const item = findItem(id);
    if (!item) return;
    const settled =
      options.derived === true && snapshot().pages === committed.pages;
    Object.assign(item, patch, { id: item.id, type: item.type });
    item.rotation = normaliseRotation(item.rotation);
    if (settled) {
      // The page of the step is kept: it is where undo and redo come back to.
      committed = { ...committed, pages: JSON.stringify(pages.value) };
    } else if (!options.transient && !options.derived) {
      commit();
    }
  }

  function removeItem(id: string): void {
    const page = currentPage.value;
    page.items = page.items.filter(item => item.id !== id);
    if (selectedId.value === id) selectedId.value = null;
    commit();
  }

  function bringToFront(id: string): void {
    const item = findItem(id);
    if (!item) return;
    const page = currentPage.value;
    page.items = [...page.items.filter(other => other.id !== id), item];
    commit();
  }

  function rotateBy(id: string, degrees: number): void {
    const item = findItem(id);
    if (!item) return;
    // Two decimals, like an angle left by the rotation handle: the sum of two
    // such angles has rounding noise that the next gesture would "tidy" into
    // an undo step that changes nothing visible.
    item.rotation = normaliseRotation(
      Math.round(normaliseRotation(item.rotation + degrees) * 100) / 100
    );
    commit();
  }

  function select(id: string | null): void {
    selectedId.value = findItem(id)?.id ?? null;
  }

  /**
   * Whether an item of the document, as it is or as undo and redo can bring
   * it back, shows the asset. An asset that is still referenced must be
   * kept, or a restored photo would have no image.
   */
  function referencesAsset(assetId: string): boolean {
    // Written as the snapshots write it; the closing quote tells the id from
    // a longer one that starts with it.
    const reference = `"assetId":${JSON.stringify(assetId)}`;
    return [
      snapshot().pages,
      committed.pages,
      ...past.value.map(step => step.pages),
      ...future.value.map(step => step.pages)
    ].some(json => json.includes(reference));
  }

  function toProject(): Project {
    return { version: 1, pages: clonePages(pages.value) };
  }

  function loadProject(project: Project): void {
    const loaded =
      project.pages.length > 0
        ? clonePages(project.pages)
        : [createPage(DEFAULT_ORIENTATION)];
    showAfter(loaded.length, 0, () => {
      pages.value = loaded;
    });
    selectedId.value = null;
    past.value = [];
    future.value = [];
    committed = snapshot();
  }

  return {
    pages,
    currentPageIndex,
    currentPage,
    selectedId,
    selectedItem,
    pageCount,
    canUndo,
    canRedo,
    addPage,
    removePage,
    goToPage,
    setOrientation,
    addPhoto,
    addText,
    updateItem,
    removeItem,
    bringToFront,
    rotateBy,
    select,
    commit,
    discardTransient,
    undo,
    redo,
    referencesAsset,
    toProject,
    loadProject
  };
});
