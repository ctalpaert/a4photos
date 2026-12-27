import { applyCropRect, clampCentreToPage } from "../geometry";
import type {
  ItemPatch,
  Orientation,
  PhotoItem,
  Point,
  Rect,
  Size
} from "../types";

/**
 * Crop rectangles here are expressed like geometry.fullImageFrame: in the
 * item's local unrotated frame, millimetres, relative to the item centre.
 */

export const CROP_HANDLES = [
  "top-left",
  "top",
  "top-right",
  "right",
  "bottom-right",
  "bottom",
  "bottom-left",
  "left"
] as const;

export type CropHandle = (typeof CROP_HANDLES)[number];

/** The crop rectangle that keeps the item as it is. */
export function itemCropRect(item: PhotoItem): Rect {
  return {
    x: -item.width / 2,
    y: -item.height / 2,
    width: item.width,
    height: item.height
  };
}

export function sameRect(a: Rect, b: Rect): boolean {
  return (
    a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
  );
}

/** Centre of a handle on the outline of the rectangle. */
export function cropHandlePoint(rect: Rect, handle: CropHandle): Point {
  const x = handle.includes("left")
    ? rect.x
    : handle.includes("right")
      ? rect.x + rect.width
      : rect.x + rect.width / 2;
  const y = handle.includes("top")
    ? rect.y
    : handle.includes("bottom")
      ? rect.y + rect.height
      : rect.y + rect.height / 2;
  return { x, y };
}

const HANDLE_ANGLES: Record<CropHandle, number> = {
  top: 0,
  "top-right": 45,
  right: 90,
  "bottom-right": 135,
  bottom: 180,
  "bottom-left": 225,
  left: 270,
  "top-left": 315
};

/** Two-headed arrows of CSS, by the angle of their axis from the vertical. */
const RESIZE_CURSORS = [
  "ns-resize",
  "nesw-resize",
  "ew-resize",
  "nwse-resize"
] as const;

/**
 * The mouse cursor over a handle: the arrow along which the handle moves on
 * the screen, which the rotation of the photo turns with it.
 */
export function cropHandleCursor(handle: CropHandle, rotation: number): string {
  const steps = Math.round((HANDLE_ANGLES[handle] + rotation) / 45);
  return RESIZE_CURSORS[((steps % 4) + 4) % 4] ?? "move";
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/**
 * Moves the edges controlled by a handle to the pointer. The edges stay
 * inside the image and never come closer than minSide to the opposite edge
 * (or than the image size, when the image itself is smaller).
 */
export function resizeCropRect(
  rect: Rect,
  handle: CropHandle,
  point: Point,
  image: Rect,
  minSide: number
): Rect {
  const minWidth = Math.min(minSide, image.width);
  const minHeight = Math.min(minSide, image.height);
  let left = rect.x;
  let right = rect.x + rect.width;
  let top = rect.y;
  let bottom = rect.y + rect.height;

  if (handle.includes("left")) {
    left = clamp(point.x, image.x, right - minWidth);
  } else if (handle.includes("right")) {
    right = clamp(point.x, left + minWidth, image.x + image.width);
  }
  if (handle.includes("top")) {
    top = clamp(point.y, image.y, bottom - minHeight);
  } else if (handle.includes("bottom")) {
    bottom = clamp(point.y, top + minHeight, image.y + image.height);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** Moves the rectangle to a new top-left corner, kept inside the image. */
export function moveCropRect(rect: Rect, topLeft: Point, image: Rect): Rect {
  return {
    ...rect,
    x: clamp(topLeft.x, image.x, image.x + image.width - rect.width),
    y: clamp(topLeft.y, image.y, image.y + image.height - rect.height)
  };
}

/**
 * The parts of the image outside the crop rectangle, as four bands (top,
 * bottom, left, right) that do not overlap, so that a translucent fill dims
 * every pixel once.
 */
export function cropDimBands(image: Rect, rect: Rect): Rect[] {
  const imageRight = image.x + image.width;
  const imageBottom = image.y + image.height;
  const rectRight = rect.x + rect.width;
  const rectBottom = rect.y + rect.height;
  // A crop rectangle on the image edge leaves bands of zero height or width;
  // rounding must not turn them into mirrored slivers.
  const band = (x: number, y: number, width: number, height: number): Rect => ({
    x,
    y,
    width: Math.max(width, 0),
    height: Math.max(height, 0)
  });
  return [
    band(image.x, image.y, image.width, rect.y - image.y),
    band(image.x, rectBottom, image.width, imageBottom - rectBottom),
    band(image.x, rect.y, rect.x - image.x, rect.height),
    band(rectRight, rect.y, imageRight - rectRight, rect.height)
  ];
}

/**
 * The change that applies a crop rectangle to an item. The image keeps its
 * place on the page, except that the centre of the cropped item stays on the
 * page, as for every other way of placing an item: the content is clipped to
 * the page, so a window chosen in a part of the image that hangs over the
 * edge would leave an item that can be neither seen nor reached.
 */
export function cropPatch(
  item: PhotoItem,
  asset: Size,
  rect: Rect,
  orientation: Orientation
): ItemPatch {
  const cropped = applyCropRect(item, asset, rect);
  return { ...cropped, ...clampCentreToPage(cropped, orientation) };
}
