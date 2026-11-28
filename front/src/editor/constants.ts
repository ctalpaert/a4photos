import type { FontFamily, Orientation, TextAlign } from "./types";

export const A4_SHORT_SIDE_MM = 210;
export const A4_LONG_SIDE_MM = 297;

/** Inset of the printable-margin guide from the page edge. */
export const MARGIN_MM = 5;

export const GRID_STEP_MM = 5;

/**
 * How close an edge must be to a grid line before it snaps to it.
 * Half a step: with the grid on, an item always lands on a grid line;
 * free placement is what turning the grid off is for.
 */
export const SNAP_TOLERANCE_MM = GRID_STEP_MM / 2;

export const MM_PER_PT = 25.4 / 72;

export const DEFAULT_ORIENTATION: Orientation = "portrait";

/** A new photo fills at most this share of the page width and height. */
export const NEW_PHOTO_PAGE_FRACTION = 0.6;

/** Shift applied to a new item that would exactly cover an existing one. */
export const STACK_OFFSET_MM = 5;

/** Smallest side a crop rectangle can be reduced to. */
export const MIN_CROP_SIDE_MM = 5;

export const HISTORY_LIMIT = 100;

/** Line height of text blocks, as a multiple of the font size. */
export const TEXT_LINE_HEIGHT = 1.2;

export const DEFAULT_TEXT_WIDTH_MM = 100;
export const DEFAULT_FONT_FAMILY: FontFamily = "Roboto";
export const DEFAULT_FONT_SIZE_PT = 24;
export const DEFAULT_TEXT_COLOR = "#222222";
export const DEFAULT_TEXT_ALIGN: TextAlign = "left";
