import { GRID_STEP_MM, SNAP_TOLERANCE_MM } from "../constants";
import {
  clampCentreToPage,
  itemBounds,
  normaliseRotation,
  rotatePoint,
  snapDelta
} from "../geometry";
import type { ItemFrame, Orientation, Point, Rect, Size } from "../types";

/**
 * Where a dragged item may be dropped: its centre stays on the page and, with
 * the grid on, the nearest edges of its bounding box stick to the grid lines.
 */
export function constrainDrag(
  frame: ItemFrame,
  orientation: Orientation,
  snapToGrid: boolean
): Point {
  const centre = clampCentreToPage(frame, orientation);
  if (!snapToGrid) return centre;
  const { dx, dy } = snapDelta(
    itemBounds({ ...frame, ...centre }),
    GRID_STEP_MM,
    SNAP_TOLERANCE_MM
  );
  // Clamped again: the page edge wins over a grid line beyond it.
  return clampCentreToPage({ x: centre.x + dx, y: centre.y + dy }, orientation);
}

/**
 * New centre of a frame whose height changes while its top edge stays where
 * it is on the page. A text block grows downwards, as on paper, even though
 * items are positioned by their centre.
 */
export function resizeFromTop(
  frame: Pick<ItemFrame, "x" | "y" | "height" | "rotation">,
  height: number
): { x: number; y: number; height: number } {
  const shift = rotatePoint(
    { x: 0, y: (height - frame.height) / 2 },
    frame.rotation
  );
  return { x: frame.x + shift.x, y: frame.y + shift.y, height };
}

/**
 * Number of quarter turns (0 to 3) of a frame whose edges are parallel to the
 * page edges, rounding noise aside; null for any other angle.
 */
export function quarterTurns(degrees: number): number | null {
  const rotation = normaliseRotation(degrees);
  const turns = Math.round(rotation / 90);
  return Math.abs(rotation - turns * 90) < 0.01 ? turns % 4 : null;
}

/** True when the frame edges are parallel to the page edges and not turned. */
export function isUnrotated(degrees: number): boolean {
  return quarterTurns(degrees) === 0;
}

const CORNER_ANCHORS = ["top-left", "top-right", "bottom-left", "bottom-right"];

/** True for the transformer anchors that resize proportionally. */
export function isCornerAnchor(anchor: string | null): boolean {
  return anchor !== null && CORNER_ANCHORS.includes(anchor);
}

/** Clockwise, so that a quarter turn moves each side to the next one. */
const SIDES = ["top", "right", "bottom", "left"] as const;

type Side = (typeof SIDES)[number];

/**
 * Sides of the frame that an anchor moves, named as they are on the page
 * once the frame is turned: after one quarter turn the anchor on the right
 * of the frame moves the bottom edge.
 */
function movedSides(anchor: string, turns: number): Side[] {
  return SIDES.flatMap((side, index) => {
    const turned = SIDES[(index + turns) % SIDES.length];
    return anchor.includes(side) && turned ? [turned] : [];
  });
}

/** Shift that puts a coordinate on the nearest grid line, if close enough. */
function toGridLine(
  value: number,
  step: number,
  tolerance: number
): number | null {
  const delta = Math.round(value / step) * step - value;
  return Math.abs(delta) <= tolerance ? delta : null;
}

/**
 * Snaps the moved sides of an axis-aligned box to the grid. Two moved sides
 * are a corner, which keeps the aspect ratio: only one of its two edges can
 * land on a line, and the vertical edge is preferred. The opposite corner or
 * edge never moves.
 */
function snapSides(
  box: Rect,
  sides: Side[],
  step: number,
  tolerance: number
): Rect {
  const movesLeft = sides.includes("left");
  const movesTop = sides.includes("top");
  const horizontal = movesLeft || sides.includes("right");
  const vertical = movesTop || sides.includes("bottom");
  const keepsRatio = horizontal && vertical;

  const dx = horizontal
    ? toGridLine(movesLeft ? box.x : box.x + box.width, step, tolerance)
    : null;
  const dy = vertical
    ? toGridLine(movesTop ? box.y : box.y + box.height, step, tolerance)
    : null;

  let { width, height } = box;
  if (dx !== null) {
    width += movesLeft ? -dx : dx;
    if (keepsRatio) height = (box.height * width) / box.width;
  } else if (dy !== null) {
    height += movesTop ? -dy : dy;
    if (keepsRatio) width = (box.width * height) / box.height;
  } else {
    return box;
  }
  if (width <= 0 || height <= 0) return box;
  // An edge that is already on a line: the same box, for callers to tell.
  if (width === box.width && height === box.height) return box;

  return {
    x: movesLeft ? box.x + box.width - width : box.x,
    y: movesTop ? box.y + box.height - height : box.y,
    width,
    height
  };
}

