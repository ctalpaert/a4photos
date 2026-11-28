import Konva from "konva";

import { TEXT_LINE_HEIGHT } from "../constants";
import { ptToMm } from "../geometry";
import type { TextItem } from "../types";
import {
  MAX_FONT_SIZE_PT,
  MIN_FONT_SIZE_PT,
  MIN_ITEM_SIDE_MM
} from "./constants";

/** The fields of a text item that decide how its lines are laid out. */
export type TextLayout = Pick<
  TextItem,
  "text" | "width" | "fontFamily" | "fontSize" | "bold" | "italic" | "align"
>;

/**
 * Text nodes are laid out in units of 1/16 mm and scaled down to the page.
 * Browsers enforce a minimum font size on canvas text too (8 px by default in
 * the Android WebView): a font size given in millimetres, 2 to 8 for ordinary
 * text, would be raised to that minimum and drawn too large. A power of two
 * keeps the conversions exact.
 */
export const TEXT_UNITS_PER_MM = 16;

/** Scale of a text node at rest, between two transforms. */
export const TEXT_NODE_SCALE = 1 / TEXT_UNITS_PER_MM;

/** Konva font style: "normal", "bold", "italic" or "italic bold". */
export function konvaFontStyle(
  item: Pick<TextItem, "bold" | "italic">
): string {
  if (item.italic) return item.bold ? "italic bold" : "italic";
  return item.bold ? "bold" : "normal";
}

/**
 * Layout attributes of the Konva text node of an item: lengths in text units,
 * and the scale that brings them back to the millimetres of the page. The
 * height is left to Konva: it follows the wrapped lines.
 */
export function textLayoutConfig(item: TextLayout): Konva.TextConfig {
  return {
    text: item.text,
    width: item.width * TEXT_UNITS_PER_MM,
    fontFamily: item.fontFamily,
    fontSize: ptToMm(item.fontSize) * TEXT_UNITS_PER_MM,
    fontStyle: konvaFontStyle(item),
    align: item.align,
    lineHeight: TEXT_LINE_HEIGHT,
    scaleX: TEXT_NODE_SCALE,
    scaleY: TEXT_NODE_SCALE
  };
}

/**
 * Height a laid out text node takes on the page, in millimetres, at the
 * scale it has now. Never less than one line: a block too narrow for a single
 * character has no line at all, and must keep a frame that can be seen and
 * grabbed.
 */
export function textNodeHeight(node: Konva.Text): number {
  return (
    Math.max(node.height(), node.fontSize() * node.lineHeight()) * node.scaleY()
  );
}

/**
 * Height the text of an item takes once wrapped to the item width, in
 * millimetres. The fonts must be loaded: Konva measures with the fonts
 * available at the time of the call.
 */
export function measureTextHeight(item: TextLayout): number {
  const probe = new Konva.Text(textLayoutConfig(item));
  const height = textNodeHeight(probe);
  // Every Konva shape registers itself for hit detection until destroyed.
  probe.destroy();
  return height;
}

/**
 * Narrowest a text block of the given font size (in points) may be: one em.
 * In a block too narrow for its first character Konva lays out no line at
 * all: the node then has no height, so nothing is drawn and nothing can be
 * clicked, and the block is lost.
 */
export function minTextWidth(fontSize: number): number {
  return Math.max(MIN_ITEM_SIDE_MM, ptToMm(fontSize));
}

/**
 * The change that gives a text block a font size chosen in the format bar:
 * the size is kept in range and to one decimal, like a size left by the
 * resize handles, and the block is widened when it would be too narrow for
 * that size.
 */
export function fontSizePatch(
  item: Pick<TextItem, "width">,
  size: number
): { fontSize: number; width: number } {
  const fontSize =
    Math.round(
      Math.min(MAX_FONT_SIZE_PT, Math.max(MIN_FONT_SIZE_PT, size)) * 10
    ) / 10;
  return { fontSize, width: Math.max(item.width, minTextWidth(fontSize)) };
}
