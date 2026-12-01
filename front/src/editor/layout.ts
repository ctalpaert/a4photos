/**
 * The three decisions the editor takes from the width of its window. Every
 * component reads them from here, so that they change together when a tablet
 * is turned or a Chromebook window is resized.
 */

/** Narrower, the toolbar keeps its main buttons and moves the rest to a menu. */
export const COMPACT_TOOLBAR_BELOW_PX = 600;

/** From this width the page navigation fits in the header, after the tools. */
export const PAGE_NAV_IN_HEADER_MIN_PX = 760;

/**
 * From this width the photo panel is docked beside the page. An A4 portrait
 * page is limited by the height of such a window, so the panel takes nothing
 * from it; narrower, the panel is a full-screen dialog.
 */
export const PANEL_DOCK_MIN_PX = 1024;

export const PHOTO_PANEL_WIDTH_PX = 280;

/**
 * Gap between the controls that float over the canvas (the format bar of a
 * text, the zoom buttons) and the edges of the work area.
 */
export const FLOATING_INSET_PX = 8;

/**
 * Height the zoom buttons take of the bottom of the canvas: the buttons
 * (42 px, and 2 px of padding above and under them), their gap to the edge
 * and a little air above, so that what is next to them can be pressed.
 */
export const ZOOM_CONTROL_RESERVE_PX = 46 + FLOATING_INSET_PX + 6;

export interface EditorLayout {
  /** The photo panel is docked on the left instead of opening as a dialog. */
  panelDocked: boolean;
  /** The page navigation is in the header instead of a bar at the bottom. */
  pageNavInHeader: boolean;
  /** The toolbar shows its main buttons only. */
  compactToolbar: boolean;
}

/** @param width width of the window, in CSS pixels */
export function editorLayout(width: number): EditorLayout {
  return {
    panelDocked: width >= PANEL_DOCK_MIN_PX,
    pageNavInHeader: width >= PAGE_NAV_IN_HEADER_MIN_PX,
    compactToolbar: width < COMPACT_TOOLBAR_BELOW_PX
  };
}
