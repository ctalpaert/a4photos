import { describe, expect, it } from "vitest";

import { editorLayout } from "./layout";
import {
  actionState,
  COMPACT_BAR_ACTIONS,
  PAGE_STATUS_WIDTH_PX,
  planWidth,
  TOOLBAR_GROUPS,
  toolbarPlan,
  UNAVAILABLE_ACTIONS
} from "./toolbar";
import type { ActionContext, ToolbarActionKey, ToolbarPlan } from "./toolbar";
import type { PhotoItem, TextItem } from "./types";

/** The narrowest window of each of the four layouts. */
const PHONE = 320;
const SMALL_TABLET = 600;
const TABLET_PORTRAIT = 760;
const WIDE = 1024;
const TIERS = [PHONE, SMALL_TABLET, TABLET_PORTRAIT, WIDE];

const FILE_ACTIONS: ToolbarActionKey[] = ["open", "save", "exportPdf", "print"];
const PAGE_ACTIONS: ToolbarActionKey[] = [
  "deletePage",
  "previousPage",
  "nextPage",
  "addPage"
];
const ALL_ACTIONS: ToolbarActionKey[] = [
  ...TOOLBAR_GROUPS.flat(),
  ...PAGE_ACTIONS
];

function planAt(width: number): ToolbarPlan {
  return toolbarPlan(editorLayout(width));
}

function placed(plan: ToolbarPlan): ToolbarActionKey[] {
  return [...plan.bar.flat(), ...plan.menu.flat(), ...plan.pageNav];
}

const photo: PhotoItem = {
  id: "photo-1",
  type: "photo",
  x: 50,
  y: 50,
  width: 40,
  height: 30,
  rotation: 0,
  assetId: "asset-1",
  crop: { x: 0, y: 0, width: 400, height: 300 }
};

const text: TextItem = {
  id: "text-1",
  type: "text",
  x: 50,
  y: 50,
  width: 40,
  height: 10,
  rotation: 0,
  text: "Text",
  fontFamily: "Roboto",
  fontSize: 12,
  color: "#000000",
  align: "left",
  bold: false,
  italic: false
};

function context(overrides: Partial<ActionContext> = {}): ActionContext {
  return {
    selected: null,
    cropItemId: null,
    gridEnabled: false,
    canUndo: false,
    canRedo: false,
    pageIndex: 0,
    pageCount: 1,
    ...overrides
  };
}

describe("toolbar groups", () => {
  it("lists every tool once, in the order of the bar", () => {
    expect(TOOLBAR_GROUPS).toEqual([
      ["photos"],
      ["open", "save", "exportPdf", "print"],
      ["undo", "redo"],
      ["addText", "bringToFront", "rotate", "crop", "delete"],
      ["grid", "orientation"]
    ]);
    expect(new Set(ALL_ACTIONS).size).toBe(ALL_ACTIONS.length);
  });

  it("marks the four file actions as not available yet", () => {
    expect([...UNAVAILABLE_ACTIONS].toSorted()).toEqual(
      FILE_ACTIONS.toSorted()
    );
  });
});

