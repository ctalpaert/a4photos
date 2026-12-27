import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { watch } from "vue";

import { GRID_STEP_MM, HISTORY_LIMIT } from "@/editor/constants";
import { itemBounds, ptToMm } from "@/editor/geometry";
import { PROJECT_LIMITS } from "@/editor/project-schema";
import type { Item, PhotoItem, Project, TextItem } from "@/editor/types";

import { useDocumentStore } from "./document";
import { useEditorUiStore } from "./editor-ui";

type DocumentStore = ReturnType<typeof useDocumentStore>;

let store: DocumentStore;

beforeEach(() => {
  setActivePinia(createPinia());
  store = useDocumentStore();
});

function item(id: string): Item {
  const found = store.currentPage.items.find(candidate => candidate.id === id);
  if (!found) throw new Error(`no item ${id} on the current page`);
  return found;
}

function itemIds(): string[] {
  return store.currentPage.items.map(candidate => candidate.id);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("initial state", () => {
  it("starts with one empty portrait page and no history", () => {
    expect(store.pages).toHaveLength(1);
    expect(store.currentPageIndex).toBe(0);
    expect(store.currentPage.orientation).toBe("portrait");
    expect(store.currentPage.items).toEqual([]);
    expect(store.selectedId).toBeNull();
    expect(store.selectedItem).toBeNull();
    expect(store.canUndo).toBe(false);
    expect(store.canRedo).toBe(false);
  });

  it("starts and adds items where crypto.randomUUID does not exist", () => {
    // A page served over plain HTTP from another machine (live reload on a
    // device) is not a secure context.
    const random = globalThis.crypto;
    vi.stubGlobal("crypto", {
      getRandomValues: (bytes: Uint8Array<ArrayBuffer>) =>
        random.getRandomValues(bytes)
    });
    setActivePinia(createPinia());
    const insecure = useDocumentStore();
    const photo = insecure.addPhoto("asset-1", 100, 100);
    const text = insecure.addText("Text");

    const ids = [insecure.currentPage.id, photo, text];
    for (const id of ids) expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(new Set(ids).size).toBe(3);
  });
});

describe("addPhoto", () => {
  it("places an uncropped photo at the centre, within 60% of the page", () => {
    const id = store.addPhoto("asset-1", 1600, 1200);
    const photo = item(id) as PhotoItem;

    expect(photo.type).toBe("photo");
    expect(photo.assetId).toBe("asset-1");
    expect(photo.x).toBe(105);
    expect(photo.y).toBe(148.5);
    expect(photo.width).toBeCloseTo(126, 9);
    expect(photo.height).toBeCloseTo(94.5, 9);
    expect(photo.rotation).toBe(0);
    expect(photo.crop).toEqual({ x: 0, y: 0, width: 1600, height: 1200 });
  });

  it("is limited by the page height for a tall photo on a landscape page", () => {
    store.setOrientation("landscape");
    const photo = item(store.addPhoto("asset-1", 1200, 1600));

    expect(photo.x).toBe(148.5);
    expect(photo.y).toBe(105);
    expect(photo.height).toBeCloseTo(126, 9);
    expect(photo.width).toBeCloseTo(94.5, 9);
  });

  it("selects the new photo and puts it in front", () => {
    const first = store.addPhoto("asset-1", 100, 100);
    const second = store.addPhoto("asset-2", 100, 100);

    expect(itemIds()).toEqual([first, second]);
    expect(store.selectedId).toBe(second);
    expect(store.selectedItem).toBe(item(second));
  });

  it("offsets each addition by 5 mm from an occupied centre", () => {
    const first = item(store.addPhoto("asset-1", 100, 100));
    const second = item(store.addPhoto("asset-1", 100, 100));
    const third = item(store.addText("Text"));

    expect([second.x, second.y]).toEqual([first.x + 5, first.y + 5]);
    expect([third.x, third.y]).toEqual([first.x + 10, first.y + 10]);
  });

  it("reuses the centre once the item that was there has moved", () => {
    const first = store.addPhoto("asset-1", 100, 100);
    store.updateItem(first, { x: 20, y: 20 });
    const second = item(store.addPhoto("asset-1", 100, 100));

    expect([second.x, second.y]).toEqual([105, 148.5]);
  });

  it("never places a centre outside the page", () => {
    for (let count = 0; count < 80; count++) {
      store.addPhoto("asset-1", 100, 100);
    }
    for (const placed of store.currentPage.items) {
      expect(placed.x).toBeLessThanOrEqual(210);
      expect(placed.y).toBeLessThanOrEqual(297);
    }
  });

  it.each(["portrait", "landscape"] as const)(
    "keeps every item added in a row fully on a %s page, none on another",
    orientation => {
      store.setOrientation(orientation);
      const page = orientation === "portrait" ? [210, 297] : [297, 210];
      for (let count = 0; count < 60; count++) {
        store.addPhoto("asset-1", 1600, 1200);
        store.addText("Text");
      }

      const centres = new Set<string>();
      for (const placed of store.currentPage.items) {
        const bounds = itemBounds(placed);
        expect(bounds.x).toBeGreaterThanOrEqual(0);
        expect(bounds.y).toBeGreaterThanOrEqual(0);
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(page[0] ?? 0);
        expect(bounds.y + bounds.height).toBeLessThanOrEqual(page[1] ?? 0);
        centres.add(`${placed.x},${placed.y}`);
      }
      expect(centres.size).toBe(120);
    }
  );

  it("starts a new cascade further left when the first one reaches the edge", () => {
    // A 126 x 94.5 mm photo can move 42 mm to the right: 8 steps of 5 mm.
    const centres = Array.from({ length: 11 }, () => {
      const placed = item(store.addPhoto("asset-1", 1600, 1200));
      return [placed.x, placed.y];
    });

    expect(centres[8]).toEqual([145, 188.5]);
    expect(centres[9]).toEqual([100, 148.5]);
    expect(centres[10]).toEqual([105, 153.5]);
  });

  it("stacks on the page centre only when every place is taken", () => {
    // 153 places for this photo: 117 from the cascades that start at the
    // centre or left of it, 36 from those that start right of it.
    for (let count = 0; count < 153; count++) {
      store.addPhoto("asset-1", 1600, 1200);
    }
    const centres = store.currentPage.items.map(
      placed => `${placed.x},${placed.y}`
    );
    expect(new Set(centres).size).toBe(153);

    const extra = item(store.addPhoto("asset-1", 1600, 1200));
    expect([extra.x, extra.y]).toEqual([105, 148.5]);
  });

  it("is one undo step", () => {
    store.addPhoto("asset-1", 100, 100);
    expect(store.canUndo).toBe(true);

    store.undo();
    expect(store.currentPage.items).toEqual([]);
    expect(store.canUndo).toBe(false);
  });
});

describe("addText", () => {
  it("adds a centred text block with the default format", () => {
    const id = store.addText("Your text");
    const text = item(id) as TextItem;

    expect(text).toMatchObject({
      type: "text",
      text: "Your text",
      x: 105,
      y: 148.5,
      width: 100,
      rotation: 0,
      fontFamily: "Roboto",
      fontSize: 24,
      color: "#222222",
      align: "left",
      bold: false,
      italic: false
    });
    expect(text.height).toBeGreaterThanOrEqual(ptToMm(24));
    expect(store.selectedId).toBe(id);
  });
});

describe("updateItem", () => {
  it("patches the given fields only", () => {
    const id = store.addText("Hello");
    store.updateItem(id, { x: 10, bold: true });

    expect(item(id)).toMatchObject({
      x: 10,
      y: 148.5,
      bold: true,
      italic: false,
      text: "Hello"
    });
  });

  it("cannot change the identity or the kind of an item", () => {
    const id = store.addText("Hello");
    const hostile = { id: "other", type: "photo", x: 1 } as object;
    store.updateItem(id, hostile);

    expect(item(id)).toMatchObject({ id, type: "text", x: 1 });
  });

  it("normalises the rotation", () => {
    const id = store.addPhoto("asset-1", 100, 100);
    store.updateItem(id, { rotation: -90 });
    expect(item(id).rotation).toBe(270);
  });

  it("ignores an unknown id", () => {
    store.updateItem("missing", { x: 1 });
    expect(store.canUndo).toBe(false);
  });

  it("does not create a step when nothing changes", () => {
    const id = store.addPhoto("asset-1", 100, 100);
    store.undo();
    store.redo();
    store.updateItem(id, { x: item(id).x });

    expect(store.canRedo).toBe(false);
    store.undo();
    expect(store.currentPage.items).toEqual([]);
  });
});

describe("transient updates and commit", () => {
  it("changes the state without creating an undo step", () => {
    const id = store.addPhoto("asset-1", 100, 100);
    store.updateItem(id, { x: 10 });
    store.undo();
    store.updateItem(id, { x: 30 }, { transient: true });
    store.updateItem(id, { x: 40 }, { transient: true });

    expect(item(id).x).toBe(40);
    // No step was recorded: one would have emptied the redo stack.
    expect(store.canRedo).toBe(true);
    // Brought back to where they started, the changes leave nothing behind.
    store.updateItem(id, { x: 105 }, { transient: true });
    store.undo();
    expect(store.currentPage.items).toEqual([]);
    expect(store.canUndo).toBe(false);
  });

  it("turns a whole drag into one step on commit", () => {
    const id = store.addPhoto("asset-1", 100, 100);
    for (const x of [110, 120, 130, 140]) {
      store.updateItem(id, { x, y: 60 }, { transient: true });
    }
    store.commit();

    store.undo();
    expect(item(id)).toMatchObject({ x: 105, y: 148.5 });
    store.undo();
    expect(store.currentPage.items).toEqual([]);

    store.redo();
    store.redo();
    expect(item(id)).toMatchObject({ x: 140, y: 60 });
    expect(store.canRedo).toBe(false);
  });

  it("keeps the history when a key held down moves an item many times", () => {
    const id = store.addPhoto("asset-1", 100, 100);
    store.rotateBy(id, 90);
    // More repeats of an arrow key than the history has room for steps.
    for (let moved = 1; moved <= HISTORY_LIMIT + 20; moved++) {
      store.updateItem(id, { x: 105 - moved }, { transient: true });
    }
    // The key is released.
    store.commit();

    store.undo();
    expect(item(id)).toMatchObject({ x: 105, rotation: 90 });
    store.undo();
    expect(item(id).rotation).toBe(0);
    store.undo();
    expect(store.currentPage.items).toEqual([]);
    expect(store.canUndo).toBe(false);
  });

  it("does nothing on commit when nothing changed", () => {
    const id = store.addPhoto("asset-1", 100, 100);
    store.undo();
    store.commit();
    expect(store.canRedo).toBe(true);

    store.redo();
    store.updateItem(id, { x: 50 }, { transient: true });
    store.updateItem(id, { x: 105 }, { transient: true });
    store.commit();
    store.undo();
    expect(store.currentPage.items).toEqual([]);
  });

  it("keeps the redo stack until the transient change is committed", () => {
    const id = store.addPhoto("asset-1", 100, 100);
    store.updateItem(id, { x: 10 });
    store.undo();

    store.updateItem(id, { x: 70 }, { transient: true });
    expect(store.canRedo).toBe(true);
    store.commit();
    expect(store.canRedo).toBe(false);
  });

  it("merges pending transient changes into the next step", () => {
    const id = store.addText("Hello");
    store.updateItem(id, { height: 30 }, { transient: true });
    store.updateItem(id, { bold: true });

    store.undo();
    expect(item(id)).toMatchObject({ bold: false });
    expect(item(id).height).not.toBe(30);
    store.redo();
    expect(item(id)).toMatchObject({ bold: true, height: 30 });
  });

  it("undoes a gesture in progress as a step of its own", () => {
    const id = store.addPhoto("asset-1", 100, 100);
    store.updateItem(id, { x: 10 });
    store.updateItem(id, { x: 60 }, { transient: true });
    store.updateItem(id, { x: 99 }, { transient: true });

    // Only the gesture is reverted: the step before it is kept.
    store.undo();
    expect(item(id).x).toBe(10);
    store.redo();
    expect(item(id).x).toBe(99);
    store.undo();
    store.undo();
    expect(item(id).x).toBe(105);
    store.undo();
    expect(store.currentPage.items).toEqual([]);
    expect(store.canUndo).toBe(false);
  });

  it("keeps the step undone when the gesture goes on after an undo", () => {
    const id = store.addPhoto("asset-1", 100, 100);
    store.updateItem(id, { x: 10 });
    // A drag is in progress when Ctrl+Z is pressed, then it ends.
    store.updateItem(id, { x: 70 }, { transient: true });
    store.undo();
    store.updateItem(id, { x: 80 }, { transient: true });
    store.commit();

    expect(item(id).x).toBe(80);
    store.undo();
    expect(item(id).x).toBe(10);
    store.undo();
    expect(item(id).x).toBe(105);
  });

  it("has nothing to redo once a gesture is in progress", () => {
    const id = store.addPhoto("asset-1", 100, 100);
    store.updateItem(id, { x: 10 });
    store.undo();
    store.updateItem(id, { x: 55 }, { transient: true });

    // The gesture is a new change: it is kept, and the undone step is gone.
    store.redo();
    expect(item(id).x).toBe(55);
    expect(store.canRedo).toBe(false);
    store.undo();
    expect(item(id).x).toBe(105);
    store.redo();
    expect(item(id).x).toBe(55);
  });
});

describe("derived updates", () => {
  it("joins the last step instead of waiting for the next one", () => {
    const id = store.addText("Hello");
    store.updateItem(id, { fontSize: 48 });
    store.updateItem(id, { height: 30 }, { derived: true });

    // Nothing is pending: a commit with no other change is not a step.
    store.commit();
    store.undo();
    expect(item(id)).toMatchObject({ fontSize: 24 });
    store.redo();
    expect(item(id)).toMatchObject({ fontSize: 48, height: 30 });
    expect(store.canRedo).toBe(false);
  });

  it("is not a step and keeps the redo stack", () => {
    const id = store.addText("Hello");
    store.updateItem(id, { bold: true });
    store.undo();
    store.updateItem(id, { height: 30 }, { derived: true });

    expect(store.canRedo).toBe(true);
    store.undo();
    expect(store.currentPage.items).toEqual([]);
    expect(store.canUndo).toBe(false);
    store.redo();
    expect(item(id)).toMatchObject({ bold: false, height: 30 });
  });

  it("is part of the gesture when one is in progress", () => {
    const id = store.addText("Hello");
    store.updateItem(id, { width: 40 }, { transient: true });
    store.updateItem(id, { height: 30 }, { derived: true });

    // Undone with the gesture, and only with it.
    store.undo();
    expect(item(id)).toMatchObject({ width: 100 });
    expect(item(id).height).not.toBe(30);
    store.undo();
    expect(store.currentPage.items).toEqual([]);
    store.redo();
    expect(item(id)).toMatchObject({ width: 100 });
    expect(item(id).height).not.toBe(30);

    store.updateItem(id, { width: 40 }, { transient: true });
    store.updateItem(id, { height: 30 }, { derived: true });
    store.commit();
    store.undo();
    expect(item(id)).toMatchObject({ width: 100 });
    store.redo();
    expect(item(id)).toMatchObject({ width: 40, height: 30 });
  });

  it("comes back to the page of the step it joined", () => {
    const id = store.addText("Hello");
    store.addPage();
    store.goToPage(0);
    store.updateItem(id, { height: 30 }, { derived: true });

    store.undo();
    store.redo();
    expect(store.currentPageIndex).toBe(1);
  });
});

describe("undo and redo", () => {
  it("walks back and forth through the steps", () => {
    const id = store.addPhoto("asset-1", 100, 100);
    store.updateItem(id, { x: 10 });
    store.updateItem(id, { x: 20 });

    store.undo();
    expect(item(id).x).toBe(10);
    store.undo();
    expect(item(id).x).toBe(105);
    store.redo();
    expect(item(id).x).toBe(10);
    store.redo();
    expect(item(id).x).toBe(20);
    expect(store.canRedo).toBe(false);
  });

  it("does nothing when there is nothing to undo or redo", () => {
    store.undo();
    store.redo();
    expect(store.pages).toHaveLength(1);
    expect(store.canUndo).toBe(false);
    expect(store.canRedo).toBe(false);
  });

  it("clears the redo stack when a new step is made", () => {
    const id = store.addPhoto("asset-1", 100, 100);
    store.updateItem(id, { x: 10 });
    store.undo();
    store.updateItem(id, { y: 10 });

    expect(store.canRedo).toBe(false);
    store.redo();
    expect(item(id)).toMatchObject({ x: 105, y: 10 });
  });

  it("keeps at most the last 100 steps", () => {
    const id = store.addPhoto("asset-1", 100, 100);
    for (let step = 1; step <= HISTORY_LIMIT + 20; step++) {
      store.updateItem(id, { x: step });
    }

    let undone = 0;
    while (store.canUndo) {
      store.undo();
      undone++;
    }
    expect(undone).toBe(HISTORY_LIMIT);
    expect(item(id).x).toBe(20);
  });

  it("restores plain data that is independent from the history", () => {
    const id = store.addPhoto("asset-1", 100, 100);
    store.updateItem(id, { x: 10 });
    store.undo();
    // Changing the restored item must not reach the steps kept for redo.
    store.updateItem(id, { x: 55 }, { transient: true });
    store.updateItem(id, { x: 105 }, { transient: true });
    store.redo();
    expect(item(id).x).toBe(10);
    store.undo();
    expect(item(id).x).toBe(105);
  });
});

describe("selection", () => {
  it("selects an item of the current page and clears with null", () => {
    const first = store.addPhoto("asset-1", 100, 100);
    store.addPhoto("asset-2", 100, 100);

    store.select(first);
    expect(store.selectedItem).toBe(item(first));
    store.select(null);
    expect(store.selectedId).toBeNull();
    expect(store.selectedItem).toBeNull();
  });

  it("refuses an id that is not on the current page", () => {
    const id = store.addPhoto("asset-1", 100, 100);
    store.select("missing");
    expect(store.selectedId).toBeNull();

    store.addPage();
    store.select(id);
    expect(store.selectedId).toBeNull();
  });

  it("is not an undo step", () => {
    const id = store.addPhoto("asset-1", 100, 100);
    store.select(null);
    store.select(id);

    store.undo();
    expect(store.canUndo).toBe(false);
  });

  it("survives undo and redo while the item still exists", () => {
    const id = store.addPhoto("asset-1", 100, 100);
    store.updateItem(id, { x: 10 });

    store.undo();
    expect(store.selectedId).toBe(id);
    expect(store.selectedItem).toBe(item(id));
    store.redo();
    expect(store.selectedId).toBe(id);
  });

  it("is cleared when undo removes the selected item", () => {
    const id = store.addPhoto("asset-1", 100, 100);
    expect(store.selectedId).toBe(id);

    store.undo();
    expect(store.selectedId).toBeNull();
    expect(store.selectedItem).toBeNull();
  });

  it("is cleared when redo removes the selected item", () => {
    const id = store.addPhoto("asset-1", 100, 100);
    store.removeItem(id);
    store.undo();
    store.select(id);

    store.redo();
    expect(store.selectedId).toBeNull();
  });
});

describe("removeItem", () => {
  it("removes the item and its selection in one step", () => {
    const first = store.addPhoto("asset-1", 100, 100);
    const second = store.addText("Text");
    store.removeItem(second);

    expect(itemIds()).toEqual([first]);
    expect(store.selectedId).toBeNull();

    store.undo();
    expect(itemIds()).toEqual([first, second]);
  });

  it("keeps the selection of another item", () => {
    const first = store.addPhoto("asset-1", 100, 100);
    const second = store.addText("Text");
    store.select(first);
    store.removeItem(second);

    expect(store.selectedId).toBe(first);
  });
});

describe("bringToFront", () => {
  it("moves the item to the end of the stacking order", () => {
    const first = store.addPhoto("asset-1", 100, 100);
    const second = store.addPhoto("asset-2", 100, 100);
    const third = store.addText("Text");
    store.bringToFront(first);

    expect(itemIds()).toEqual([second, third, first]);
    store.undo();
    expect(itemIds()).toEqual([first, second, third]);
  });

  it("does not create a step for the item already in front", () => {
    store.addPhoto("asset-1", 100, 100);
    const front = store.addPhoto("asset-2", 100, 100);
    store.undo();
    store.redo();
    store.bringToFront(front);

    store.undo();
    store.undo();
    expect(store.currentPage.items).toEqual([]);
  });
});

describe("rotateBy", () => {
  it("adds the angle and normalises it to [0, 360)", () => {
    const id = store.addPhoto("asset-1", 100, 100);

    store.rotateBy(id, 90);
    expect(item(id).rotation).toBe(90);
    store.rotateBy(id, 90);
    store.rotateBy(id, 90);
    store.rotateBy(id, 90);
    expect(item(id).rotation).toBe(0);
    store.rotateBy(id, -90);
    expect(item(id).rotation).toBe(270);
    store.rotateBy(id, 810);
    expect(item(id).rotation).toBe(0);
  });

  it("leaves an angle with two decimals, as the rotation handle does", () => {
    const id = store.addPhoto("asset-1", 100, 100);
    store.updateItem(id, { rotation: 33.33 });
    store.rotateBy(id, 90);
    // 33.33 + 90 is 123.32999999999998.
    expect(item(id).rotation).toBe(123.33);

    // Tidying the angle the way the end of a transform does changes nothing,
    // so it cannot be an undo step that does nothing visible.
    store.undo();
    store.redo();
    store.updateItem(id, {
      rotation: Math.round(item(id).rotation * 100) / 100
    });
    store.undo();
    expect(item(id).rotation).toBe(33.33);
  });

  it("keeps every quarter turn of a two-decimal angle stable", () => {
    const id = store.addPhoto("asset-1", 100, 100);
    for (let hundredths = 0; hundredths < 36000; hundredths += 7) {
      store.updateItem(id, { rotation: hundredths / 100 }, { transient: true });
      store.rotateBy(id, 90);
      const { rotation } = item(id);
      expect(rotation).toBeGreaterThanOrEqual(0);
      expect(rotation).toBeLessThan(360);
      expect(Math.round(rotation * 100) / 100).toBe(rotation);
      store.updateItem(id, { rotation }, { transient: true });
      expect(item(id).rotation).toBe(rotation);
    }
  });

  it("is one undo step per call", () => {
    const id = store.addPhoto("asset-1", 100, 100);
    store.rotateBy(id, 90);
    store.rotateBy(id, 90);

    store.undo();
    expect(item(id).rotation).toBe(90);
    store.undo();
    expect(item(id).rotation).toBe(0);
  });
});

describe("setOrientation", () => {
  it("changes the orientation of the current page only", () => {
    store.addPage();
    store.setOrientation("landscape");

    expect(store.pages.map(page => page.orientation)).toEqual([
      "portrait",
      "landscape"
    ]);
  });

  it("keeps the coordinates of items that are still on the page", () => {
    const id = store.addPhoto("asset-1", 100, 100);
    store.updateItem(id, { x: 150, y: 200 });
    store.setOrientation("landscape");

    expect(item(id)).toMatchObject({ x: 150, y: 200 });
  });

  it("moves back the items whose centre falls outside the new page", () => {
    const id = store.addPhoto("asset-1", 100, 100);
    store.updateItem(id, { x: 150, y: 280 });
    store.setOrientation("landscape");
    expect(item(id)).toMatchObject({ x: 150, y: 210 });

    store.updateItem(id, { x: 290, y: 100 });
    store.setOrientation("portrait");
    expect(item(id)).toMatchObject({ x: 210, y: 100 });
  });

  it("is one undo step that also restores the moved items", () => {
    const id = store.addPhoto("asset-1", 100, 100);
    store.updateItem(id, { y: 280 });
    store.setOrientation("landscape");

    store.undo();
    expect(store.currentPage.orientation).toBe("portrait");
    expect(item(id).y).toBe(280);
  });

  it("does nothing when the orientation is unchanged", () => {
    store.setOrientation("portrait");
    expect(store.canUndo).toBe(false);
  });
});

describe("pages", () => {
  it("appends a page that becomes the current one", () => {
    store.addPhoto("asset-1", 100, 100);
    store.addPage("landscape");

    expect(store.pages).toHaveLength(2);
    expect(store.currentPageIndex).toBe(1);
    expect(store.currentPage.orientation).toBe("landscape");
    expect(store.currentPage.items).toEqual([]);
    expect(store.selectedId).toBeNull();
  });

  it("adds a portrait page by default", () => {
    store.setOrientation("landscape");
    store.addPage();
    expect(store.currentPage.orientation).toBe("portrait");
  });

  it("gives every page its own id", () => {
    store.addPage();
    store.addPage();
    expect(new Set(store.pages.map(page => page.id)).size).toBe(3);
  });

  it("adds items to the current page only", () => {
    store.addPage();
    store.addPhoto("asset-1", 100, 100);

    expect(store.pages[0]?.items).toHaveLength(0);
    expect(store.pages[1]?.items).toHaveLength(1);
  });

  it("goes to a page and clears the selection", () => {
    const id = store.addPhoto("asset-1", 100, 100);
    store.addPage();
    store.goToPage(0);

    expect(store.currentPageIndex).toBe(0);
    store.select(id);
    store.goToPage(1);
    expect(store.currentPageIndex).toBe(1);
    expect(store.selectedId).toBeNull();
  });

  it("ignores a page index that does not exist", () => {
    store.addPage();
    store.goToPage(5);
    store.goToPage(-1);
    expect(store.currentPageIndex).toBe(1);
  });

  it("does not make navigation an undo step", () => {
    store.addPage();
    store.goToPage(0);
    store.undo();

    expect(store.pages).toHaveLength(1);
    expect(store.canUndo).toBe(false);
  });

  it("never removes the last page", () => {
    store.removePage(0);
    expect(store.pages).toHaveLength(1);
    expect(store.canUndo).toBe(false);
  });

  it("ignores a page index that does not exist on removal", () => {
    store.addPage();
    store.removePage(7);
    expect(store.pages).toHaveLength(2);
  });

  it("shows the next page after removing the current one", () => {
    store.addPage();
    store.addPage();
    const [, second, third] = store.pages.map(page => page.id);
    store.goToPage(1);
    store.addPhoto("asset-1", 100, 100);
    store.removePage(1);

    expect(store.pages.map(page => page.id)).not.toContain(second);
    expect(store.currentPageIndex).toBe(1);
    expect(store.currentPage.id).toBe(third);
    expect(store.selectedId).toBeNull();
  });

  it("shows the previous page after removing the current last one", () => {
    store.addPage();
    store.removePage(1);
    expect(store.currentPageIndex).toBe(0);
  });

  it("stays on the same page when an earlier page is removed", () => {
    store.addPage();
    store.addPage();
    const shown = store.currentPage.id;
    const id = store.addPhoto("asset-1", 100, 100);
    store.removePage(0);

    expect(store.currentPageIndex).toBe(1);
    expect(store.currentPage.id).toBe(shown);
    expect(store.selectedId).toBe(id);
  });

  it("undoes a page removal with its items and comes back to it", () => {
    store.addPage();
    const id = store.addPhoto("asset-1", 100, 100);
    store.removePage(1);
    expect(store.currentPageIndex).toBe(0);

    store.undo();
    expect(store.pages).toHaveLength(2);
    expect(store.currentPageIndex).toBe(1);
    expect(itemIds()).toEqual([id]);
  });

  it("undoes and redoes a page addition", () => {
    store.addPage();
    store.undo();
    expect(store.pages).toHaveLength(1);
    expect(store.currentPageIndex).toBe(0);

    store.redo();
    expect(store.pages).toHaveLength(2);
    expect(store.currentPageIndex).toBe(1);
  });

  it("comes back to the page where the undone change was made", () => {
    store.addPage();
    const id = store.addPhoto("asset-1", 100, 100);
    store.goToPage(0);

    store.undo();
    expect(store.currentPageIndex).toBe(1);
    expect(store.currentPage.items).toEqual([]);

    store.goToPage(0);
    store.redo();
    expect(store.currentPageIndex).toBe(1);
    expect(itemIds()).toEqual([id]);
  });
});

describe("serialisation", () => {
  it("exports a deep copy of the pages", () => {
    const id = store.addPhoto("asset-1", 1600, 1200);
    const project = store.toProject();

    expect(project.version).toBe(1);
    expect(project.pages).toEqual(store.pages);
    expect(JSON.parse(JSON.stringify(project))).toEqual(project);

    store.updateItem(id, { x: 1 });
    expect(project.pages[0]?.items[0]?.x).toBe(105);
  });

  it("loads a project, resets the history and the selection", () => {
    store.addPhoto("asset-1", 100, 100);
    store.addPage();
    const project: Project = {
      version: 1,
      pages: [
        {
          id: "page-a",
          orientation: "landscape",
          items: [
            {
              id: "text-a",
              type: "text",
              x: 50,
              y: 60,
              width: 100,
              height: 10,
              rotation: 0,
              text: "Loaded",
              fontFamily: "Caveat",
              fontSize: 30,
              color: "#000000",
              align: "center",
              bold: false,
              italic: false
            }
          ]
        }
      ]
    };
    store.loadProject(project);

    expect(store.pages).toEqual(project.pages);
    expect(store.currentPageIndex).toBe(0);
    expect(store.selectedId).toBeNull();
    expect(store.canUndo).toBe(false);
    expect(store.canRedo).toBe(false);
  });

  it("does not share data with the loaded project", () => {
    store.addText("Hello");
    const project = store.toProject();
    store.loadProject(project);
    const id = project.pages[0]?.items[0]?.id ?? "";
    store.updateItem(id, { x: 1 });

    expect(project.pages[0]?.items[0]?.x).toBe(105);
    store.undo();
    expect(item(id).x).toBe(105);
    expect(store.canUndo).toBe(false);
  });

  it("falls back to one blank page for a project without pages", () => {
    store.loadProject({ version: 1, pages: [] });
    expect(store.pages).toHaveLength(1);
    expect(store.currentPage.items).toEqual([]);
  });
});

describe("isEmpty", () => {
  it("is true for a new document", () => {
    expect(store.isEmpty).toBe(true);
  });

  it("follows the first item, and its undo", () => {
    store.addText("Hello");
    expect(store.isEmpty).toBe(false);
    store.undo();
    expect(store.isEmpty).toBe(true);
    store.redo();
    expect(store.isEmpty).toBe(false);
  });

  it("counts the items of every page, not only of the one shown", () => {
    store.addText("Hello");
    store.addPage();
    expect(store.currentPage.items).toEqual([]);
    expect(store.isEmpty).toBe(false);
  });

  it("is true again once the last item is deleted, whatever the pages", () => {
    const id = store.addText("Hello");
    store.addPage();
    store.goToPage(0);
    store.removeItem(id);
    expect(store.pageCount).toBe(2);
    expect(store.isEmpty).toBe(true);
  });
});

describe("pageCount", () => {
  it("follows addPage, removePage, undo and redo", () => {
    expect(store.pageCount).toBe(1);
    store.addPage();
    store.addPage();
    expect(store.pageCount).toBe(3);

    store.removePage(0);
    expect(store.pageCount).toBe(2);
    store.undo();
    expect(store.pageCount).toBe(3);
    store.undo();
    expect(store.pageCount).toBe(2);
    store.redo();
    expect(store.pageCount).toBe(3);
  });

  it("follows a loaded project", () => {
    store.addPage();
    store.loadProject({ version: 1, pages: [] });
    expect(store.pageCount).toBe(1);
  });
});

describe("addPage at an index", () => {
  function pageIds(): string[] {
    return store.pages.map(page => page.id);
  }

  it("inserts the page there and shows it", () => {
    store.addPage();
    const [first, last] = pageIds();
    store.goToPage(0);
    store.addPage("landscape", 1);

    expect(store.pageCount).toBe(3);
    expect(store.currentPageIndex).toBe(1);
    expect(store.currentPage.orientation).toBe("landscape");
    expect(store.currentPage.items).toEqual([]);
    expect(pageIds()).toEqual([first, store.currentPage.id, last]);
  });

  it("clears the selection", () => {
    const id = store.addPhoto("asset-1", 100, 100);
    expect(store.selectedId).toBe(id);
    store.addPage("portrait", 1);
    expect(store.selectedId).toBeNull();
  });

  it("is one undo step, which comes back to the page it was added from", () => {
    store.addPage();
    const [first, last] = pageIds();
    store.loadProject(store.toProject());
    store.goToPage(1);
    store.addPage("portrait", 0);
    expect(store.currentPageIndex).toBe(0);

    store.undo();
    expect(pageIds()).toEqual([first, last]);
    expect(store.currentPageIndex).toBe(1);
    expect(store.canUndo).toBe(false);

    store.redo();
    expect(store.pageCount).toBe(3);
    expect(store.currentPageIndex).toBe(0);
  });

  it("brings an index outside the document back to its nearest end", () => {
    store.addPage();
    store.goToPage(0);
    const before = pageIds();

    store.addPage("portrait", 99);
    expect(store.currentPageIndex).toBe(2);
    expect(pageIds().slice(0, 2)).toEqual(before);

    store.addPage("portrait", -5);
    expect(store.currentPageIndex).toBe(0);
    expect(pageIds().slice(1, 3)).toEqual(before);
  });

  it("appends the page when no index is given, whatever page is shown", () => {
    store.addPage();
    store.addPage();
    const before = pageIds();
    store.goToPage(0);
    store.addPage("landscape");

    expect(store.currentPageIndex).toBe(3);
    expect(pageIds().slice(0, 3)).toEqual(before);
  });
});

describe("addPhoto at a point", () => {
  it("keeps the cascade when no centre is given", () => {
    const first = item(store.addPhoto("asset-1", 100, 100, {}));
    const second = item(
      store.addPhoto("asset-1", 100, 100, { snapToGrid: true })
    );

    expect([first.x, first.y]).toEqual([105, 148.5]);
    expect([second.x, second.y]).toEqual([110, 153.5]);
  });

  it("puts the centre of the photo on the point", () => {
    const id = store.addPhoto("asset-1", 1600, 1200, {
      centre: { x: 60.3, y: 80.7 }
    });
    const photo = item(id) as PhotoItem;

    expect([photo.x, photo.y]).toEqual([60.3, 80.7]);
    // Same size and crop as a photo added from a button.
    expect(photo.width).toBeCloseTo(126, 9);
    expect(photo.height).toBeCloseTo(94.5, 9);
    expect(photo.crop).toEqual({ x: 0, y: 0, width: 1600, height: 1200 });
  });

  it("does not look for a free place: two photos can share a point", () => {
    const centre = { x: 50, y: 50 };
    const first = item(store.addPhoto("asset-1", 100, 100, { centre }));
    const second = item(store.addPhoto("asset-1", 100, 100, { centre }));
    expect([second.x, second.y]).toEqual([first.x, first.y]);
  });

  it("brings a point outside the page back to the page", () => {
    const id = store.addPhoto("asset-1", 100, 100, {
      centre: { x: -20, y: 400 }
    });
    expect(item(id)).toMatchObject({ x: 0, y: 297 });

    store.setOrientation("landscape");
    const other = store.addPhoto("asset-1", 100, 100, {
      centre: { x: 400, y: 100 }
    });
    expect(item(other)).toMatchObject({ x: 297, y: 100 });
  });

  it("puts the nearest edges on the grid when it snaps", () => {
    // 126 x 94.5 mm: the right edge would be at 124 and the top at 34.75.
    const centre = { x: 61, y: 82 };
    const snapped = item(
      store.addPhoto("asset-1", 1600, 1200, { centre, snapToGrid: true })
    );
    const bounds = itemBounds(snapped);

    expect(snapped.x).toBeCloseTo(62, 9);
    expect(snapped.y).toBeCloseTo(82.25, 9);
    expect((bounds.x + bounds.width) / GRID_STEP_MM).toBeCloseTo(25, 9);
    expect(bounds.y / GRID_STEP_MM).toBeCloseTo(7, 9);

    const free = item(
      store.addPhoto("asset-1", 1600, 1200, { centre, snapToGrid: false })
    );
    expect([free.x, free.y]).toEqual([61, 82]);
  });

  it("is one undo step and selects the photo", () => {
    const id = store.addPhoto("asset-1", 100, 100, {
      centre: { x: 40, y: 40 }
    });
    expect(store.selectedId).toBe(id);

    store.undo();
    expect(store.currentPage.items).toEqual([]);
    expect(store.canUndo).toBe(false);
  });
});

describe("referencesAsset", () => {
  it("is true for a photo of any page, shown or not", () => {
    store.addPhoto("asset-1", 100, 100);
    store.addPage();
    store.addPhoto("asset-2", 100, 100);

    expect(store.referencesAsset("asset-1")).toBe(true);
    expect(store.referencesAsset("asset-2")).toBe(true);
  });

  it("is true for a deleted photo that undo can bring back", () => {
    const id = store.addPhoto("asset-1", 100, 100);
    store.removeItem(id);

    expect(store.currentPage.items).toEqual([]);
    expect(store.referencesAsset("asset-1")).toBe(true);
  });

  it("is true for a photo whose addition was undone, until redo is lost", () => {
    store.addPhoto("asset-1", 100, 100);
    store.undo();
    expect(store.canUndo).toBe(false);
    expect(store.referencesAsset("asset-1")).toBe(true);

    store.addText("Text");
    expect(store.canRedo).toBe(false);
    expect(store.referencesAsset("asset-1")).toBe(false);
  });

  it("is true for a photo that only the last undo step still holds", () => {
    store.addPhoto("asset-1", 100, 100);
    store.loadProject(store.toProject());
    // A change that is not committed yet, as a gesture in progress makes.
    store.currentPage.items = [];

    expect(store.referencesAsset("asset-1")).toBe(true);
    store.commit();
    expect(store.referencesAsset("asset-1")).toBe(true);
  });

  it("is false once a project is loaded without the photo", () => {
    const id = store.addPhoto("asset-1", 100, 100);
    store.removeItem(id);
    store.loadProject({ version: 1, pages: [] });

    expect(store.referencesAsset("asset-1")).toBe(false);
  });

  it("is false for an unknown id", () => {
    store.addPhoto("asset-1", 100, 100);
    expect(store.referencesAsset("asset-2")).toBe(false);
    expect(store.referencesAsset("")).toBe(false);
  });

  it("tells an id from another one that starts with it", () => {
    store.addPhoto("asset-10", 100, 100);
    expect(store.referencesAsset("asset-1")).toBe(false);
    expect(store.referencesAsset("asset-10")).toBe(true);
  });

  it("is not fooled by a text that reads like a reference", () => {
    store.addText('"assetId":"asset-1"');
    expect(store.referencesAsset("asset-1")).toBe(false);
  });
});

describe("discardTransient", () => {
  it("puts a moved item back without touching the history", () => {
    const id = store.addPhoto("asset-1", 100, 100);
    store.updateItem(id, { x: 10 });
    store.updateItem(id, { x: 20 });
    store.undo();
    store.updateItem(id, { x: 30, rotation: 45 }, { transient: true });
    store.discardTransient();

    expect(item(id)).toMatchObject({ x: 10, rotation: 0 });
    // The redo stack is as it was: a recorded step would have emptied it.
    expect(store.canRedo).toBe(true);
    store.redo();
    expect(item(id).x).toBe(20);
    expect(store.canRedo).toBe(false);
    // And so are the steps before it.
    store.undo();
    store.undo();
    expect(item(id).x).toBe(105);
    store.undo();
    expect(store.currentPage.items).toEqual([]);
    expect(store.canUndo).toBe(false);
  });

  it("leaves nothing for a following commit to record", () => {
    const id = store.addPhoto("asset-1", 100, 100);
    store.updateItem(id, { x: 30 }, { transient: true });
    store.discardTransient();
    store.commit();

    store.undo();
    expect(store.currentPage.items).toEqual([]);
    expect(store.canUndo).toBe(false);
  });

  it("does nothing when no change is pending", () => {
    const id = store.addPhoto("asset-1", 100, 100);
    const page = store.currentPage;
    store.discardTransient();

    // Not even replaced by an equal copy: nothing has to be drawn again.
    expect(store.currentPage).toBe(page);
    expect(store.selectedId).toBe(id);
    expect(store.canRedo).toBe(false);
  });

  it("stays on the page shown, which navigation changed since the last step", () => {
    const id = store.addPhoto("asset-1", 100, 100);
    store.addPage();
    store.goToPage(0);
    store.updateItem(id, { x: 30 }, { transient: true });
    store.discardTransient();

    expect(store.currentPageIndex).toBe(0);
    expect(item(id).x).toBe(105);
    expect(store.pageCount).toBe(2);
  });

  it("keeps the selection of an item that is still there", () => {
    const id = store.addPhoto("asset-1", 100, 100);
    store.updateItem(id, { x: 30 }, { transient: true });
    store.discardTransient();

    expect(store.selectedId).toBe(id);
    expect(store.selectedItem).toMatchObject({ id, x: 105 });
  });

  it("clears the selection of an item that is gone with the changes", () => {
    store.addPhoto("asset-1", 100, 100);
    const pending: PhotoItem = {
      ...(store.currentPage.items[0] as PhotoItem),
      id: "pending"
    };
    store.currentPage.items.push(pending);
    store.select("pending");
    expect(store.selectedId).toBe("pending");

    store.discardTransient();
    expect(itemIds()).not.toContain("pending");
    expect(store.selectedId).toBeNull();
  });

  it("drops a derived update made during the gesture", () => {
    const id = store.addText("Hello");
    const { width, height } = item(id);
    store.updateItem(id, { width: 40 }, { transient: true });
    store.updateItem(id, { height: 30 }, { derived: true });
    store.discardTransient();

    expect(item(id)).toMatchObject({ width, height });
    store.undo();
    expect(store.currentPage.items).toEqual([]);
    expect(store.canUndo).toBe(false);
  });

  it("keeps a derived update that joined the last step before the gesture", () => {
    const id = store.addText("Hello");
    store.updateItem(id, { height: 30 }, { derived: true });
    store.updateItem(id, { x: 30 }, { transient: true });
    store.discardTransient();

    expect(item(id)).toMatchObject({ x: 105, height: 30 });
  });
});

describe("a crop in progress when the page changes", () => {
  const CROPPED = { x: 100, y: 100, width: 800, height: 600 };
  const FULL = { x: 0, y: 0, width: 1600, height: 1200 };

  let ui: ReturnType<typeof useEditorUiStore>;
  let id: string;
  let stopCanvas: () => void;

  beforeEach(() => {
    ui = useEditorUiStore();
    id = store.addPhoto("asset-1", 1600, 1200);
    store.addPage();
    store.goToPage(0);
    // What the canvas does when crop mode ends, however it ends: it applies
    // the rectangle drawn to the item, which it looks up on the page shown.
    stopCanvas = watch(
      () => ui.cropItemId,
      (_current, previous) => {
        if (previous) store.updateItem(previous, { crop: CROPPED });
      },
      { flush: "sync" }
    );
    ui.startCrop(id);
  });

  afterEach(() => {
    stopCanvas();
  });

  function cropOnFirstPage(): unknown {
    const photo = store.pages[0]?.items[0];
    return photo?.type === "photo" ? photo.crop : undefined;
  }

  it("is applied as an undo step of its own when settleEdits ends it first", () => {
    ui.settleEdits();
    store.goToPage(1);

    expect(ui.cropItemId).toBeNull();
    expect(store.currentPageIndex).toBe(1);
    expect(cropOnFirstPage()).toEqual(CROPPED);

    // One step back: the crop only, on the page it was made on.
    store.undo();
    expect(store.currentPageIndex).toBe(0);
    expect(cropOnFirstPage()).toEqual(FULL);
    expect(store.pageCount).toBe(2);
    expect(itemIds()).toEqual([id]);
  });

  it("is applied before a page is added, and not as part of that step", () => {
    ui.settleEdits();
    store.addPage(store.currentPage.orientation, 1);

    expect(cropOnFirstPage()).toEqual(CROPPED);
    store.undo();
    expect(store.pageCount).toBe(2);
    expect(cropOnFirstPage()).toEqual(CROPPED);
    store.undo();
    expect(cropOnFirstPage()).toEqual(FULL);
  });

  it("is lost when the page changes while it is still in progress", () => {
    store.goToPage(1);

    expect(ui.cropItemId).toBeNull();
    expect(cropOnFirstPage()).toEqual(FULL);
  });
});

describe("the current page while the pages change", () => {
  // What a synchronous watcher sees: it runs inside the action, between the
  // write of the pages and the write of the index of the page shown.
  let seen: string[];
  let stop: () => void;

  beforeEach(() => {
    store.addPage("landscape");
    store.addPage("portrait");
    seen = [];
    stop = watch(
      [() => store.pages.length, () => store.currentPageIndex],
      () => seen.push(store.currentPage.id),
      { flush: "sync" }
    );
  });

  afterEach(() => stop());

  function pageIds(): string[] {
    return store.pages.map(page => page.id);
  }

  it("is there when the last page is removed while it is shown", () => {
    const [first, second] = pageIds();

    expect(() => store.removePage(2)).not.toThrow();

    expect(store.currentPageIndex).toBe(1);
    expect(store.currentPage.id).toBe(second);
    expect(pageIds()).toEqual([first, second]);
    expect(seen.length).toBeGreaterThan(0);
  });

  it("is there when a page before the last one, which is shown, is removed", () => {
    const [first, , third] = pageIds();

    expect(() => store.removePage(1)).not.toThrow();

    expect(store.currentPageIndex).toBe(1);
    expect(store.currentPage.id).toBe(third);
    expect(pageIds()).toEqual([first, third]);
  });

  it.each([
    [0, 0],
    [0, 1],
    [1, 1],
    [1, 2],
    [2, 0]
  ])("is there when page %i shows and page %i is removed", (shown, removed) => {
    store.goToPage(shown);
    const ids = pageIds();
    const kept = ids.filter((_, index) => index !== removed);

    expect(() => store.removePage(removed)).not.toThrow();

    expect(pageIds()).toEqual(kept);
    expect(store.currentPage.id).toBe(
      shown === removed ? kept[Math.min(shown, kept.length - 1)] : ids[shown]
    );
  });

  it("is there through undo and redo of added and removed pages", () => {
    store.removePage(2);
    store.removePage(1);
    const history = (): void => {
      // Back to one page, the first step of all, and forward again.
      while (store.canUndo) store.undo();
      while (store.canRedo) store.redo();
    };

    expect(history).not.toThrow();
    expect(store.pageCount).toBe(1);
    expect(store.currentPageIndex).toBe(0);
  });

  it("is there when an added page is undone from that page", () => {
    expect(store.currentPageIndex).toBe(2);

    expect(() => store.undo()).not.toThrow();

    expect(store.pageCount).toBe(2);
    expect(store.currentPageIndex).toBe(1);
  });

  it("is there when a shorter project is loaded", () => {
    const project: Project = {
      version: 1,
      pages: [{ id: "only", orientation: "portrait", items: [] }]
    };

    expect(() => store.loadProject(project)).not.toThrow();

    expect(store.currentPageIndex).toBe(0);
    expect(store.currentPage.id).toBe("only");
    expect(seen.at(-1)).toBe("only");
  });
});

describe("loadProject options", () => {
  const project: Project = {
    version: 1,
    pages: [
      { id: "one", orientation: "portrait", items: [] },
      { id: "two", orientation: "landscape", items: [] },
      { id: "three", orientation: "portrait", items: [] }
    ]
  };

  it("shows the page asked for", () => {
    store.loadProject(project, { pageIndex: 1 });
    expect(store.currentPageIndex).toBe(1);
    expect(store.currentPage.id).toBe("two");
    expect(store.currentPage.orientation).toBe("landscape");
  });

  it.each([
    [-1, 0],
    [3, 2],
    [99, 2],
    [1.7, 1],
    [Number.NaN, 0],
    [Number.POSITIVE_INFINITY, 0]
  ])("brings the page %s back into the document", (asked, shown) => {
    store.loadProject(project, { pageIndex: asked });
    expect(store.currentPageIndex).toBe(shown);
  });

  it("shows the only page of a project without pages, whatever is asked", () => {
    store.loadProject({ version: 1, pages: [] }, { pageIndex: 4 });
    expect(store.currentPageIndex).toBe(0);
    expect(store.pages).toHaveLength(1);
  });
});

describe("revision", () => {
  it("is bumped by a step, undo, redo and a load", () => {
    const start = store.revision;
    const id = store.addText("Hello");
    expect(store.revision).toBe(start + 1);
    store.undo();
    expect(store.revision).toBe(start + 2);
    store.redo();
    expect(store.revision).toBe(start + 3);
    store.loadProject(store.toProject());
    expect(store.revision).toBe(start + 4);
    expect(id).not.toBe("");
  });

  it("is left alone by what is not a change of the user's to the pages", () => {
    const id = store.addText("Hello");
    store.addPage();
    store.goToPage(0);
    const before = store.revision;

    store.updateItem(id, { x: 10 }, { transient: true });
    store.discardTransient();
    store.updateItem(id, { height: 30 }, { derived: true });
    store.select(id);
    store.select(null);
    store.goToPage(1);
    store.goToPage(0);
    // Nothing to record, nothing to undo twice.
    store.commit();
    store.updateItem(id, { x: store.currentPage.items[0]?.x ?? 0 });
    store.redo();
    store.markSaved();

    expect(store.revision).toBe(before);
  });

  it("is bumped once when a gesture is committed", () => {
    const id = store.addText("Hello");
    const before = store.revision;
    store.updateItem(id, { x: 10 }, { transient: true });
    store.updateItem(id, { x: 20 }, { transient: true });
    expect(store.revision).toBe(before);
    store.commit();
    expect(store.revision).toBe(before + 1);
  });
});

describe("the limits of a file", () => {
  it("adds no page to a document that has as many as a file may hold", () => {
    for (let count = 1; count < PROJECT_LIMITS.pages; count++) store.addPage();
    expect(store.pageCount).toBe(PROJECT_LIMITS.pages);
    expect(store.canAddPage).toBe(false);
    const revision = store.revision;
    const shown = store.currentPageIndex;

    store.addPage("landscape", 0);

    expect(store.pageCount).toBe(PROJECT_LIMITS.pages);
    expect(store.currentPageIndex).toBe(shown);
    expect(store.revision).toBe(revision);

    store.removePage(0);
    expect(store.canAddPage).toBe(true);
  });

  it("tells when the page shown is full, and refuses an item then", () => {
    for (let count = 0; count < PROJECT_LIMITS.itemsPerPage; count++) {
      store.addText("x");
    }
    expect(store.canAddItem).toBe(false);
    expect(() => store.addText("one too many")).toThrow();
    expect(() => store.addPhoto("asset-1", 100, 100)).toThrow();
    expect(store.currentPage.items).toHaveLength(PROJECT_LIMITS.itemsPerPage);

    // The limit is the one of a page.
    store.addPage();
    expect(store.canAddItem).toBe(true);
  });

  it("cuts a text longer than a file may hold", () => {
    const id = store.addText("Hello");
    store.updateItem(id, { text: "x".repeat(PROJECT_LIMITS.textLength + 5) });
    const text = item(id);
    expect(text.type === "text" && text.text.length).toBe(
      PROJECT_LIMITS.textLength
    );
  });
});

describe("modified", () => {
  it("is true after markUnsaved, whatever the pages, until the next save", () => {
    store.addText("Hello");
    store.markSaved();
    expect(store.modified).toBe(false);

    store.markUnsaved();
    expect(store.modified).toBe(true);
    // No page is the saved one any more: undo does not make it clean.
    store.undo();
    expect(store.modified).toBe(true);

    store.markSaved();
    expect(store.modified).toBe(false);
  });

  it("is false for a new document and for a loaded one", () => {
    expect(store.modified).toBe(false);
    store.addText("Hello");
    expect(store.modified).toBe(true);
    store.loadProject(store.toProject());
    expect(store.modified).toBe(false);
  });

  it("follows undo and redo back to the saved pages and away from them", () => {
    const id = store.addText("Hello");
    store.markSaved();
    expect(store.modified).toBe(false);

    store.updateItem(id, { bold: true });
    expect(store.modified).toBe(true);
    store.undo();
    expect(store.modified).toBe(false);
    store.undo();
    expect(store.modified).toBe(true);
    store.redo();
    expect(store.modified).toBe(false);
    store.redo();
    expect(store.modified).toBe(true);
  });

  it("is not set by a change that is made and unmade by hand", () => {
    const id = store.addText("Hello");
    store.markSaved();
    store.updateItem(id, { bold: true });
    store.updateItem(id, { bold: false });
    expect(store.modified).toBe(false);
  });

  it("ignores the selection, the page shown and a gesture until it is committed", () => {
    const id = store.addText("Hello");
    store.addPage();
    store.markSaved();

    store.goToPage(0);
    store.select(id);
    store.updateItem(id, { x: 10 }, { transient: true });
    expect(store.modified).toBe(false);
    store.commit();
    expect(store.modified).toBe(true);
  });

  it("is not set by a derived value written into a saved document", () => {
    const id = store.addText("Hello");
    store.loadProject(store.toProject());
    // The canvas measures the text it has just been given.
    store.updateItem(id, { height: 30 }, { derived: true });

    expect(item(id).height).toBe(30);
    expect(store.modified).toBe(false);
    // The measured height is part of the saved state from then on.
    store.updateItem(id, { bold: true });
    store.undo();
    expect(item(id).height).toBe(30);
    expect(store.modified).toBe(false);
  });

  it("stays set when a derived value is written into a modified document", () => {
    const id = store.addText("Hello");
    store.markSaved();
    store.updateItem(id, { bold: true });
    store.updateItem(id, { height: 30 }, { derived: true });
    expect(store.modified).toBe(true);

    // The saved pages are still those of before the change.
    store.undo();
    expect(store.modified).toBe(false);
  });

  it("is set by a derived value that comes during a gesture, once committed", () => {
    const id = store.addText("Hello");
    store.markSaved();
    store.updateItem(id, { width: 40 }, { transient: true });
    store.updateItem(id, { height: 30 }, { derived: true });
    expect(store.modified).toBe(false);
    store.commit();
    expect(store.modified).toBe(true);
  });

  it("stays set for a document loaded as modified, until it is saved", () => {
    const id = store.addText("Hello");
    store.loadProject(store.toProject(), { modified: true });
    expect(store.modified).toBe(true);
    expect(store.canUndo).toBe(false);

    // No state is known to be the saved one.
    store.updateItem(id, { height: 30 }, { derived: true });
    store.updateItem(id, { bold: true });
    store.undo();
    expect(store.modified).toBe(true);

    store.markSaved();
    expect(store.modified).toBe(false);
    store.redo();
    expect(store.modified).toBe(true);
  });

  it("takes the pages that were written as the saved ones", () => {
    const id = store.addText("Hello");
    const written = store.toProject().pages;
    // The save took a while, and the document went on changing.
    store.updateItem(id, { bold: true });
    store.markSaved(written);

    expect(store.modified).toBe(true);
    store.undo();
    expect(store.modified).toBe(false);
  });

  it("is reactive", () => {
    const seen: boolean[] = [];
    const stop = watch(
      () => store.modified,
      value => seen.push(value),
      { flush: "sync" }
    );
    store.addText("Hello");
    store.markSaved();
    store.undo();
    stop();
    expect(seen).toEqual([true, false, true]);
  });
});
