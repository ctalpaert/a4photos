import {
  IMPORT_REDUCE_ABOVE_PIXELS,
  THUMBNAIL_JPEG_QUALITY,
  THUMBNAIL_MAX_LONG_SIDE_PX,
  THUMBNAIL_SHORT_SIDE_PX
} from "./constants";
import type { Rect, Size } from "./types";

// A source image is kept at its original bytes and never shown as such: the
// tray shows a thumbnail and the page is drawn from a reduced bitmap, both
// made from a full decode. Sizes here are in pixels.

function scaleSize(source: Size, factor: number): Size {
  return {
    width: Math.max(Math.round(source.width * factor), 1),
    height: Math.max(Math.round(source.height * factor), 1)
  };
}

/**
 * The size of an image reduced so that its long side is at most
 * `maxLongSide`. An image is never enlarged.
 */
export function renditionSize(source: Size, maxLongSide: number): Size {
  const longSide = Math.max(source.width, source.height);
  return scaleSize(source, Math.min(1, maxLongSide / longSide));
}

/** The size of the tray thumbnail of an image. */
export function thumbnailSize(source: Size): Size {
  const shortSide = Math.min(source.width, source.height);
  const longSide = Math.max(source.width, source.height);
  return scaleSize(
    source,
    Math.min(
      1,
      THUMBNAIL_SHORT_SIDE_PX / shortSide,
      THUMBNAIL_MAX_LONG_SIDE_PX / longSide
    )
  );
}

/**
 * A crop given in source pixels, in the pixels of a rendition of that
 * source. Each axis has its own factor: the sides of a rendition are
 * rounded, so the two are not exactly equal.
 */
export function scaleCrop(crop: Rect, source: Size, rendition: Size): Rect {
  const factorX = rendition.width / source.width;
  const factorY = rendition.height / source.height;
  return {
    x: crop.x * factorX,
    y: crop.y * factorY,
    width: crop.width * factorX,
    height: crop.height * factorY
  };
}

/**
 * Whether a photo of that size, in pixels, has to be reduced before it is
 * imported. A size that is unknown, or that the picker could not read (zero
 * or less), leaves the photo as it is.
 */
export function exceedsImportLimit(
  width: number | undefined,
  height: number | undefined
): boolean {
  if (width === undefined || height === undefined) return false;
  if (!(width > 0 && height > 0)) return false;
  return width * height > IMPORT_REDUCE_ABOVE_PIXELS;
}

/** Memory taken by a decoded bitmap of that size. */
export function bitmapBytes(size: Size): number {
  return size.width * size.height * 4;
}

/**
 * Decodes an image at its full size, turned as its EXIF orientation says.
 * The caller closes the bitmap.
 */
export function decodeFull(blob: Blob): Promise<ImageBitmap> {
  return createImageBitmap(blob);
}

/** The JPEG thumbnail of a decoded image, at the given size. */
export async function encodeThumbnail(
  full: ImageBitmap,
  size: Size
): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no 2D canvas context is available");
  // JPEG has no transparency: without a ground, the clear parts of a PNG
  // would come out black.
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, size.width, size.height);
  context.imageSmoothingQuality = "high";
  context.drawImage(full, 0, 0, size.width, size.height);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      blob => {
        if (blob) resolve(blob);
        else reject(new Error("the thumbnail could not be encoded"));
      },
      "image/jpeg",
      THUMBNAIL_JPEG_QUALITY
    );
  });
}

/**
 * A decoded image at the given size. It is made from the decoded bitmap and
 * not from the file, so that the result does not depend on how a web view
 * combines the EXIF orientation with a resize. When the size is the one the
 * image already has, the bitmap itself is returned.
 */
export function scaleBitmap(
  full: ImageBitmap,
  size: Size
): Promise<ImageBitmap> {
  if (size.width === full.width && size.height === full.height) {
    return Promise.resolve(full);
  }
  return createImageBitmap(full, {
    resizeWidth: size.width,
    resizeHeight: size.height,
    resizeQuality: "high"
  });
}
