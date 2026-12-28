import type { EditorLayout } from "./layout";
import type { Item } from "./types";

/**
 * Where each action of the editor goes at each width (bar, "more" menu or
 * page group) and when it can be used. Kept apart from the components so
 * that the four layouts can be checked without rendering anything.
 */

export type ToolbarActionKey =
  | "photos"
  | "new"
  | "open"
  | "save"
  | "exportPdf"
  | "print"
  | "undo"
  | "redo"
  | "addText"
  | "bringToFront"
  | "rotate"
  | "crop"
  | "delete"
  | "grid"
  | "orientation"
  | "deletePage"
  | "previousPage"
  | "nextPage"
  | "addPage"
  | "about";

const PHOTO_GROUP: readonly ToolbarActionKey[] = ["photos"];
const FILE_GROUP: readonly ToolbarActionKey[] = [
  "new",
  "open",
  "save",
  "exportPdf",
  "print"
];
const HISTORY_GROUP: readonly ToolbarActionKey[] = ["undo", "redo"];
const ITEM_GROUP: readonly ToolbarActionKey[] = [
  "addText",
  "bringToFront",
  "rotate",
  "crop",
  "delete"
];
const PAGE_SETTINGS_GROUP: readonly ToolbarActionKey[] = [
  "grid",
  "orientation"
];

/** The tools in the order of the bar; a separator is drawn between groups. */
export const TOOLBAR_GROUPS: readonly (readonly ToolbarActionKey[])[] = [
  PHOTO_GROUP,
  FILE_GROUP,
  HISTORY_GROUP,
  ITEM_GROUP,
  PAGE_SETTINGS_GROUP
];

/** The page group, in the order it is shown; its label goes in the middle. */
const PAGE_NAV_ACTIONS: readonly ToolbarActionKey[] = [
  "deletePage",
  "previousPage",
  "nextPage",
  "addPage"
];

/**
 * What is about the app, not the document: always the last entry of the
 * "more" menu, at every width. It is where Android apps have it, and it
 * takes no button of the bar.
 */
const APP_GROUP: readonly ToolbarActionKey[] = ["about"];

/** What stays in the bar of a phone; the other tools go to the "more" menu. */
export const COMPACT_BAR_ACTIONS: ReadonlySet<ToolbarActionKey> = new Set([
  "photos",
  "undo",
  "redo",
  "addText",
  "delete"
]);

export interface ToolbarPlan {
  /** Groups of buttons of the bar, in order; never an empty group. */
  bar: ToolbarActionKey[][];
  /** Groups of entries of the "more" menu; the last one is about the app. */
  menu: ToolbarActionKey[][];
  /** Buttons of the page group, around the "page n of total" label. */
  pageNav: ToolbarActionKey[];
  /** The page group ends the header bar, or is a bar under the page. */
  pageNavPlace: "header" | "bottom";
}

export function toolbarPlan(layout: EditorLayout): ToolbarPlan {
  // The docked panel is always shown: nothing is left to open.
  const shown = (key: ToolbarActionKey): boolean =>
    key !== "photos" || !layout.panelDocked;
  // The file actions are the first to leave the bar, being the least used
  // while composing a page: they only fit next to the docked panel.
  const inBar = (key: ToolbarActionKey): boolean =>
    FILE_GROUP.includes(key)
      ? layout.panelDocked
      : !layout.compactToolbar || COMPACT_BAR_ACTIONS.has(key);
  // With the page group in the header of a window too narrow for the docked
  // panel, "delete page" is the button the bar has no room for.
  const pageNavInMenu = (key: ToolbarActionKey): boolean =>
    key === "deletePage" && layout.pageNavInHeader && !layout.panelDocked;

  const pick = (
    groups: readonly (readonly ToolbarActionKey[])[],
    keep: (key: ToolbarActionKey) => boolean
  ): ToolbarActionKey[][] =>
    groups
      .map(group => group.filter(key => shown(key) && keep(key)))
      .filter(group => group.length > 0);

  return {
    bar: pick(TOOLBAR_GROUPS, inBar),
    // The file group comes last in the menu, after the tools of the page.
    menu: pick(
      [
        ...TOOLBAR_GROUPS.filter(group => group !== FILE_GROUP),
        FILE_GROUP,
        PAGE_NAV_ACTIONS,
        APP_GROUP
      ],
      key => {
        if (APP_GROUP.includes(key)) return true;
        return PAGE_NAV_ACTIONS.includes(key)
          ? pageNavInMenu(key)
          : !inBar(key);
      }
    ),
    pageNav: PAGE_NAV_ACTIONS.filter(key => !pageNavInMenu(key)),
    pageNavPlace: layout.pageNavInHeader ? "header" : "bottom"
  };
}

