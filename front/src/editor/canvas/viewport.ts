import type { Point, Rect, Size } from "../types";
import { WHEEL_LINE_PX, WHEEL_MAX_STEP_PX, WHEEL_ZOOM_RATE } from "./constants";

/**
 * How the page is shown on the stage: screen pixels per millimetre, and the
 * stage position of the page origin in pixels.
 */
export interface Viewport {
  scale: number;
  x: number;
  y: number;
}

/** Where the page goes in the height that it leaves free. */
export type PageAlign = "centre" | "top";

/**
 * A zoomed view, as it is kept between two layouts of the canvas. The origin
 * is at the top-left and not at the centre: when the canvas loses or gains
 * height at the bottom (a bar swapped under it, the keyboard) or width on
 * the right, what is shown does not move under the finger.
 */
export interface PageZoom {
  /** Screen pixels per millimetre. */
  scale: number;
  /** Page point, in millimetres, shown at the top-left corner of the canvas. */
  origin: Point;
}

/** Range of the zoom scale; the smallest shows the whole page. */
export interface ZoomLimits {
  min: number;
  max: number;
}

/** What a viewport is resolved against: the canvas and the page it shows. */
export interface ViewFrame {
  /** Size of the canvas, in screen pixels. */
  container: Size;
  /** Size of the page, in millimetres. */
  page: Size;
  /** Free space kept around the page, in screen pixels. */
  padding: number;
  align: PageAlign;
  /** Largest scale, in screen pixels per millimetre. */
  maxScale: number;
  /**
   * Height, in screen pixels, of what floats over the bottom of the canvas
   * for good (the zoom buttons): a zoomed page can be panned up by as much
   * past its end, or its last millimetres could never be reached under it.
   */
  reserveBottom?: number;
}

/** Widths, in screen pixels, of the bands along the four edges of an area. */
export interface EdgeInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/**
 * A scale this close above the one that shows the whole page counts as it,
 * as a share of that scale: a pinch released a hair above it must not leave
 * a view that looks fitted and is not.
 */
export const FIT_TOLERANCE = 1e-3;

/**
 * Slack, in screen pixels, for sizes compared after a multiplication by the
 * scale: the page at the fit scale must count as fitting whatever the
 * rounding of that product.
 */
const ROUNDING_PX = 1e-6;

/** Values of WheelEvent.deltaMode; there is no such global outside a browser. */
const WHEEL_DELTA_LINE = 1;
const WHEEL_DELTA_PAGE = 2;

/**
 * Shows the whole page with free space around it, centred. Aligned to the
 * top instead, the page stays exactly where it is when the container loses
 * height at the bottom that the page did not use.
 */
export function fitViewport(
  container: Size,
  page: Size,
  padding: number,
  align: PageAlign = "centre"
): Viewport {
  // A container that is not laid out yet must not produce a zero or negative
  // scale: Konva cannot invert such a transform.
  const availableWidth = Math.max(container.width - 2 * padding, 1);
  const availableHeight = Math.max(container.height - 2 * padding, 1);
  const scale = Math.min(
    availableWidth / page.width,
    availableHeight / page.height
  );
  return {
    scale,
    x: (container.width - page.width * scale) / 2,
    y: align === "top" ? padding : (container.height - page.height * scale) / 2
  };
}

/**
 * A point of the browser viewport (clientX, clientY of an event) in stage
 * pixels.
 *
 * @param stageOrigin top-left corner of the stage, as its bounding client
 *   rectangle gives it
 */
export function clientToStage(client: Point, stageOrigin: Point): Point {
  return { x: client.x - stageOrigin.x, y: client.y - stageOrigin.y };
}

export function pageToStage(point: Point, viewport: Viewport): Point {
  return {
    x: viewport.x + point.x * viewport.scale,
    y: viewport.y + point.y * viewport.scale
  };
}

export function stageToPage(point: Point, viewport: Viewport): Point {
  return {
    x: (point.x - viewport.x) / viewport.scale,
    y: (point.y - viewport.y) / viewport.scale
  };
}

export function pageRectToStage(rect: Rect, viewport: Viewport): Rect {
  return {
    ...pageToStage(rect, viewport),
    width: rect.width * viewport.scale,
    height: rect.height * viewport.scale
  };
}

