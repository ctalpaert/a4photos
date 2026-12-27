import type Konva from "konva";

import type { Item, PhotoItem, Rect, Size, TextItem } from "../types";
import { ITEM_NODE_NAME, PHOTO_PLACEHOLDER_COLOR } from "./constants";
import { resizeFromTop } from "./placement";
import {
  measureTextHeight,
  minTextWidth,
  TEXT_UNITS_PER_MM,
  textLayoutConfig
} from "./text-layout";

// How an item becomes a Konva node. The editor and the renderer of the
// exported pages both build their nodes from these, and from nothing else:
// what is printed is then what is on the screen by construction.

/**
 * Attributes shared by the nodes of all items: the frame, by its centre. The
 * offset is a length inside the node, in the units the node is laid out in.
 */
export function itemFrameConfig(item: Item, unitsPerMm = 1): Konva.NodeConfig {
  return {
    id: item.id,
    name: ITEM_NODE_NAME,
    x: item.x,
    y: item.y,
    offsetX: (item.width / 2) * unitsPerMm,
    offsetY: (item.height / 2) * unitsPerMm,
    rotation: item.rotation
  };
}

/**
 * The bitmap a photo is drawn from and the part of it the item shows, in
 * pixels of that bitmap.
 */
export interface PhotoSource {
  image: ImageBitmap;
  crop: Rect;
}

/**
 * The node of a photo. Without a source it is the placeholder of a photo
 * whose image is not decoded (yet).
 */
export function photoNodeConfig(
  item: PhotoItem,
  source: PhotoSource | null
): Konva.ImageConfig {
  return {
    ...itemFrameConfig(item),
    width: item.width,
    height: item.height,
    image: source?.image,
    crop: source ? source.crop : { ...item.crop },
    ...(source ? {} : { fill: PHOTO_PLACEHOLDER_COLOR })
  };
}

export function textNodeConfig(item: TextItem): Konva.TextConfig {
  return {
    ...itemFrameConfig(item, TEXT_UNITS_PER_MM),
    ...textLayoutConfig(item),
    fill: item.color
  };
}

/** The group that holds the items: nothing of them shows beyond the page. */
export function contentClipConfig(page: Size): Konva.GroupConfig {
  return {
    clipX: 0,
    clipY: 0,
    clipWidth: page.width,
    clipHeight: page.height
  };
}

/**
 * The width and the frame a text block has once it is laid out. Its height
 * is an outcome of the layout, and it grows from its top edge; a block that
 * something left too narrow for its font size would have no line at all, and
 * is widened. The fonts must be loaded.
 */
export function settledTextFrame(item: TextItem): {
  width: number;
  x: number;
  y: number;
  height: number;
} {
  const width = Math.max(item.width, minTextWidth(item.fontSize));
  const height = measureTextHeight({ ...item, width });
  return { width, ...resizeFromTop(item, height) };
}