/** A round button of the bars: 3em at the 14 px font size of the app. */
const BUTTON_WIDTH_PX = 42;
/** The 1 px line between two groups and its margin on each side. */
const SEPARATOR_WIDTH_PX = 9;
/** The 12 px padding of a bar on each side. */
const BAR_PADDING_PX = 24;
/** Room kept for "n / total" in the page group, whatever the numbers. */
export const PAGE_STATUS_WIDTH_PX = 56;

/**
 * Width the header bar needs for a plan, in CSS pixels. The widths are those
 * of the Quasar components, not measured: this guards the sums when a button
 * is added, the real pixels are checked in a browser.
 */
export function planWidth(plan: ToolbarPlan): number {
  const inHeader = plan.pageNavPlace === "header";
  const buttons =
    plan.bar.flat().length +
    (plan.menu.length > 0 ? 1 : 0) +
    (inHeader ? plan.pageNav.length : 0);
  const separators = Math.max(plan.bar.length - 1, 0);
  return (
    BAR_PADDING_PX +
    buttons * BUTTON_WIDTH_PX +
    separators * SEPARATOR_WIDTH_PX +
    (inHeader ? PAGE_STATUS_WIDTH_PX : 0)
  );
}

export interface ActionState {
  disable: boolean;
  /** State of a toggle; null for a plain action. */
  pressed: boolean | null;
}

/** What the state of an action depends on. */
export interface ActionContext {
  selected: Item | null;
  cropItemId: string | null;
  gridEnabled: boolean;
  canUndo: boolean;
  canRedo: boolean;
  /** Index of the page shown. */
  pageIndex: number;
  pageCount: number;
  /**
   * A document is being restored, opened, saved, exported or printed, or a
   * new one made.
   */
  projectBusy: boolean;
  /** The document can be replaced: nothing runs that it would cut short. */
  canReplaceDocument: boolean;
  /** The document has fewer pages than a file may hold. */
  canAddPage: boolean;
  /** The page shown has fewer items than a file may hold. */
  canAddItem: boolean;
}

/** Whether the state of the document leaves the action nothing to do. */
function hasNoEffect(key: ToolbarActionKey, context: ActionContext): boolean {
  switch (key) {
    case "undo":
      return !context.canUndo;
    case "redo":
      return !context.canRedo;
    case "bringToFront":
    case "rotate":
    case "delete":
      return context.selected === null;
    case "crop":
      return context.selected?.type !== "photo";
    case "deletePage":
      // A document always has a page.
      return context.pageCount <= 1;
    case "previousPage":
      return context.pageIndex <= 0;
    case "nextPage":
      return context.pageIndex >= context.pageCount - 1;
    // Not "addPage" nor "addText" at their limit: a button that is disabled
    // cannot say why, the action does when it is pressed.
    default:
      return false;
  }
}

/**
 * Whether what the project is doing leaves no room for the action. Save is
 * never refused for a document without changes: writing it again is
 * harmless, and it is how an empty document gets a file.
 */
function isBlocked(key: ToolbarActionKey, context: ActionContext): boolean {
  switch (key) {
    case "new":
    case "open":
    // Neither beside an import nor beside a save: a page at print size and
    // the original of a photo take the memory the others need.
    case "exportPdf":
    case "print":
      return !context.canReplaceDocument;
    case "save":
      return context.projectBusy;
    default:
      return false;
  }
}

function pressedState(
  key: ToolbarActionKey,
  context: ActionContext
): boolean | null {
  switch (key) {
    case "crop":
      return (
        context.selected !== null && context.cropItemId === context.selected.id
      );
    case "grid":
      return context.gridEnabled;
    default:
      return null;
  }
}

export function actionState(
  key: ToolbarActionKey,
  context: ActionContext
): ActionState {
  return {
    disable: hasNoEffect(key, context) || isBlocked(key, context),
    pressed: pressedState(key, context)
  };
}
