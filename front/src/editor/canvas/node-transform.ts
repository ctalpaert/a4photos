import type Konva from "konva";

import { ptToMm } from "../geometry";
import type { ItemFrame } from "../types";
import { resizeFromTop } from "./placement";
import {
  TEXT_NODE_SCALE,
  TEXT_UNITS_PER_MM,
  textNodeHeight
} from "./text-layout";

/**
 * Item nodes are positioned by their centre (offset = half their size), like
 * the items of the document. The Konva Transformer resizes a node by scaling
 * it, while items have a size and no scale: after every step of a transform
 * the scale is folded back into the size, and the resulting frame is
 * returned for the document. Frames are in millimetres; a text node has its
 * own units and rest scale (see text-layout).
 */

/** Folds the scale of a photo node into its width and height. */
export function bakePhotoTransform(node: Konva.Node): ItemFrame {
  // One factor for both sides: the frame must keep the exact ratio of the
  // crop, whatever rounding the transformer leaves between the two scales.
  const scale = node.scaleX();
  const width = node.width() * scale;
  const height = node.height() * scale;
  node.setAttrs({
    width,
    height,
    offsetX: width / 2,
    offsetY: height / 2,
    scaleX: 1,
    scaleY: 1
  });
  return { x: node.x(), y: node.y(), width, height, rotation: node.rotation() };
}

/**
 * Folds what the transformer did to the scale of a text node into its
 * wrapping width and, when the transform scales the text (corner anchors),
 * into its font size; the node is back at its rest scale. The height then
 * follows the lines, laid out again; the top edge of the block stays where
 * the transformer put it.
 *
 * @param fontSize current font size of the item, in points
 */
export function bakeTextTransform(
  node: Konva.Text,
  fontSize: number,
  scalesFont: boolean
): ItemFrame & { fontSize: number } {
  const width = node.width() * node.scaleX();
  const scaledHeight = textNodeHeight(node);
  const nextFontSize = scalesFont
    ? (fontSize * node.scaleX()) / TEXT_NODE_SCALE
    : fontSize;
  node.setAttrs({
    width: width * TEXT_UNITS_PER_MM,
    fontSize: ptToMm(nextFontSize) * TEXT_UNITS_PER_MM,
    scaleX: TEXT_NODE_SCALE,
    scaleY: TEXT_NODE_SCALE
  });
  const rotation = node.rotation();
  const placed = resizeFromTop(
    { x: node.x(), y: node.y(), height: scaledHeight, rotation },
    textNodeHeight(node)
  );
  node.setAttrs({
    x: placed.x,
    y: placed.y,
    offsetX: (width / 2) * TEXT_UNITS_PER_MM,
    offsetY: (placed.height / 2) * TEXT_UNITS_PER_MM
  });
  return { ...placed, width, rotation, fontSize: nextFontSize };
}
