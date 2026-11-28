import type Konva from "konva";

import { GRID_STEP_MM } from "../constants";

/**
 * Scene function of the grid shape: one dot on every crossing of the grid
 * lines inside the page. The shape is as large as the page; its "dotSize"
 * attribute is the side of a dot in millimetres. A single path keeps the
 * few thousand dots of a page cheap to draw.
 */
export function drawGridDots(context: Konva.Context, shape: Konva.Shape): void {
  const width = shape.width();
  const height = shape.height();
  const size = Number(shape.getAttr("dotSize"));
  context.beginPath();
  for (let x = GRID_STEP_MM; x < width; x += GRID_STEP_MM) {
    for (let y = GRID_STEP_MM; y < height; y += GRID_STEP_MM) {
      context.rect(x - size / 2, y - size / 2, size, size);
    }
  }
  context.fillShape(shape);
}
