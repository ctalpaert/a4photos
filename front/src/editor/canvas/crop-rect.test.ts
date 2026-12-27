import { describe, expect, it } from "vitest";

import { applyCropRect, fullImageFrame, itemBounds } from "../geometry";
import { buildProjectFile } from "../project-schema";
import type { PhotoItem, Rect } from "../types";
import {
  CROP_HANDLES,
  cropDimBands,
  cropHandleCursor,
  cropHandlePoint,
  cropPatch,
  itemCropRect,
  moveCropRect,
  resizeCropRect,
  sameRect
} from "./crop-rect";

const ASSET = { width: 1600, height: 1200 };
/** A whole image shown 160 x 120 mm, centred on the item centre. */
const IMAGE: Rect = { x: -80, y: -60, width: 160, height: 120 };
const RECT: Rect = { x: -40, y: -30, width: 80, height: 60 };
const MIN = 5;

function photo(overrides: Partial<PhotoItem> = {}): PhotoItem {
  return {
    id: "photo",
    type: "photo",
    assetId: "asset",
    x: 100,
    y: 100,
    width: 80,
    height: 60,
    rotation: 0,
    crop: { x: 400, y: 300, width: 800, height: 600 },
    ...overrides
  };
}

describe("itemCropRect", () => {
  it("is the item frame, centred on the origin", () => {
    expect(itemCropRect(photo())).toEqual(RECT);
  });

  it("applied unchanged, keeps the crop and the frame of the item", () => {
    const item = photo({ rotation: 25 });
    const result = applyCropRect(item, ASSET, itemCropRect(item));
    expect(result.x).toBeCloseTo(item.x, 9);
    expect(result.y).toBeCloseTo(item.y, 9);
    expect(result.width).toBeCloseTo(item.width, 9);
    expect(result.height).toBeCloseTo(item.height, 9);
    expect(result.crop.x).toBeCloseTo(item.crop.x, 9);
    expect(result.crop.y).toBeCloseTo(item.crop.y, 9);
    expect(result.crop.width).toBeCloseTo(item.crop.width, 9);
    expect(result.crop.height).toBeCloseTo(item.crop.height, 9);
  });

  it("lies inside the full image frame", () => {
    const item = photo();
    const image = fullImageFrame(item, ASSET);
    const rect = itemCropRect(item);
    expect(image).toEqual(IMAGE);
    expect(rect.x).toBeGreaterThanOrEqual(image.x);
    expect(rect.y).toBeGreaterThanOrEqual(image.y);
    expect(rect.x + rect.width).toBeLessThanOrEqual(image.x + image.width);
    expect(rect.y + rect.height).toBeLessThanOrEqual(image.y + image.height);
  });
});

describe("sameRect", () => {
  it("compares the four fields", () => {
    expect(sameRect(RECT, { ...RECT })).toBe(true);
    expect(sameRect(RECT, { ...RECT, width: 80.001 })).toBe(false);
    expect(sameRect(RECT, { ...RECT, y: -29 })).toBe(false);
  });
});

describe("cropHandleCursor", () => {
  it("points along the move of the handle on an upright photo", () => {
    expect(cropHandleCursor("top", 0)).toBe("ns-resize");
    expect(cropHandleCursor("bottom", 0)).toBe("ns-resize");
    expect(cropHandleCursor("left", 0)).toBe("ew-resize");
    expect(cropHandleCursor("right", 0)).toBe("ew-resize");
    expect(cropHandleCursor("top-left", 0)).toBe("nwse-resize");
    expect(cropHandleCursor("bottom-right", 0)).toBe("nwse-resize");
    expect(cropHandleCursor("top-right", 0)).toBe("nesw-resize");
    expect(cropHandleCursor("bottom-left", 0)).toBe("nesw-resize");
  });

  it("turns with the photo", () => {
    expect(cropHandleCursor("top", 90)).toBe("ew-resize");
    expect(cropHandleCursor("top-left", 90)).toBe("nesw-resize");
    expect(cropHandleCursor("top", 45)).toBe("nesw-resize");
    expect(cropHandleCursor("top", 20)).toBe("ns-resize");
    expect(cropHandleCursor("top", 30)).toBe("nesw-resize");
    expect(cropHandleCursor("left", 359.5)).toBe("ew-resize");
    expect(cropHandleCursor("top", -90)).toBe("ew-resize");
  });
});

describe("cropHandlePoint", () => {
  it("places the corner handles on the corners", () => {
    expect(cropHandlePoint(RECT, "top-left")).toEqual({ x: -40, y: -30 });
    expect(cropHandlePoint(RECT, "top-right")).toEqual({ x: 40, y: -30 });
    expect(cropHandlePoint(RECT, "bottom-right")).toEqual({ x: 40, y: 30 });
    expect(cropHandlePoint(RECT, "bottom-left")).toEqual({ x: -40, y: 30 });
  });

  it("places the side handles in the middle of the sides", () => {
    expect(cropHandlePoint(RECT, "top")).toEqual({ x: 0, y: -30 });
    expect(cropHandlePoint(RECT, "right")).toEqual({ x: 40, y: 0 });
    expect(cropHandlePoint(RECT, "bottom")).toEqual({ x: 0, y: 30 });
    expect(cropHandlePoint(RECT, "left")).toEqual({ x: -40, y: 0 });
  });
});