export function stageRectToPage(rect: Rect, viewport: Viewport): Rect {
  return {
    ...stageToPage(rect, viewport),
    width: rect.width / viewport.scale,
    height: rect.height / viewport.scale
  };
}

function fitFrame(frame: ViewFrame): Viewport {
  return fitViewport(frame.container, frame.page, frame.padding, frame.align);
}

/**
 * The smallest scale shows the whole page. The largest is absolute; a canvas
 * so large that the whole page is shown above it leaves no zoom at all.
 */
export function zoomLimits(frame: ViewFrame): ZoomLimits {
  const min = fitFrame(frame).scale;
  return { min, max: Math.max(frame.maxScale, min) };
}

export function clampScale(scale: number, limits: ZoomLimits): number {
  return Math.min(Math.max(scale, limits.min), limits.max);
}

/** Whether the scale shows the whole page. */
export function isFitScale(scale: number, limits: ZoomLimits): boolean {
  return scale <= limits.min * (1 + FIT_TOLERANCE);
}

/**
 * Offset of the page along one axis. A page that fits is pinned where the
 * fitted view puts it, so that zooming in from that view is continuous; a
 * page that overflows covers the padded area from end to end, so that it can
 * never be pushed out of sight.
 *
 * @param reserve how far past the padding the end of an overflowing page
 *   may be brought in, to clear what floats over the end of the container
 */
function clampOffset(
  offset: number,
  extent: number,
  container: number,
  padding: number,
  pinned: number,
  reserve = 0
): number {
  const room = container - 2 * padding;
  if (extent <= room + ROUNDING_PX) return pinned;
  // Never more than the page overflows by: the reserve then opens up as the
  // page grows, and a pinch through the scale where the page starts to
  // overflow does not make it jump.
  const lift = Math.min(Math.max(reserve, 0), Math.max(extent - room, 0));
  return Math.min(
    Math.max(offset, container - padding - lift - extent),
    padding
  );
}

/** Brings the page back inside the bounds of the canvas; the scale is kept. */
export function clampViewport(viewport: Viewport, frame: ViewFrame): Viewport {
  const { container, page, padding, align, reserveBottom } = frame;
  const { scale } = viewport;
  const width = page.width * scale;
  const height = page.height * scale;
  return {
    scale,
    x: clampOffset(
      viewport.x,
      width,
      container.width,
      padding,
      (container.width - width) / 2
    ),
    y: clampOffset(
      viewport.y,
      height,
      container.height,
      padding,
      align === "top" ? padding : (container.height - height) / 2,
      reserveBottom
    )
  };
}

/**
 * Changes the scale and keeps under the anchor, a point of the stage, the
 * page point that was there.
 */
export function zoomAt(
  viewport: Viewport,
  anchor: Point,
  scale: number
): Viewport {
  // Not left to the arithmetic, which would move the page by its rounding.
  if (scale === viewport.scale) return viewport;
  const ratio = scale / viewport.scale;
  return {
    scale,
    x: anchor.x - (anchor.x - viewport.x) * ratio,
    y: anchor.y - (anchor.y - viewport.y) * ratio
  };
}

/** @param delta move of the page on the stage, in screen pixels */
export function panBy(viewport: Viewport, delta: Point): Viewport {
  return {
    scale: viewport.scale,
    x: viewport.x + delta.x,
    y: viewport.y + delta.y
  };
}

