export type Orientation = "portrait" | "landscape";

export type FontFamily = "Roboto" | "Noto Serif" | "Caveat";

export type TextAlign = "left" | "center" | "right";

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

/** Axis-aligned rectangle: x, y is its top-left corner. */
export interface Rect extends Point, Size {}

/** All lengths are millimetres on the page. */
export interface BaseItem {
  id: string;
  /** Centre of the item. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Degrees, clockwise, around the centre. */
  rotation: number;
}

/** Position, size and rotation of an item, without its identity. */
export type ItemFrame = Omit<BaseItem, "id">;

export interface PhotoItem extends BaseItem {
  type: "photo";
  assetId: string;
  /**
   * Region of the source image shown by the item frame, in source pixels.
   * The frame has the same aspect ratio, so the image is never distorted.
   */
  crop: Rect;
}

export interface TextItem extends BaseItem {
  type: "text";
  text: string;
  fontFamily: FontFamily;
  /** Points (1 pt = 25.4 / 72 mm). */
  fontSize: number;
  /** #rrggbb */
  color: string;
  align: TextAlign;
  bold: boolean;
  italic: boolean;
}

export type Item = PhotoItem | TextItem;

/** Fields `updateItem` may change: everything except the identity and the kind. */
export type ItemPatch = Partial<Omit<PhotoItem, "id" | "type">> &
  Partial<Omit<TextItem, "id" | "type">>;

export interface Page {
  id: string;
  orientation: Orientation;
  /** Stacking order: the last item is in front. */
  items: Item[];
}

export interface Project {
  version: 1;
  pages: Page[];
}

/** Where a source image was imported from. */
export type AssetSource = "device" | "google" | "sample";

/** A source image, kept at its original bytes; dimensions are in pixels. */
export interface Asset {
  id: string;
  blob: Blob;
  width: number;
  height: number;
  /** File name at the source, shown to the user; may be empty. */
  name: string;
  source: AssetSource;
  /**
   * Identifier of the photo at its source, where the source has one that
   * lasts (a Google Photos media item): the same photo picked again is
   * known by it.
   */
  sourceId?: string;
}
