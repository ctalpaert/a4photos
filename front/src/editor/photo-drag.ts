import { PHOTO_DRAG_THRESHOLD_PX } from "./constants";

/**
 * Whether a pointer that moved by (dx, dy) since it pressed a photo of the
 * tray is dragging it out, and no longer tapping it.
 *
 * A finger also scrolls the tray, up and down: only a move that goes mostly
 * sideways, towards the page, takes the photo with it.
 *
 * @param pointerType `PointerEvent.pointerType`; a pen drags like a mouse
 */
export function shouldStartDrag(
  pointerType: string,
  dx: number,
  dy: number
): boolean {
  const distance = Math.hypot(dx, dy);
  if (pointerType === "touch") {
    return (
      distance > PHOTO_DRAG_THRESHOLD_PX.touch && Math.abs(dx) >= Math.abs(dy)
    );
  }
  return distance > PHOTO_DRAG_THRESHOLD_PX.mouse;
}
