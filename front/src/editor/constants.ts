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

/**
 * Tray thumbnail: its short side covers a square tile of about 100 CSS pixels
 * on a screen of density 3; the long side is capped for panoramas.
 */
export const THUMBNAIL_SHORT_SIDE_PX = 320;
export const THUMBNAIL_MAX_LONG_SIDE_PX = 960;
export const THUMBNAIL_JPEG_QUALITY = 0.8;

/**
 * Long side of the bitmap a photo is drawn from on the screen. A decoded
 * 12 megapixel original takes 48 MB, this about 13 MB.
 */
export const DISPLAY_MAX_LONG_SIDE_PX = 2048;
/**
 * Decoded bitmaps kept although the page shown does not use them, so that
 * undoing a deletion or coming back to a page shows its photos at once.
 */
export const DISPLAY_SPARE_BYTES = 64 * 2 ** 20;
/**
 * How long after each failure in a row the bitmap of a photo on the page
 * shown is asked for again. A decode mostly fails for want of memory, which
 * passes; past the last delay it waits for the page to change.
 */
export const DISPLAY_RETRY_DELAYS_MS: readonly number[] = [1000, 3000, 10000];

export const MAX_TRAY_PHOTOS = 100;

/**
 * Long side of an A4 page at 300 dpi, the most a page can show of a photo.
 * A Google Photos download is capped to it, and so is a device photo that
 * has to be reduced (IMPORT_REDUCE_ABOVE_PIXELS); a format converted for
 * the web view is halved only while its long side stays at or above it.
 */
export const IMPORT_LONG_SIDE_PX = 3508;
/**
 * A device photo with more pixels than this is reduced at import: decoded
 * in full, a 50 megapixel photo takes 200 MB, more than a web view on a
 * phone can be counted on to give.
 */
export const IMPORT_REDUCE_ABOVE_PIXELS = 20_000_000;

/**
 * How far a pointer moves from where it pressed a tray photo before that is
 * a drag and no longer a tap, by kind of pointer (a pen counts as a mouse).
 */
export const PHOTO_DRAG_THRESHOLD_PX = { mouse: 6, touch: 12 };
/** Whether a finger can drag a photo out of the tray; a tap always places it. */
export const TRAY_TOUCH_DRAG = true;

/** Resolution a page is rendered at for the PDF and for printing. */
export const EXPORT_DPI = 300;
/** An A4 page comes out at 2480 x 3508 pixels. */
export const EXPORT_PIXELS_PER_MM = EXPORT_DPI / 25.4;
export const EXPORT_JPEG_QUALITY = 0.92;