describe("toolbarPlan", () => {
  it.each(TIERS)(
    "places every action exactly once at %i px, Photos only without the docked panel",
    width => {
      const plan = planAt(width);
      const expected = editorLayout(width).panelDocked
        ? ALL_ACTIONS.filter(key => key !== "photos")
        : ALL_ACTIONS;

      expect(placed(plan).toSorted()).toEqual(expected.toSorted());
    }
  );

  it("keeps the main buttons in the bar of a phone and moves the rest to the menu", () => {
    const plan = planAt(PHONE);

    expect(plan.bar).toEqual([
      ["photos"],
      ["undo", "redo"],
      ["addText", "delete"]
    ]);
    expect(plan.bar.flat().toSorted()).toEqual(
      [...COMPACT_BAR_ACTIONS].toSorted()
    );
    expect(plan.menu).toEqual([
      ["bringToFront", "rotate", "crop"],
      ["grid", "orientation"],
      ["open", "save", "exportPdf", "print"]
    ]);
    expect(plan.pageNav).toEqual(PAGE_ACTIONS);
    expect(plan.pageNavPlace).toBe("bottom");
  });

  it("shows every tool but the file group between 600 and 759 px, with the page group at the bottom", () => {
    for (const width of [SMALL_TABLET, 759]) {
      expect(planAt(width)).toEqual({
        bar: [
          ["photos"],
          ["undo", "redo"],
          ["addText", "bringToFront", "rotate", "crop", "delete"],
          ["grid", "orientation"]
        ],
        menu: [["open", "save", "exportPdf", "print"]],
        pageNav: PAGE_ACTIONS,
        pageNavPlace: "bottom"
      });
    }
  });

  it("moves the page group to the header from 760 px, without its delete button", () => {
    for (const width of [TABLET_PORTRAIT, 1023]) {
      expect(planAt(width)).toEqual({
        bar: [
          ["photos"],
          ["undo", "redo"],
          ["addText", "bringToFront", "rotate", "crop", "delete"],
          ["grid", "orientation"]
        ],
        menu: [["open", "save", "exportPdf", "print"], ["deletePage"]],
        pageNav: ["previousPage", "nextPage", "addPage"],
        pageNavPlace: "header"
      });
    }
  });

  it("puts everything in the bar beside the docked panel, in the order of the mockup", () => {
    for (const width of [WIDE, 1536]) {
      expect(planAt(width)).toEqual({
        bar: [
          ["open", "save", "exportPdf", "print"],
          ["undo", "redo"],
          ["addText", "bringToFront", "rotate", "crop", "delete"],
          ["grid", "orientation"]
        ],
        menu: [],
        pageNav: PAGE_ACTIONS,
        pageNavPlace: "header"
      });
    }
  });

  it("has the file group in the bar only beside the docked panel", () => {
    for (let width = 280; width <= 2000; width++) {
      const plan = planAt(width);
      const inBar = FILE_ACTIONS.every(key => plan.bar.flat().includes(key));
      const inMenu = FILE_ACTIONS.every(key => plan.menu.flat().includes(key));

      expect(inBar).toBe(editorLayout(width).panelDocked);
      expect(inMenu).toBe(!editorLayout(width).panelDocked);
    }
  });

  it("has delete page in the menu only between 760 and 1023 px", () => {
    for (let width = 280; width <= 2000; width++) {
      const plan = planAt(width);
      const inMenu = plan.menu.flat().includes("deletePage");

      expect(inMenu).toBe(width >= TABLET_PORTRAIT && width < WIDE);
      expect(plan.pageNav.includes("deletePage")).toBe(!inMenu);
    }
  });

  it("never leaves an empty group, which would draw a separator for nothing", () => {
    for (let width = 280; width <= 2000; width++) {
      const plan = planAt(width);

      expect(plan.bar.every(group => group.length > 0)).toBe(true);
      expect(plan.menu.every(group => group.length > 0)).toBe(true);
    }
  });

  it("returns arrays of its own, which a caller may change", () => {
    const plan = planAt(WIDE);
    plan.bar[0]?.push("photos");
    plan.pageNav.pop();

    expect(planAt(WIDE).bar[0]).toEqual(["open", "save", "exportPdf", "print"]);
    expect(planAt(WIDE).pageNav).toEqual(PAGE_ACTIONS);
    expect(TOOLBAR_GROUPS[1]).toEqual(["open", "save", "exportPdf", "print"]);
  });
});

describe("planWidth", () => {
  it("adds buttons, separators, padding, the menu button and the page group of the header", () => {
    const bar: ToolbarActionKey[][] = [["undo", "redo"], ["addText"]];
    const base = 24 + 3 * 42 + 9;

    expect(
      planWidth({
        bar,
        menu: [],
        pageNav: PAGE_ACTIONS,
        pageNavPlace: "bottom"
      })
    ).toBe(base);
    expect(
      planWidth({
        bar,
        menu: [["grid"]],
        pageNav: PAGE_ACTIONS,
        pageNavPlace: "bottom"
      })
    ).toBe(base + 42);
    expect(
      planWidth({
        bar,
        menu: [["grid"]],
        pageNav: ["previousPage", "nextPage"],
        pageNavPlace: "header"
      })
    ).toBe(base + 42 + 2 * 42 + PAGE_STATUS_WIDTH_PX);
  });

  it("counts no separator for an empty bar", () => {
    expect(
      planWidth({ bar: [], menu: [], pageNav: [], pageNavPlace: "bottom" })
    ).toBe(24);
  });

  // Fails when a later phase adds a button that no longer fits a layout.
  it.each(TIERS)("fits the narrowest window of the %i px layout", width => {
    expect(planWidth(planAt(width))).toBeLessThanOrEqual(width);
  });
});