function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function distance(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/**
 * The view two fingers make of the one they started on: the scale follows
 * the distance between them, and the page point that was between them at
 * the start stays between them. All points are in stage pixels.
 *
 * Always worked out from the start of the gesture, never from the previous
 * move: rounding cannot add up over a long pinch.
 */
export function pinchViewport(
  origin: Viewport,
  startA: Point,
  startB: Point,
  a: Point,
  b: Point,
  limits: ZoomLimits
): Viewport {
  const startDistance = distance(startA, startB);
  // Two fingers reported on the same pixel give no scale to follow.
  const ratio = startDistance < 1 ? 1 : distance(a, b) / startDistance;
  const scale = clampScale(origin.scale * ratio, limits);
  const anchor = stageToPage(midpoint(startA, startB), origin);
  const centre = midpoint(a, b);
  return {
    scale,
    x: centre.x - anchor.x * scale,
    y: centre.y - anchor.y * scale
  };
}

export function viewportToZoom(viewport: Viewport): PageZoom {
  return {
    scale: viewport.scale,
    origin: stageToPage({ x: 0, y: 0 }, viewport)
  };
}

/**
 * The viewport of a zoomed view in a canvas, which may have changed size
 * since the view was made. The view itself is never rewritten for a canvas:
 * when the canvas comes back to a size, so does the viewport.
 */
export function resolveViewport(
  zoom: PageZoom | null,
  frame: ViewFrame
): Viewport {
  const limits = zoomLimits(frame);
  if (zoom === null || isFitScale(zoom.scale, limits)) return fitFrame(frame);
  const scale = clampScale(zoom.scale, limits);
  return clampViewport(
    { scale, x: -zoom.origin.x * scale, y: -zoom.origin.y * scale },
    frame
  );
}

/**
 * Move along one axis that brings a span inside the room: what the margins
 * leave of the container, from `near` to `container - far`.
 */
function revealShift(
  start: number,
  size: number,
  container: number,
  near: number,
  far: number
): number {
  const end = start + size;
  const roomEnd = container - far;
  if (size <= roomEnd - near) {
    if (start < near) return near - start;
    return Math.min(roomEnd - end, 0);
  }
  // What cannot be shown whole is shown from its start when none of it is
  // in sight. A part that is in sight is the one being looked at (the end of
  // a right-aligned text, of a long line): it stays, and the span only moves
  // by what it leaves empty of the room.
  if (end <= near || start >= roomEnd || start > near) return near - start;
  return Math.max(roomEnd - end, 0);
}

function uniformInsets(width: number): EdgeInsets {
  return { top: width, right: width, bottom: width, left: width };
}

/**
 * Pans by the smallest amount that shows the rectangle, given in stage
 * pixels, with a margin around it. Returns the viewport itself when the
 * rectangle is already shown.
 *
 * @param margin space kept between the rectangle and the edges of the
 *   container: one width for all, or one for each edge when something
 *   covers part of the container along it
 */
export function revealRect(
  viewport: Viewport,
  rect: Rect,
  container: Size,
  margin: number | EdgeInsets
): Viewport {
  const insets = typeof margin === "number" ? uniformInsets(margin) : margin;
  const delta = {
    x: revealShift(
      rect.x,
      rect.width,
      container.width,
      insets.left,
      insets.right
    ),
    y: revealShift(
      rect.y,
      rect.height,
      container.height,
      insets.top,
      insets.bottom
    )
  };
  return delta.x === 0 && delta.y === 0 ? viewport : panBy(viewport, delta);
}

/** A wheel movement in pixels, whatever the unit it is reported in. */
function wheelPixels(delta: number, deltaMode: number, page: number): number {
  if (deltaMode === WHEEL_DELTA_LINE) return delta * WHEEL_LINE_PX;
  if (deltaMode === WHEEL_DELTA_PAGE) return delta * page;
  return delta;
}

/**
 * Factor one wheel event changes the scale by: above 1 when the wheel turns
 * away from the user. One event never zooms by more than a fixed step, so
 * that a notch of a mouse wheel, some hundred pixels, and the stream of
 * small events of a trackpad pinch both feel right.
 */
export function wheelZoomFactor(deltaY: number, deltaMode: number): number {
  // A wheel that reports pages asks for the largest step.
  const pixels = wheelPixels(deltaY, deltaMode, WHEEL_MAX_STEP_PX);
  const step = Math.min(
    Math.max(pixels, -WHEEL_MAX_STEP_PX),
    WHEEL_MAX_STEP_PX
  );
  return Math.exp(-step * WHEEL_ZOOM_RATE);
}

/**
 * Move of the page for one wheel event: the content follows the wheel as a
 * scrolled document does. A page is the size of the canvas.
 */
export function wheelPanDelta(
  wheel: {
    deltaX: number;
    deltaY: number;
    deltaMode: number;
    shiftKey: boolean;
  },
  container: Size
): Point {
  // Shift turns a vertical wheel into a horizontal one; some browsers
  // already report it as such, and then there is nothing to turn.
  if (wheel.shiftKey && wheel.deltaX === 0) {
    return {
      x: -wheelPixels(wheel.deltaY, wheel.deltaMode, container.width),
      y: 0
    };
  }
  return {
    x: -wheelPixels(wheel.deltaX, wheel.deltaMode, container.width),
    y: -wheelPixels(wheel.deltaY, wheel.deltaMode, container.height)
  };
}
