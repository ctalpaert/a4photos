import { describe, expect, it } from "vitest";

import { MIN_CROP_SIDE_MM, SNAP_TOLERANCE_MM } from "./constants";
import {
  applyCropRect,
  clampCentreToPage,
  fitWithin,
  fullImageFrame,
  isOnPage,
  itemBounds,
  itemCorners,
  mmToPt,
  normaliseRotation,
  pageSize,
  ptToMm,
  rotatePoint,
  snapDelta
} from "./geometry";
import type { ItemFrame, PhotoItem, Point, Rect } from "./types";

const ASSET = { width: 1600, height: 1200 };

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
    crop: { x: 0, y: 0, width: 1600, height: 1200 },
    ...overrides
  };
}

function expectPoint(actual: Point, expected: Point): void {
  expect(actual.x).toBeCloseTo(expected.x, 9);
  expect(actual.y).toBeCloseTo(expected.y, 9);
}

function expectRect(actual: Rect, expected: Rect): void {
  expectPoint(actual, expected);
  expect(actual.width).toBeCloseTo(expected.width, 9);
  expect(actual.height).toBeCloseTo(expected.height, 9);
}

/** Page position of the top-left corner of the whole source image. */
function imageOriginOnPage(item: PhotoItem): Point {
  const frame = fullImageFrame(item, ASSET);
  const offset = rotatePoint(frame, item.rotation);
  return { x: item.x + offset.x, y: item.y + offset.y };
}

describe("pageSize", () => {
  it("returns A4 in millimetres for both orientations", () => {
    expect(pageSize("portrait")).toEqual({ width: 210, height: 297 });
    expect(pageSize("landscape")).toEqual({ width: 297, height: 210 });
  });
});

describe("ptToMm and mmToPt", () => {
  it("converts 72 points to one inch", () => {
    expect(ptToMm(72)).toBeCloseTo(25.4, 12);
    expect(mmToPt(25.4)).toBeCloseTo(72, 12);
  });

  it("are inverse of each other", () => {
    expect(mmToPt(ptToMm(24))).toBeCloseTo(24, 12);
  });
});

describe("fitWithin", () => {
  it("is limited by the width for a wide image", () => {
    expectRect(
      { x: 0, y: 0, ...fitWithin(1600, 1200, 126, 178.2) },
      { x: 0, y: 0, width: 126, height: 94.5 }
    );
  });

  it("is limited by the height for a tall image", () => {
    expectRect(
      { x: 0, y: 0, ...fitWithin(1200, 1600, 178.2, 126) },
      { x: 0, y: 0, width: 94.5, height: 126 }
    );
  });

  it("scales small sizes up to the box and keeps the aspect ratio", () => {
    const size = fitWithin(4, 3, 100, 100);
    expect(size.width).toBeCloseTo(100, 12);
    expect(size.height).toBeCloseTo(75, 12);
  });
});

describe("normaliseRotation", () => {
  it.each([
    [0, 0],
    [90, 90],
    [360, 0],
    [450, 90],
    [725, 5],
    [-90, 270],
    [-360, 0],
    [-720, 0],
    [-365, 355]
  ])("maps %d to %d", (input, expected) => {
    expect(normaliseRotation(input)).toBe(expected);
  });

  it("keeps fractional angles", () => {
    expect(normaliseRotation(-0.5)).toBeCloseTo(359.5, 12);
  });

  it("returns an angle that is already in range bit for bit", () => {
    // ((123.33 % 360) + 360) % 360 is 123.32999999999998.
    for (const angle of [123.33, 33.33, 0.01, 359.99, 271.7]) {
      expect(normaliseRotation(angle)).toBe(angle);
    }
  });

  it("is stable when applied again, for every angle to the hundredth", () => {
    for (let hundredths = -72000; hundredths < 72000; hundredths++) {
      const once = normaliseRotation(hundredths / 100);
      if (normaliseRotation(once) !== once || once < 0 || once >= 360) {
        throw new Error(`unstable for ${hundredths / 100}: ${once}`);
      }
    }
  });

  it("never returns 360 or a negative zero", () => {
    expect(normaliseRotation(-1e-15)).toBe(0);
    expect(normaliseRotation(-0)).toBe(0);
    expect(normaliseRotation(-360)).toBe(0);
    expect(normaliseRotation(359.99999999999994)).toBe(359.99999999999994);
  });
});

