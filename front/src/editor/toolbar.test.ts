import { describe, expect, it } from "vitest";

import { editorLayout } from "./layout";
import {
  actionState,
  COMPACT_BAR_ACTIONS,
  PAGE_STATUS_WIDTH_PX,
  planWidth,
  TOOLBAR_GROUPS,
  toolbarPlan
} from "./toolbar";
import type { ActionContext, ToolbarActionKey, ToolbarPlan } from "./toolbar";
import type { PhotoItem, TextItem } from "./types";

/** The narrowest window of each of the four layouts. */
const PHONE = 320;
const SMALL_TABLET = 600;
const TABLET_PORTRAIT = 760;
const WIDE = 1024;
const TIERS = [PHONE, SMALL_TABLET, TABLET_PORTRAIT, WIDE];

const FILE_ACTIONS: ToolbarActionKey[] = [
  "new",
  "open",
  "save",
  "exportPdf",
  "print"
];
const PAGE_ACTIONS: ToolbarActionKey[] = [
  "deletePage",
  "previousPage",
  "nextPage",
  "addPage"
];
/** The last group of the "more" menu, at every width. */
const APP_ACTIONS: ToolbarActionKey[] = ["about"];
const ALL_ACTIONS: ToolbarActionKey[] = [
  ...TOOLBAR_GROUPS.flat(),
  ...PAGE_ACTIONS,
  ...APP_ACTIONS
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
    projectBusy: false,
    canReplaceDocument: true,
    canAddPage: true,
    canAddItem: true,
    ...overrides
  };
}

describe("toolbar groups", () => {
  it("lists every tool once, in the order of the bar", () => {
    expect(TOOLBAR_GROUPS).toEqual([
      ["photos"],
      FILE_ACTIONS,
      ["undo", "redo"],
      ["addText", "bringToFront", "rotate", "crop", "delete"],
      ["grid", "orientation"]
    ]);
    expect(new Set(ALL_ACTIONS).size).toBe(ALL_ACTIONS.length);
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
      FILE_ACTIONS,
      APP_ACTIONS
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
        menu: [FILE_ACTIONS, APP_ACTIONS],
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
        menu: [FILE_ACTIONS, ["deletePage"], APP_ACTIONS],
        pageNav: ["previousPage", "nextPage", "addPage"],
        pageNavPlace: "header"
      });
    }
  });

  it("puts everything in the bar beside the docked panel, in the order of the mockup", () => {
    for (const width of [WIDE, 1536]) {
      expect(planAt(width)).toEqual({
        bar: [
          FILE_ACTIONS,
          ["undo", "redo"],
          ["addText", "bringToFront", "rotate", "crop", "delete"],
          ["grid", "orientation"]
        ],
        // Nothing of the document is left for the menu: it is still there,
        // for what is about the app.
        menu: [APP_ACTIONS],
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

  it("ends the menu with About at every width, and never has it in the bar", () => {
    for (let width = 280; width <= 2000; width++) {
      const plan = planAt(width);

      expect(plan.menu.at(-1)).toEqual(APP_ACTIONS);
      expect(plan.bar.flat()).not.toContain("about");
      expect(plan.pageNav).not.toContain("about");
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

    expect(planAt(WIDE).bar[0]).toEqual(FILE_ACTIONS);
    expect(planAt(WIDE).pageNav).toEqual(PAGE_ACTIONS);
    expect(TOOLBAR_GROUPS[1]).toEqual(FILE_ACTIONS);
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

  it("needs 905 px beside the docked panel, with the five file actions and the menu button", () => {
    expect(planWidth(planAt(WIDE))).toBe(24 + 19 * 42 + 3 * 9 + 56);
  });

  // Fails when a later phase adds a button that no longer fits a layout.
  it.each(TIERS)("fits the narrowest window of the %i px layout", width => {
    expect(planWidth(planAt(width))).toBeLessThanOrEqual(width);
  });
});

describe("actionState", () => {
  it("allows PDF export and print on any document, an empty one included", () => {
    for (const key of ["exportPdf", "print"] as const) {
      expect(actionState(key, context())).toEqual({
        disable: false,
        pressed: null
      });
    }
  });

  it("refuses PDF export and print beside an import, a save or anything else that runs", () => {
    // An import: the project itself is not busy.
    const importing = context({ canReplaceDocument: false });
    const busy = context({ projectBusy: true, canReplaceDocument: false });

    for (const key of ["exportPdf", "print"] as const) {
      expect(actionState(key, importing).disable).toBe(true);
      expect(actionState(key, busy).disable).toBe(true);
    }
  });

  it("allows new, open and save on a document without changes or file", () => {
    for (const key of ["new", "open", "save"] as const) {
      expect(actionState(key, context())).toEqual({
        disable: false,
        pressed: null
      });
    }
  });

  it("refuses new and open while the document cannot be replaced", () => {
    const state = context({ canReplaceDocument: false });

    expect(actionState("new", state).disable).toBe(true);
    expect(actionState("open", state).disable).toBe(true);
    // An import is running: what it brought in so far can be saved.
    expect(actionState("save", state).disable).toBe(false);
  });

  it("refuses save while the project is busy", () => {
    const state = context({ projectBusy: true, canReplaceDocument: false });

    expect(actionState("save", state).disable).toBe(true);
  });

  it("leaves the tools of the page alone whatever the project does", () => {
    const state = context({ projectBusy: true, canReplaceDocument: false });

    for (const key of ["photos", "addText", "grid", "addPage"] as const) {
      expect(actionState(key, state).disable).toBe(false);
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

  it("allows About whatever the document is doing", () => {
    const busy = context({ projectBusy: true, canReplaceDocument: false });

    for (const state of [context(), busy]) {
      expect(actionState("about", state)).toEqual({
        disable: false,
        pressed: null
      });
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

  it("keeps what adds to a document, or to a page, enabled when it is full: the action says why", () => {
    expect(actionState("addPage", context()).disable).toBe(false);
    expect(actionState("addText", context()).disable).toBe(false);
    expect(actionState("addPage", context({ canAddPage: false })).disable).toBe(
      false
    );
    expect(actionState("addText", context({ canAddItem: false })).disable).toBe(
      false
    );
    // The tray stays reachable: its photos go to other pages.
    expect(actionState("photos", context({ canAddItem: false })).disable).toBe(
      false
    );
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
