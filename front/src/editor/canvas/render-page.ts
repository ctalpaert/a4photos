import type Konva from "konva";

import type { Size } from "../types";
import { PAGE_COLOR } from "./constants";
import type { Viewport } from "./viewport";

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
  const output = document.createElement("canvas");
  output.width = Math.round(page.width * pixelRatio);
  output.height = Math.round(page.height * pixelRatio);
  const context = output.getContext("2d");
  if (!context) throw new Error("no 2D canvas context is available");
  context.fillStyle = PAGE_COLOR;
  context.fillRect(0, 0, output.width, output.height);

  // A text being edited is hidden on the stage; it still belongs to the page.
  const hidden = content.getChildren(node => !node.visible());
  for (const node of hidden) node.visible(true);
  const rendered = content.toCanvas({
    x: viewport.x,
    y: viewport.y,
    width: page.width * viewport.scale,
    height: page.height * viewport.scale,
    pixelRatio: pixelRatio / viewport.scale
  });
  for (const node of hidden) node.visible(false);

  context.drawImage(rendered, 0, 0);
  return output;
}
