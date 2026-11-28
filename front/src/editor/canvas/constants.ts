/** Free space kept around the page at fit zoom, in screen pixels. */
export const FIT_PADDING_PX = 16;

/** Smallest side an item can be resized to. */
export const MIN_ITEM_SIDE_MM = 5;

export const MIN_FONT_SIZE_PT = 6;
export const MAX_FONT_SIZE_PT = 200;

export const ROTATION_SNAPS = [0, 90, 180, 270];
export const ROTATION_SNAP_TOLERANCE_DEG = 5;

export const NUDGE_MM = 1;
export const NUDGE_LARGE_MM = 10;

/** Konva node names used to tell what a pointer event landed on. */
export const ITEM_NODE_NAME = "item";
export const BACKDROP_NODE_NAME = "backdrop";
export const CROP_NODE_NAME = "crop";

/**
 * Attribute of the element that holds the format controls of a text. The
 * field a text is typed in tells by it that the focus only went to a control
 * that formats the same text, not away from the text.
 */
export const TEXT_FORMAT_CONTROLS_ATTRIBUTE = "data-text-format-controls";

export const WORK_AREA_COLOR = "#e9ecef";
export const PAGE_COLOR = "#ffffff";
export const PAGE_BORDER_COLOR = "#d0d4d9";
export const GRID_DOT_COLOR = "#aab1ba";
export const MARGIN_GUIDE_COLOR = "#c3c8cf";
/** Shown in place of a photo whose image is not decoded (yet). */
export const PHOTO_PLACEHOLDER_COLOR = "#dde1e6";
export const CROP_DIM_COLOR = "rgba(0, 0, 0, 0.55)";
/** Used when the Quasar brand colour cannot be read from the page. */
export const FALLBACK_ACCENT_COLOR = "#1976d2";

/** Screen sizes of the handles, for a mouse and for a finger. */
export const HANDLE_SIZE_PX = { fine: 12, coarse: 16 };
/** Margin around a handle that still grabs it. */
export const HANDLE_HIT_MARGIN_PX = { fine: 4, coarse: 14 };
export const ROTATE_HANDLE_OFFSET_PX = { fine: 28, coarse: 40 };
export const GRID_DOT_SIZE_PX = 1.5;