describe("actionState", () => {
  it("disables the file actions while they are not available", () => {
    const state = context({ selected: photo, canUndo: true, canRedo: true });

    for (const key of UNAVAILABLE_ACTIONS) {
      expect(actionState(key, state)).toEqual({ disable: true, pressed: null });
    }
  });

  it("always allows Photos, add text, grid, orientation and add page", () => {
    const keys: ToolbarActionKey[] = [
      "photos",
      "addText",
      "grid",
      "orientation",
      "addPage"
    ];

    for (const key of keys) {
      expect(actionState(key, context()).disable).toBe(false);
    }
  });

  it("follows the history for undo and redo", () => {
    expect(actionState("undo", context()).disable).toBe(true);
    expect(actionState("redo", context()).disable).toBe(true);
    expect(actionState("undo", context({ canUndo: true })).disable).toBe(false);
    expect(actionState("redo", context({ canUndo: true })).disable).toBe(true);
    expect(actionState("redo", context({ canRedo: true })).disable).toBe(false);
  });

  it("disables the item actions without a selection", () => {
    const keys: ToolbarActionKey[] = [
      "bringToFront",
      "rotate",
      "crop",
      "delete"
    ];

    for (const key of keys) {
      expect(actionState(key, context()).disable).toBe(true);
    }
    for (const key of keys) {
      expect(actionState(key, context({ selected: photo })).disable).toBe(
        false
      );
    }
  });

  it("allows a text everything but the crop", () => {
    const state = context({ selected: text });

    expect(actionState("bringToFront", state).disable).toBe(false);
    expect(actionState("rotate", state).disable).toBe(false);
    expect(actionState("delete", state).disable).toBe(false);
    expect(actionState("crop", state)).toEqual({
      disable: true,
      pressed: false
    });
  });

  it("shows the crop as pressed while the selected photo is being cropped", () => {
    expect(actionState("crop", context()).pressed).toBe(false);
    expect(actionState("crop", context({ selected: photo })).pressed).toBe(
      false
    );
    expect(
      actionState("crop", context({ selected: photo, cropItemId: photo.id }))
    ).toEqual({ disable: false, pressed: true });
    expect(
      actionState("crop", context({ selected: photo, cropItemId: "other" }))
        .pressed
    ).toBe(false);
  });

  it("shows the grid as pressed when it is on", () => {
    expect(actionState("grid", context()).pressed).toBe(false);
    expect(actionState("grid", context({ gridEnabled: true }))).toEqual({
      disable: false,
      pressed: true
    });
  });

  it("gives a toggle state to the crop and the grid only", () => {
    const state = context({
      selected: photo,
      cropItemId: photo.id,
      gridEnabled: true
    });

    for (const key of ALL_ACTIONS) {
      const toggle = key === "crop" || key === "grid";
      expect(actionState(key, state).pressed === null).toBe(!toggle);
    }
  });

  it("disables previous on the first page and next on the last", () => {
    const first = context({ pageIndex: 0, pageCount: 3 });
    const middle = context({ pageIndex: 1, pageCount: 3 });
    const last = context({ pageIndex: 2, pageCount: 3 });

    expect(actionState("previousPage", first).disable).toBe(true);
    expect(actionState("nextPage", first).disable).toBe(false);
    expect(actionState("previousPage", middle).disable).toBe(false);
    expect(actionState("nextPage", middle).disable).toBe(false);
    expect(actionState("previousPage", last).disable).toBe(false);
    expect(actionState("nextPage", last).disable).toBe(true);
  });

  it("disables delete page for the only page of a document", () => {
    expect(actionState("deletePage", context()).disable).toBe(true);
    expect(actionState("previousPage", context()).disable).toBe(true);
    expect(actionState("nextPage", context()).disable).toBe(true);
    expect(
      actionState("deletePage", context({ pageIndex: 1, pageCount: 2 })).disable
    ).toBe(false);
  });
});
