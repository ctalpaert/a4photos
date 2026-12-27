import type { Size } from "../types";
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
