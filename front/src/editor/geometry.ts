import {
  A4_LONG_SIDE_MM,
  A4_SHORT_SIDE_MM,
  MIN_CROP_SIDE_MM,
  MM_PER_PT,
  SNAP_TOLERANCE_MM
} from "./constants";
import type {
  ItemFrame,
  Orientation,
  PhotoItem,
  Point,
  Rect,
  Size
} from "./types";

/** Page size in millimetres. */
export function pageSize(orientation: Orientation): Size {
  return orientation === "portrait"
    ? { width: A4_SHORT_SIDE_MM, height: A4_LONG_SIDE_MM }
    : { width: A4_LONG_SIDE_MM, height: A4_SHORT_SIDE_MM };
}

export function ptToMm(points: number): number {
  return points * MM_PER_PT;
}

export function mmToPt(millimetres: number): number {
  return millimetres / MM_PER_PT;
}

/** Largest size with the aspect ratio of width x height that fits in the box. */
export function fitWithin(
  width: number,
  height: number,
  maxWidth: number,
  maxHeight: number
): Size {
  const scale = Math.min(maxWidth / width, maxHeight / height);
  return { width: width * scale, height: height * scale };
}

/**
 * Maps any angle in degrees to [0, 360). An angle already in that range is
 * returned as it is, bit for bit: adding and removing a full turn would cost
 * its last digits, and a rounded angle would no longer be equal to itself.
 */
export function normaliseRotation(degrees: number): number {
  const remainder = degrees % 360;
  const positive = remainder < 0 ? remainder + 360 : remainder;
  // A negative angle too small to count rounds up to a full turn, and the
  // remainder of a negative multiple of 360 is -0.
  return positive === 360 || positive === 0 ? 0 : positive;
}

/**
 * Rotates a point clockwise (the y axis points down, as on the page) around
 * an origin.
 */
export function rotatePoint(
  point: Point,
  degrees: number,
  origin: Point = { x: 0, y: 0 }
): Point {
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const dx = point.x - origin.x;
  const dy = point.y - origin.y;
  return {
    x: origin.x + dx * cos - dy * sin,
    y: origin.y + dx * sin + dy * cos
  };
}

/**
 * Corners of the rotated frame in page coordinates, in the order top-left,
 * top-right, bottom-right, bottom-left of the unrotated frame.
 */
export function itemCorners(item: ItemFrame): [Point, Point, Point, Point] {
  const halfWidth = item.width / 2;
  const halfHeight = item.height / 2;
  const corner = (dx: number, dy: number): Point => {
    const rotated = rotatePoint({ x: dx, y: dy }, item.rotation);
    return { x: item.x + rotated.x, y: item.y + rotated.y };
  };
  return [
    corner(-halfWidth, -halfHeight),
    corner(halfWidth, -halfHeight),
    corner(halfWidth, halfHeight),
    corner(-halfWidth, halfHeight)
  ];
}

/** Axis-aligned bounding box of the rotated frame, in page coordinates. */
export function itemBounds(item: ItemFrame): Rect {
  const corners = itemCorners(item);
  const xs = corners.map(corner => corner.x);
  const ys = corners.map(corner => corner.y);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  return {
    x: left,
    y: top,
    width: Math.max(...xs) - left,
    height: Math.max(...ys) - top
  };
}

function snapAxis(
  start: number,
  end: number,
  step: number,
  tolerance: number
): number {
  const toLine = (value: number) => Math.round(value / step) * step - value;
  const fromStart = toLine(start);
  const fromEnd = toLine(end);
  const delta = Math.abs(fromStart) <= Math.abs(fromEnd) ? fromStart : fromEnd;
  return Math.abs(delta) <= tolerance ? delta : 0;
}

/**
 * Smallest shift that puts the left or right edge (whichever is nearer to a
 * grid line) and the top or bottom edge of the bounds on a grid line. An axis
 * whose nearest edge is further than the tolerance from a line does not move.
 * Grid lines start at the page origin.
 */
export function snapDelta(
  bounds: Rect,
  step: number,
  tolerance: number = SNAP_TOLERANCE_MM
): { dx: number; dy: number } {
  return {
    dx: snapAxis(bounds.x, bounds.x + bounds.width, step, tolerance),
    dy: snapAxis(bounds.y, bounds.y + bounds.height, step, tolerance)
  };
}

/** Nearest point of the page to the given centre. */
export function clampCentreToPage(
  centre: Point,
  orientation: Orientation
): Point {
  const page = pageSize(orientation);
  return {
    x: Math.min(Math.max(centre.x, 0), page.width),
    y: Math.min(Math.max(centre.y, 0), page.height)
  };
}

/** True for a point of the page, its edges included. */
export function isOnPage(point: Point, page: Size): boolean {
  return (
    point.x >= 0 &&
    point.x <= page.width &&
    point.y >= 0 &&
    point.y <= page.height
  );
}

/**
 * Where the whole source image sits given the current crop, in the item's
 * local unrotated frame: millimetres, relative to the item centre.
 */
export function fullImageFrame(item: PhotoItem, asset: Size): Rect {
  const scaleX = item.width / item.crop.width;
  const scaleY = item.height / item.crop.height;
  return {
    x: -item.width / 2 - item.crop.x * scaleX,
    y: -item.height / 2 - item.crop.y * scaleY,
    width: asset.width * scaleX,
    height: asset.height * scaleY
  };
}

/** Keeps a span inside [min, max] and at least minLength long when possible. */
function clampSpan(
  start: number,
  length: number,
  min: number,
  max: number,
  minLength: number
): { start: number; length: number } {
  const from = Math.min(Math.max(start, min), max);
  const to = Math.min(Math.max(start + length, min), max);
  const clamped = Math.max(to - from, Math.min(minLength, max - min));
  // `max - clamped` can come out a hair under `min` when the span is the
  // whole range: the start never leaves it.
  return {
    start: Math.max(min, Math.min(from, max - clamped)),
    length: clamped
  };
}

/**
 * Converts a crop rectangle drawn in the item's local unrotated frame
 * (millimetres, relative to the item centre) into the new source-pixel crop
 * and the new item centre and size. The image keeps its place on the page:
 * only the visible window changes. The rectangle is clamped to the image and
 * to a minimum side of MIN_CROP_SIDE_MM.
 */
export function applyCropRect(
  item: PhotoItem,
  asset: Size,
  rectLocal: Rect
): { crop: Rect; x: number; y: number; width: number; height: number } {
  const image = fullImageFrame(item, asset);
  const horizontal = clampSpan(
    rectLocal.x,
    rectLocal.width,
    image.x,
    image.x + image.width,
    MIN_CROP_SIDE_MM
  );
  const vertical = clampSpan(
    rectLocal.y,
    rectLocal.height,
    image.y,
    image.y + image.height,
    MIN_CROP_SIDE_MM
  );
  const pixelsPerMmX = asset.width / image.width;
  const pixelsPerMmY = asset.height / image.height;
  const centre = rotatePoint(
    {
      x: horizontal.start + horizontal.length / 2,
      y: vertical.start + vertical.length / 2
    },
    item.rotation
  );
  return {
    crop: {
      x: (horizontal.start - image.x) * pixelsPerMmX,
      y: (vertical.start - image.y) * pixelsPerMmY,
      width: horizontal.length * pixelsPerMmX,
      height: vertical.length * pixelsPerMmY
    },
    x: item.x + centre.x,
    y: item.y + centre.y,
    width: horizontal.length,
    height: vertical.length
  };
}
