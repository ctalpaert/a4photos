import type { Point, Rect, Size } from "../types";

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
