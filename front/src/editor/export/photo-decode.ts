import { decodeFull } from "../image-renditions";
import type { PhotoItem, Rect, Size } from "../types";

// A page is exported from the original of its photos, not from the reduced
// bitmaps the screen is drawn from. An original is decoded in full (a web
// view cannot decode a part of a file), then only what the item shows of it
// is kept, at no more pixels than the page has for it.

/** What to decode of a source image for one photo item. Whole pixels. */
export interface PhotoDecodePlan {
  /**
   * Part of the source to decode: the crop grown to whole pixels, inside the
   * source, at least 1 x 1.
   */
  region: Rect;
  /**
   * Pixels to give that region: what the frame needs at the output
   * resolution, never more than the region has.
   */
  size: Size;
}

/** The whole pixels that hold [start, start + length], inside [0, limit]. */
function wholeSpan(
  start: number,
  length: number,
  limit: number
): { from: number; length: number } {
  const last = Math.max(1, Math.floor(limit));
  const clamp = (value: number): number =>
    Math.min(last, Math.max(0, Number.isFinite(value) ? value : 0));
  let from = clamp(Math.floor(start));
  const to = clamp(Math.ceil(start + length));
  if (to > from) return { from, length: to - from };
  // A crop without a pixel of the source: the nearest one.
  from = Math.min(from, last - 1);
  return { from, length: 1 };
}

export function photoDecodePlan(
  item: Pick<PhotoItem, "crop" | "width" | "height">,
  source: Size,
  pixelsPerMm: number
): PhotoDecodePlan {
  const { crop } = item;
  const horizontal = wholeSpan(crop.x, crop.width, source.width);
  const vertical = wholeSpan(crop.y, crop.height, source.height);
  const region: Rect = {
    x: horizontal.from,
    y: vertical.from,
    width: horizontal.length,
    height: vertical.length
  };
  // Output pixels per source pixel. The frame has the aspect ratio of the
  // crop, so the two axes agree, rounding aside; never above 1: enlarging is
  // left to the drawing.
  const needed = Math.min(
    (item.width * pixelsPerMm) / crop.width,
    (item.height * pixelsPerMm) / crop.height
  );
  const factor = needed > 0 && needed < 1 ? needed : 1;
  return {
    region,
    size: {
      width: Math.max(1, Math.round(region.width * factor)),
      height: Math.max(1, Math.round(region.height * factor))
    }
  };
}

/**
 * The crop of an item, given in source pixels, in the pixels of a bitmap
 * that holds `plan.region`, whatever size that bitmap came back at: a web
 * view may ignore the size it was asked for. Each axis has its own factor,
 * as in scaleCrop.
 */
export function cropInDecoded(
  crop: Rect,
  plan: PhotoDecodePlan,
  decoded: Size
): Rect {
  const { region } = plan;
  // Multiplied before it is divided: a crop that is the whole region is then
  // exactly the whole bitmap.
  return {
    x: ((crop.x - region.x) * decoded.width) / region.width,
    y: ((crop.y - region.y) * decoded.height) / region.height,
    width: (crop.width * decoded.width) / region.width,
    height: (crop.height * decoded.height) / region.height
  };
}

export interface PhotoDecodeDeps {
  decodeFull(blob: Blob): Promise<ImageBitmap>;
  cropAndScale(
    full: ImageBitmap,
    region: Rect,
    size: Size
  ): Promise<ImageBitmap>;
}

/** The decode of an image is not the size that was recorded for it. */
export class PhotoSizeMismatch extends Error {
  constructor(expected: Size, actual: Size) {
    super(
      `the image decodes as ${actual.width} x ${actual.height}, not ${expected.width} x ${expected.height}`
    );
    this.name = "PhotoSizeMismatch";
  }
}

// From the decoded bitmap and not from the file, like scaleBitmap: the
// result then does not depend on how a web view combines the EXIF
// orientation with a crop and a resize.
function cropAndScale(
  full: ImageBitmap,
  region: Rect,
  size: Size
): Promise<ImageBitmap> {
  return createImageBitmap(
    full,
    region.x,
    region.y,
    region.width,
    region.height,
    {
      resizeWidth: size.width,
      resizeHeight: size.height,
      resizeQuality: "high"
    }
  );
}

/**
 * Decodes `plan.region` of an image whose size, in pixels, is `source`.
 * Rejects with PhotoSizeMismatch when the full decode is not that size: the
 * crops, which are in its pixels, would show something else. The full
 * bitmap is closed before this settles, unless it is the result (the whole
 * image at its own size). The caller closes the result.
 */
export async function decodePhotoRegion(
  blob: Blob,
  source: Size,
  plan: PhotoDecodePlan,
  deps: Partial<PhotoDecodeDeps> = {}
): Promise<ImageBitmap> {
  const full = await (deps.decodeFull ?? decodeFull)(blob);
  let result: ImageBitmap | undefined;
  try {
    if (full.width !== source.width || full.height !== source.height) {
      throw new PhotoSizeMismatch(source, full);
    }
    const { region, size } = plan;
    const whole =
      region.x === 0 &&
      region.y === 0 &&
      region.width === full.width &&
      region.height === full.height;
    result =
      whole && size.width === full.width && size.height === full.height
        ? full
        : await (deps.cropAndScale ?? cropAndScale)(full, region, size);
    return result;
  } finally {
    if (result !== full) full.close();
  }
}
