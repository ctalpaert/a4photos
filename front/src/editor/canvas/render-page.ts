import type Konva from "konva";

import type { Size } from "../types";
import { PAGE_COLOR } from "./constants";
import type { Viewport } from "./viewport";

/** The part of the stage to draw for a page, and the bitmap it gives. */
export interface RenderRegion {
  /** Rectangle of the page on the stage, in screen pixels. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Output pixels per screen pixel. */
  pixelRatio: number;
  /** Size of the rendered page, in pixels. */
  outputWidth: number;
  outputHeight: number;
}

/**
 * What to ask Konva for, so that the page comes out at the given number of
 * pixels per millimetre whatever the zoom it is shown at.
 *
 * Konva sizes its bitmap as the floor of width times pixel ratio. That
 * product is meant to be a whole number of pixels, but it is rounded twice
 * on the way (the zoom scale cancels out only in theory) and can land just
 * under it, which would cost the page its last column or row. Half a pixel
 * more is asked for: the floor is then the size wanted, and nothing shows
 * in the surplus, the content being clipped to the page.
 */
export function renderRegion(
  page: Size,
  viewport: Viewport,
  pixelRatio: number
): RenderRegion {
  const outputWidth = Math.round(page.width * pixelRatio);
  const outputHeight = Math.round(page.height * pixelRatio);
  const ratio = pixelRatio / viewport.scale;
  return {
    x: viewport.x,
    y: viewport.y,
    width: (outputWidth + 0.5) / ratio,
    height: (outputHeight + 0.5) / ratio,
    pixelRatio: ratio,
    outputWidth,
    outputHeight
  };
}

/**
 * Renders the white page and its content, and nothing else, at the given
 * number of pixels per millimetre. The content group is drawn from the live
 * stage, whatever its zoom: only the group that holds the items is drawn, so
 * the grid, the margin guide and the selection handles cannot leak into an
 * export.
 */
export function renderPageCanvas(
  content: Konva.Group,
  page: Size,
  viewport: Viewport,
  pixelRatio: number
): HTMLCanvasElement {
  const { outputWidth, outputHeight, ...region } = renderRegion(
    page,
    viewport,
    pixelRatio
  );
  const output = document.createElement("canvas");
  output.width = outputWidth;
  output.height = outputHeight;
  const context = output.getContext("2d");
  if (!context) throw new Error("no 2D canvas context is available");
  context.fillStyle = PAGE_COLOR;
  context.fillRect(0, 0, output.width, output.height);

  // A text being edited is hidden on the stage; it still belongs to the page.
  const hidden = content.getChildren(node => !node.visible());
  for (const node of hidden) node.visible(true);
  const rendered = content.toCanvas(region);
  for (const node of hidden) node.visible(false);

  context.drawImage(rendered, 0, 0);
  return output;
}