describe("rotatePoint", () => {
  it("rotates clockwise with the y axis pointing down", () => {
    expectPoint(rotatePoint({ x: 1, y: 0 }, 90), { x: 0, y: 1 });
    expectPoint(rotatePoint({ x: 0, y: 1 }, 90), { x: -1, y: 0 });
    expectPoint(rotatePoint({ x: 1, y: 0 }, 180), { x: -1, y: 0 });
  });

  it("rotates around the given origin", () => {
    expectPoint(rotatePoint({ x: 12, y: 5 }, 90, { x: 10, y: 5 }), {
      x: 10,
      y: 7
    });
  });

  it("leaves the point unchanged for 0 and 360 degrees", () => {
    expectPoint(rotatePoint({ x: 3, y: 4 }, 0), { x: 3, y: 4 });
    expectPoint(rotatePoint({ x: 3, y: 4 }, 360), { x: 3, y: 4 });
  });
});

describe("itemCorners", () => {
  const frame: ItemFrame = { x: 50, y: 50, width: 40, height: 20, rotation: 0 };

  it("returns the corners clockwise from the top-left", () => {
    const corners = itemCorners(frame);
    expectPoint(corners[0], { x: 30, y: 40 });
    expectPoint(corners[1], { x: 70, y: 40 });
    expectPoint(corners[2], { x: 70, y: 60 });
    expectPoint(corners[3], { x: 30, y: 60 });
  });

  it("rotates the corners around the centre", () => {
    const corners = itemCorners({ ...frame, rotation: 90 });
    expectPoint(corners[0], { x: 60, y: 30 });
    expectPoint(corners[1], { x: 60, y: 70 });
    expectPoint(corners[2], { x: 40, y: 70 });
    expectPoint(corners[3], { x: 40, y: 30 });
  });
});

describe("itemBounds", () => {
  it("is the frame itself when unrotated", () => {
    expectRect(
      itemBounds({ x: 50, y: 50, width: 40, height: 20, rotation: 0 }),
      { x: 30, y: 40, width: 40, height: 20 }
    );
  });

  it("swaps width and height at 90 degrees", () => {
    expectRect(
      itemBounds({ x: 50, y: 50, width: 40, height: 20, rotation: 90 }),
      { x: 40, y: 30, width: 20, height: 40 }
    );
  });

  it("grows to the diagonal at 45 degrees", () => {
    const diagonal = 10 * Math.SQRT2;
    expectRect(
      itemBounds({ x: 0, y: 0, width: 10, height: 10, rotation: 45 }),
      {
        x: -diagonal / 2,
        y: -diagonal / 2,
        width: diagonal,
        height: diagonal
      }
    );
  });
});

describe("snapDelta", () => {
  it("returns zero for bounds already on the grid", () => {
    expect(snapDelta({ x: 10, y: 20, width: 30, height: 15 }, 5)).toEqual({
      dx: 0,
      dy: 0
    });
  });

  it("snaps the nearest of the two edges on each axis", () => {
    // Left edge is 2 mm from a line, right edge (24.2) only 0.8 mm.
    // Top edge (20.4) is 0.4 mm from a line, bottom edge (31.4) 1.4 mm.
    const delta = snapDelta({ x: 12, y: 20.4, width: 12.2, height: 11 }, 5);
    expect(delta.dx).toBeCloseTo(0.8, 9);
    expect(delta.dy).toBeCloseTo(-0.4, 9);
  });

  it("does not move an axis whose edges are beyond the tolerance", () => {
    const delta = snapDelta({ x: 12, y: 13, width: 10, height: 10 }, 5, 1.5);
    expect(delta).toEqual({ dx: 0, dy: 0 });
  });

  it("treats each axis independently", () => {
    const delta = snapDelta({ x: 12, y: 14.5, width: 10, height: 10 }, 5, 1.5);
    expect(delta.dx).toBe(0);
    expect(delta.dy).toBeCloseTo(0.5, 9);
  });

  it("uses the given tolerance", () => {
    const bounds = { x: 12, y: 12, width: 10, height: 10 };
    const wide = snapDelta(bounds, 5, 2.5);
    expect(wide.dx).toBeCloseTo(-2, 9);
    expect(wide.dy).toBeCloseTo(-2, 9);
    expect(snapDelta({ ...bounds, x: 10.5 }, 5, 0.25).dx).toBe(0);
  });

  it("defaults to half a step, so an edge always reaches a grid line", () => {
    expect(SNAP_TOLERANCE_MM).toBe(2.5);
    const delta = snapDelta({ x: 2.4, y: 2.6, width: 5, height: 5 }, 5);
    expect(delta.dx).toBeCloseTo(-2.4, 9);
    expect(delta.dy).toBeCloseTo(2.4, 9);
  });

  it("works left of and above the page origin", () => {
    const delta = snapDelta({ x: -6.2, y: -11, width: 3, height: 3 }, 5);
    expect(delta.dx).toBeCloseTo(1.2, 9);
    expect(delta.dy).toBeCloseTo(1, 9);
  });
});