describe("resizeCropRect", () => {
  it("moves only the edges of a corner handle", () => {
    expect(
      resizeCropRect(RECT, "top-left", { x: -50, y: -20 }, IMAGE, MIN)
    ).toEqual({ x: -50, y: -20, width: 90, height: 50 });
    expect(
      resizeCropRect(RECT, "bottom-right", { x: 60, y: 45 }, IMAGE, MIN)
    ).toEqual({ x: -40, y: -30, width: 100, height: 75 });
  });

  it("moves a single edge for a side handle and ignores the other axis", () => {
    expect(
      resizeCropRect(RECT, "right", { x: 10, y: 999 }, IMAGE, MIN)
    ).toEqual({ x: -40, y: -30, width: 50, height: 60 });
    expect(resizeCropRect(RECT, "top", { x: 999, y: -45 }, IMAGE, MIN)).toEqual(
      {
        x: -40,
        y: -45,
        width: 80,
        height: 75
      }
    );
  });

  it("keeps the edges inside the image", () => {
    expect(
      resizeCropRect(RECT, "top-left", { x: -500, y: -500 }, IMAGE, MIN)
    ).toEqual({ x: -80, y: -60, width: 120, height: 90 });
    expect(
      resizeCropRect(RECT, "bottom-right", { x: 500, y: 500 }, IMAGE, MIN)
    ).toEqual({ x: -40, y: -30, width: 120, height: 90 });
  });

  it("stops at the minimum side instead of crossing the opposite edge", () => {
    expect(resizeCropRect(RECT, "left", { x: 100, y: 0 }, IMAGE, MIN)).toEqual({
      x: 35,
      y: -30,
      width: 5,
      height: 60
    });
    expect(
      resizeCropRect(RECT, "bottom", { x: 0, y: -100 }, IMAGE, MIN)
    ).toEqual({ x: -40, y: -30, width: 80, height: 5 });
  });

  it("accepts an image smaller than the minimum side", () => {
    const tiny: Rect = { x: -1, y: -1, width: 2, height: 2 };
    expect(
      resizeCropRect(tiny, "bottom-right", { x: -5, y: -5 }, tiny, MIN)
    ).toEqual(tiny);
  });

  it.each(CROP_HANDLES)(
    "leaves the rectangle unchanged when the %s handle does not move",
    handle => {
      const point = cropHandlePoint(RECT, handle);
      expect(resizeCropRect(RECT, handle, point, IMAGE, MIN)).toEqual(RECT);
    }
  );
});

describe("moveCropRect", () => {
  it("moves the rectangle without resizing it", () => {
    expect(moveCropRect(RECT, { x: -60, y: -10 }, IMAGE)).toEqual({
      x: -60,
      y: -10,
      width: 80,
      height: 60
    });
  });

  it("keeps the rectangle inside the image", () => {
    expect(moveCropRect(RECT, { x: -500, y: -500 }, IMAGE)).toEqual({
      x: -80,
      y: -60,
      width: 80,
      height: 60
    });
    expect(moveCropRect(RECT, { x: 500, y: 500 }, IMAGE)).toEqual({
      x: 0,
      y: 0,
      width: 80,
      height: 60
    });
  });
});

