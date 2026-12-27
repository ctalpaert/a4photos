import { describe, expect, it } from "vitest";

import {
  DISPLAY_MAX_LONG_SIDE_PX,
  IMPORT_LONG_SIDE_PX,
  IMPORT_REDUCE_ABOVE_PIXELS,
  THUMBNAIL_MAX_LONG_SIDE_PX,
  THUMBNAIL_SHORT_SIDE_PX
} from "./constants";
import {
  bitmapBytes,
  exceedsImportLimit,
  renditionSize,
  scaleCrop,
  thumbnailSize
} from "./image-renditions";

describe("renditionSize", () => {
  it("keeps an image that is small enough", () => {
    expect(
      renditionSize({ width: 1600, height: 1200 }, DISPLAY_MAX_LONG_SIDE_PX)
    ).toEqual({ width: 1600, height: 1200 });
    expect(
      renditionSize({ width: 2048, height: 2048 }, DISPLAY_MAX_LONG_SIDE_PX)
    ).toEqual({ width: 2048, height: 2048 });
  });

  it("caps the long side of a landscape image", () => {
    expect(
      renditionSize({ width: 4032, height: 3024 }, DISPLAY_MAX_LONG_SIDE_PX)
    ).toEqual({ width: 2048, height: 1536 });
  });

  it("caps the long side of a portrait image", () => {
    expect(
      renditionSize({ width: 3024, height: 4032 }, DISPLAY_MAX_LONG_SIDE_PX)
    ).toEqual({ width: 1536, height: 2048 });
  });

  it("caps the long side of a panorama and rounds the other", () => {
    expect(
      renditionSize({ width: 12000, height: 2500 }, DISPLAY_MAX_LONG_SIDE_PX)
    ).toEqual({ width: 2048, height: 427 });
  });

  it("never returns a side below one pixel", () => {
    expect(
      renditionSize({ width: 30000, height: 4 }, DISPLAY_MAX_LONG_SIDE_PX)
    ).toEqual({ width: 2048, height: 1 });
    expect(
      renditionSize({ width: 0, height: 0 }, DISPLAY_MAX_LONG_SIDE_PX)
    ).toEqual({ width: 1, height: 1 });
  });
});

describe("thumbnailSize", () => {
  it("gives the short side of the tile to a landscape and a portrait image", () => {
    expect(thumbnailSize({ width: 4032, height: 3024 })).toEqual({
      width: 427,
      height: THUMBNAIL_SHORT_SIDE_PX
    });
    expect(thumbnailSize({ width: 3024, height: 4032 })).toEqual({
      width: THUMBNAIL_SHORT_SIDE_PX,
      height: 427
    });
  });

  it("caps the long side of a panorama", () => {
    expect(thumbnailSize({ width: 12000, height: 2000 })).toEqual({
      width: THUMBNAIL_MAX_LONG_SIDE_PX,
      height: 160
    });
    expect(thumbnailSize({ width: 2000, height: 12000 })).toEqual({
      width: 160,
      height: THUMBNAIL_MAX_LONG_SIDE_PX
    });
  });

  it("does not enlarge a small image", () => {
    expect(thumbnailSize({ width: 200, height: 150 })).toEqual({
      width: 200,
      height: 150
    });
    expect(thumbnailSize({ width: 320, height: 320 })).toEqual({
      width: 320,
      height: 320
    });
  });

  it("never returns a side below one pixel", () => {
    expect(thumbnailSize({ width: 9600, height: 2 })).toEqual({
      width: THUMBNAIL_MAX_LONG_SIDE_PX,
      height: 1
    });
  });
});

describe("scaleCrop", () => {
  const crop = { x: 400, y: 300, width: 2000, height: 1500 };

  it("is the identity for a rendition of the size of the source", () => {
    const size = { width: 4032, height: 3024 };
    expect(scaleCrop(crop, size, size)).toEqual(crop);
  });

  it("is proportional for a smaller rendition", () => {
    expect(
      scaleCrop(
        crop,
        { width: 4000, height: 3000 },
        { width: 2000, height: 1500 }
      )
    ).toEqual({ x: 200, y: 150, width: 1000, height: 750 });
  });

  it("uses one factor for each axis", () => {
    // The rounded side of a rendition makes the two factors differ.
    expect(
      scaleCrop(
        { x: 1000, y: 1000, width: 3000, height: 1000 },
        { width: 12000, height: 2500 },
        { width: 2400, height: 400 }
      )
    ).toEqual({ x: 200, y: 160, width: 600, height: 160 });
  });

  it("maps the whole source to the whole rendition", () => {
    const source = { width: 12000, height: 2500 };
    const rendition = renditionSize(source, DISPLAY_MAX_LONG_SIDE_PX);
    expect(scaleCrop({ x: 0, y: 0, ...source }, source, rendition)).toEqual({
      x: 0,
      y: 0,
      ...rendition
    });
  });
});

describe("bitmapBytes", () => {
  it("counts four bytes for each pixel", () => {
    expect(bitmapBytes({ width: 2048, height: 1536 })).toBe(12_582_912);
  });
});

describe("exceedsImportLimit", () => {
  it("leaves a photo of a usual camera as it is", () => {
    // 12 megapixels, and the 16 of an older phone.
    expect(exceedsImportLimit(4032, 3024)).toBe(false);
    expect(exceedsImportLimit(3456, 4608)).toBe(false);
  });

  it("reduces a photo above the limit, whichever way it is turned", () => {
    // The 50 megapixels of a recent phone.
    expect(exceedsImportLimit(8160, 6120)).toBe(true);
    expect(exceedsImportLimit(6120, 8160)).toBe(true);
  });

  it("counts the pixels, not the long side", () => {
    // A panorama far longer than a page is still a small image.
    expect(exceedsImportLimit(12_000, 1500)).toBe(false);
    expect(exceedsImportLimit(5000, 4000)).toBe(false);
    expect(exceedsImportLimit(5000, 4001)).toBe(true);
    expect(5000 * 4000).toBe(IMPORT_REDUCE_ABOVE_PIXELS);
  });

  it("leaves a photo of unknown size as it is", () => {
    expect(exceedsImportLimit(undefined, undefined)).toBe(false);
    expect(exceedsImportLimit(8160, undefined)).toBe(false);
    expect(exceedsImportLimit(undefined, 6120)).toBe(false);
    // What the picker reports for a file whose header it cannot read.
    expect(exceedsImportLimit(-1, -1)).toBe(false);
    expect(exceedsImportLimit(0, 0)).toBe(false);
    expect(exceedsImportLimit(Number.NaN, 6120)).toBe(false);
  });

  it("keeps a reduced photo large enough for a full page at 300 dpi", () => {
    // Whatever is reduced comes out with the cap as its long side, which is
    // under the limit whatever its shape: it is never reduced twice.
    expect(exceedsImportLimit(IMPORT_LONG_SIDE_PX, IMPORT_LONG_SIDE_PX)).toBe(
      false
    );
  });
});