describe("clampCentreToPage", () => {
  it("keeps a centre that is on the page", () => {
    expect(clampCentreToPage({ x: 100, y: 250 }, "portrait")).toEqual({
      x: 100,
      y: 250
    });
  });

  it("brings an outside centre back to the nearest page edge", () => {
    expect(clampCentreToPage({ x: -3, y: 300 }, "portrait")).toEqual({
      x: 0,
      y: 297
    });
    expect(clampCentreToPage({ x: 300, y: 250 }, "landscape")).toEqual({
      x: 297,
      y: 210
    });
  });
});

describe("isOnPage", () => {
  const page = pageSize("portrait");

  it("is true inside the page", () => {
    expect(isOnPage({ x: 105, y: 148.5 }, page)).toBe(true);
  });

  it("counts the corners and the edges as the page", () => {
    expect(isOnPage({ x: 0, y: 0 }, page)).toBe(true);
    expect(isOnPage({ x: 210, y: 0 }, page)).toBe(true);
    expect(isOnPage({ x: 210, y: 297 }, page)).toBe(true);
    expect(isOnPage({ x: 0, y: 297 }, page)).toBe(true);
    expect(isOnPage({ x: 105, y: 0 }, page)).toBe(true);
    expect(isOnPage({ x: 210, y: 100 }, page)).toBe(true);
    expect(isOnPage({ x: 105, y: 297 }, page)).toBe(true);
    expect(isOnPage({ x: 0, y: 100 }, page)).toBe(true);
  });

  it("is false beyond each of the four edges", () => {
    expect(isOnPage({ x: -0.01, y: 100 }, page)).toBe(false);
    expect(isOnPage({ x: 210.01, y: 100 }, page)).toBe(false);
    expect(isOnPage({ x: 105, y: -0.01 }, page)).toBe(false);
    expect(isOnPage({ x: 105, y: 297.01 }, page)).toBe(false);
  });

  it("follows the size it is given, not a fixed orientation", () => {
    const landscape = pageSize("landscape");
    expect(isOnPage({ x: 250, y: 100 }, landscape)).toBe(true);
    expect(isOnPage({ x: 250, y: 100 }, page)).toBe(false);
    expect(isOnPage({ x: 100, y: 250 }, landscape)).toBe(false);
  });
});

describe("fullImageFrame", () => {
  it("is the item frame for an uncropped photo", () => {
    expectRect(fullImageFrame(photo(), ASSET), {
      x: -40,
      y: -30,
      width: 80,
      height: 60
    });
  });

  it("extends beyond the item frame by the cropped-out parts", () => {
    const item = photo({ crop: { x: 400, y: 300, width: 800, height: 600 } });
    expectRect(fullImageFrame(item, ASSET), {
      x: -80,
      y: -60,
      width: 160,
      height: 120
    });
  });

  it("does not depend on the item position or rotation", () => {
    const item = photo({
      x: 12,
      y: 34,
      rotation: 72,
      crop: { x: 0, y: 600, width: 800, height: 600 }
    });
    expectRect(fullImageFrame(item, ASSET), {
      x: -40,
      y: -90,
      width: 160,
      height: 120
    });
  });
});