describe("cropDimBands", () => {
  const area = (rect: Rect): number => rect.width * rect.height;

  it("covers the image except the crop rectangle, without overlap", () => {
    const bands = cropDimBands(IMAGE, RECT);
    expect(bands).toHaveLength(4);
    const covered = bands.reduce((sum, band) => sum + area(band), 0);
    expect(covered).toBeCloseTo(area(IMAGE) - area(RECT), 9);
    for (const band of bands) {
      expect(band.x).toBeGreaterThanOrEqual(IMAGE.x);
      expect(band.y).toBeGreaterThanOrEqual(IMAGE.y);
      expect(band.x + band.width).toBeLessThanOrEqual(IMAGE.x + IMAGE.width);
      expect(band.y + band.height).toBeLessThanOrEqual(IMAGE.y + IMAGE.height);
    }
  });

  it("returns empty bands when the crop rectangle is the whole image", () => {
    for (const band of cropDimBands(IMAGE, IMAGE)) {
      expect(area(band)).toBe(0);
    }
  });

  it("never returns a negative size", () => {
    const outside: Rect = {
      x: -80.0000001,
      y: -60,
      width: 160.0000002,
      height: 120
    };
    for (const band of cropDimBands(IMAGE, outside)) {
      expect(band.width).toBeGreaterThanOrEqual(0);
      expect(band.height).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("cropPatch", () => {
  /** The 1600 x 1200 sample photo as it is added: 126 x 94.5 mm, uncropped. */
  function sample(overrides: Partial<PhotoItem> = {}): PhotoItem {
    return photo({
      x: 105,
      y: 148.5,
      width: 126,
      height: 94.5,
      crop: { x: 0, y: 0, width: 1600, height: 1200 },
      ...overrides
    });
  }

  it("is the plain crop when the new centre is on the page", () => {
    const item = sample();
    const rect: Rect = { x: -63, y: -47.25, width: 31.5, height: 94.5 };
    expect(cropPatch(item, ASSET, rect, "portrait")).toEqual(
      applyCropRect(item, ASSET, rect)
    );
  });

  it("keeps the centre on the page when the window is in a part off the page", () => {
    // Dragged left until its centre is on the page edge: it spans -63..63.
    const item = sample({ x: 0 });
    // The 50 mm strip that is entirely off the page: -63..-13.
    const rect: Rect = { x: -63, y: -47.25, width: 50, height: 94.5 };
    const patch = cropPatch(item, ASSET, rect, "portrait");

    expect(applyCropRect(item, ASSET, rect).x).toBeCloseTo(-38, 9);
    expect(patch.x).toBe(0);
    expect(patch.y).toBe(148.5);
    expect(patch.width).toBeCloseTo(50, 9);
    expect(patch.crop?.width).toBeCloseTo((50 / 126) * 1600, 6);
    // Half of the item is on the page again, where it can be grabbed.
    const bounds = itemBounds({ ...item, ...patch });
    expect(bounds.x + bounds.width).toBeCloseTo(25, 9);
  });

  it("clamps the centre of a cropped photo moved to the right edge", () => {
    // Left quarter of the image, dragged to the right edge: the rest of the
    // image hangs over the grey area, where a second crop can pick it.
    const item = sample({
      x: 205,
      width: 31.5,
      crop: { x: 0, y: 0, width: 400, height: 1200 }
    });
    const frame = fullImageFrame(item, ASSET);
    const rect: Rect = {
      x: frame.x + frame.width - 31.5,
      y: frame.y,
      width: 31.5,
      height: 94.5
    };
    expect(applyCropRect(item, ASSET, rect).x).toBeCloseTo(299.5, 9);

    const patch = cropPatch(item, ASSET, rect, "portrait");
    expect(patch.x).toBe(210);
    expect(patch.crop?.x).toBeCloseTo(1200, 6);
  });

  it("clamps along both axes for a rotated item on a landscape page", () => {
    const item = sample({ x: 290, y: 205, rotation: 90 });
    const rect: Rect = { x: 30, y: -47.25, width: 33, height: 40 };
    const plain = applyCropRect(item, ASSET, rect);
    const patch = cropPatch(item, ASSET, rect, "landscape");

    expect(plain.x).toBeGreaterThan(297);
    expect(plain.y).toBeGreaterThan(210);
    expect(patch).toMatchObject({ x: 297, y: 210 });
    expect(patch.crop).toEqual(plain.crop);
  });
});

describe("a crop undone by dragging its handle back out", () => {
  // A 4000 x 3000 photo as it is added to a portrait page: 126 x 94.5 mm.
  const asset = { width: 4000, height: 3000 };
  const whole: PhotoItem = {
    id: "photo",
    type: "photo",
    assetId: "asset",
    x: 105,
    y: 148.5,
    width: 126,
    height: 94.5,
    rotation: 0,
    crop: { x: 0, y: 0, width: 4000, height: 3000 }
  };

  function drag(
    item: PhotoItem,
    handle: "right" | "bottom-right",
    to: { x: number; y: number }
  ): PhotoItem {
    const image = fullImageFrame(item, asset);
    const rect = resizeCropRect(itemCropRect(item), handle, to, image, MIN);
    return { ...item, ...cropPatch(item, asset, rect, "portrait") };
  }

  it("never leaves a crop that starts before the image, and the document can be written", () => {
    let checked = 0;
    for (let step = 0; step < 1200; step++) {
      // The right edge is brought in, to a place that changes by 0.05 mm.
      const inwards = -62.95 + step * 0.05;
      const cropped = drag(whole, "right", { x: inwards, y: 0 });
      // Then dragged back out, past the edge of the image.
      const undone = drag(cropped, "bottom-right", { x: 500, y: 500 });

      expect(undone.crop.x).toBeGreaterThanOrEqual(0);
      expect(undone.crop.y).toBeGreaterThanOrEqual(0);
      expect(undone.crop.x + undone.crop.width).toBeLessThanOrEqual(4000.01);
      expect(() =>
        buildProjectFile({
          pages: [{ id: "page", orientation: "portrait", items: [undone] }],
          currentPageIndex: 0,
          assets: [
            {
              id: "asset",
              type: "image/jpeg",
              ...asset,
              name: "a.jpg",
              source: "device"
            }
          ]
        })
      ).not.toThrow();
      checked++;
    }
    expect(checked).toBe(1200);
  });
});