/**
 * Snaps the edges moved by a resize anchor to the grid. The box is the
 * axis-aligned frame of an unrotated item. A corner anchor keeps the aspect
 * ratio, so only one of its two edges can land on a line: the vertical edge
 * is preferred. The opposite corner or edge never moves.
 */
export function snapResizedBox(
  box: Rect,
  anchor: string,
  step: number = GRID_STEP_MM,
  tolerance: number = SNAP_TOLERANCE_MM
): Rect {
  return snapSides(box, movedSides(anchor, 0), step, tolerance);
}

/**
 * snapResizedBox for a frame turned by quarter turns. The box is the frame
 * as the transformer describes it: x and y are where the top-left corner of
 * the frame is on the page once turned, and the width and height run along
 * the frame's own axes. The anchor is named in the frame as well.
 */
export function snapTurnedBox(
  box: Rect,
  anchor: string,
  turns: number,
  step: number = GRID_STEP_MM,
  tolerance: number = SNAP_TOLERANCE_MM
): Rect {
  const quarter = ((turns % 4) + 4) % 4;
  const sideways = quarter % 2 === 1;
  // Size of the frame as it lies on the page.
  const width = sideways ? box.height : box.width;
  const height = sideways ? box.width : box.height;
  // The corner the frame is anchored on is the top-left corner of what is
  // seen on the page at 0 degrees, then the top-right, the bottom-right and
  // the bottom-left one.
  const anchoredRight = quarter === 1 || quarter === 2;
  const anchoredBottom = quarter === 2 || quarter === 3;
  const upright: Rect = {
    x: anchoredRight ? box.x - width : box.x,
    y: anchoredBottom ? box.y - height : box.y,
    width,
    height
  };

  const snapped = snapSides(
    upright,
    movedSides(anchor, quarter),
    step,
    tolerance
  );
  if (snapped === upright) return box;
  return {
    x: anchoredRight ? snapped.x + snapped.width : snapped.x,
    y: anchoredBottom ? snapped.y + snapped.height : snapped.y,
    width: sideways ? snapped.height : snapped.width,
    height: sideways ? snapped.width : snapped.height
  };
}

/**
 * The area that grabs a transformer anchor, in the anchor's own frame: its
 * square of the given size starts at the origin. Where the anchor sits on an
 * edge of the item, the margin that makes it easy to grab reaches away from
 * the item only: reaching inwards as well, the corner handles of a small item
 * would cover it, and it could no longer be dragged or double-tapped.
 */
export function anchorHitRect(
  anchor: string,
  size: number,
  margin: number
): Rect {
  const span = (low: Side, high: Side): { start: number; length: number } => {
    if (anchor.includes(low)) return { start: -margin, length: size + margin };
    if (anchor.includes(high)) return { start: 0, length: size + margin };
    return { start: -margin, length: size + 2 * margin };
  };
  const horizontal = span("left", "right");
  const vertical = span("top", "bottom");
  return {
    x: horizontal.start,
    y: vertical.start,
    width: horizontal.length,
    height: vertical.length
  };
}

/** Sides tried for the rotation handle, as angles around the frame. */
const ROTATE_HANDLE_SIDES = [0, 180, 90, 270];

/**
 * Side of an item the rotation handle is drawn on, as the angle around the
 * frame that the transformer expects (0 is the top of the frame, 90 its
 * right): the first side where the whole handle is inside the area, the top
 * when there is none. A page that fills the height of the screen leaves no
 * room for the handle above an item placed near its top edge.
 *
 * @param frame the item, in the units and the coordinates of the area
 * @param reach distance from the edge of the frame to the centre of the handle
 * @param clearance how far inside the area the centre of the handle must be
 */
export function rotateHandleSide(
  frame: ItemFrame,
  reach: number,
  area: Size,
  clearance: number
): number {
  for (const side of ROTATE_HANDLE_SIDES) {
    const half = (side % 180 === 0 ? frame.height : frame.width) / 2;
    const handle = rotatePoint(
      { x: 0, y: -(half + reach) },
      frame.rotation + side
    );
    const x = frame.x + handle.x;
    const y = frame.y + handle.y;
    if (
      x >= clearance &&
      x <= area.width - clearance &&
      y >= clearance &&
      y <= area.height - clearance
    ) {
      return side;
    }
  }
  return 0;
}

/** An edge of the work area a bar can float along. */
export type BarEdge = "top" | "bottom";

/**
 * Edge for a bar that floats over the work area while an item is worked on:
 * the one away from the half of the page the item is in, so that the bar
 * does not cover the item, or the text being typed in it.
 */
export function barEdgeAwayFrom(centre: Point, page: Size): BarEdge {
  return centre.y < page.height / 2 ? "bottom" : "top";
}