describe("applyCropRect", () => {
  it("changes nothing when the rectangle is the current frame", () => {
    const item = photo({
      rotation: 30,
      crop: { x: 400, y: 300, width: 800, height: 600 }
    });
    const result = applyCropRect(item, ASSET, {
      x: -40,
      y: -30,
      width: 80,
      height: 60
    });
    expectRect(result.crop, item.crop);
    expectRect(result, item);
  });

  it("converts the rectangle to source pixels and recentres the item", () => {
    const result = applyCropRect(photo(), ASSET, {
      x: -40,
      y: -30,
      width: 40,
      height: 60
    });
    expectRect(result.crop, { x: 0, y: 0, width: 800, height: 1200 });
    expectRect(result, { x: 80, y: 100, width: 40, height: 60 });
  });

  it("moves the centre along the rotated axes of the item", () => {
    const result = applyCropRect(photo({ rotation: 90 }), ASSET, {
      x: -40,
      y: -30,
      width: 40,
      height: 60
    });
    expectRect(result.crop, { x: 0, y: 0, width: 800, height: 1200 });
    expectRect(result, { x: 100, y: 80, width: 40, height: 60 });
  });

  it("can widen the crop of an already cropped photo", () => {
    const item = photo({ crop: { x: 400, y: 300, width: 800, height: 600 } });
    const result = applyCropRect(item, ASSET, {
      x: -80,
      y: -60,
      width: 160,
      height: 120
    });
    expectRect(result.crop, { x: 0, y: 0, width: 1600, height: 1200 });
    expectRect(result, { x: 100, y: 100, width: 160, height: 120 });
  });

  it.each([0, 30, 90, 215])(
    "leaves the image in place on the page at %d degrees",
    rotation => {
      const item = photo({
        rotation,
        crop: { x: 200, y: 100, width: 800, height: 600 }
      });
      const result = applyCropRect(item, ASSET, {
        x: -25,
        y: -10,
        width: 50,
        height: 35
      });
      expectPoint(
        imageOriginOnPage({ ...item, ...result }),
        imageOriginOnPage(item)
      );
    }
  );

  it("keeps the frame and the crop at the same aspect ratio", () => {
    const result = applyCropRect(photo(), ASSET, {
      x: -10,
      y: -20,
      width: 33,
      height: 17
    });
    expect(result.width / result.height).toBeCloseTo(
      result.crop.width / result.crop.height,
      9
    );
  });

  it("clamps the rectangle to the image", () => {
    const result = applyCropRect(photo(), ASSET, {
      x: -100,
      y: -100,
      width: 120,
      height: 300
    });
    expectRect(result.crop, { x: 0, y: 0, width: 1200, height: 1200 });
    expectRect(result, { x: 90, y: 100, width: 60, height: 60 });
  });

  it("enforces the minimum side", () => {
    const result = applyCropRect(photo(), ASSET, {
      x: 0,
      y: 0,
      width: 1,
      height: 2
    });
    expect(result.width).toBe(MIN_CROP_SIDE_MM);
    expect(result.height).toBe(MIN_CROP_SIDE_MM);
    expectRect(result.crop, { x: 800, y: 600, width: 100, height: 100 });
  });

  it("keeps a minimum-size rectangle inside the image", () => {
    const result = applyCropRect(photo(), ASSET, {
      x: 39,
      y: 500,
      width: 1,
      height: 1
    });
    expectRect(result.crop, { x: 1500, y: 1100, width: 100, height: 100 });
    expectRect(result, { x: 137.5, y: 127.5, width: 5, height: 5 });
  });

  it("never exceeds an image smaller than the minimum side", () => {
    const tiny = photo({
      width: 4,
      height: 3,
      crop: { x: 0, y: 0, width: 1600, height: 1200 }
    });
    const result = applyCropRect(tiny, ASSET, {
      x: -1,
      y: -1,
      width: 1,
      height: 1
    });
    expectRect(result.crop, { x: 0, y: 0, width: 1600, height: 1200 });
    expectRect(result, { x: 100, y: 100, width: 4, height: 3 });
  });
});
