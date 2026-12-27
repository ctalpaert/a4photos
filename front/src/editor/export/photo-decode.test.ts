import { describe, expect, it, vi } from "vitest";

import { EXPORT_PIXELS_PER_MM } from "../constants";
import type { Rect, Size } from "../types";
import {
  cropInDecoded,
  decodePhotoRegion,
  photoDecodePlan,
  PhotoSizeMismatch
} from "./photo-decode";
import type { PhotoDecodePlan } from "./photo-decode";

const PHOTO: Size = { width: 4032, height: 3024 };
const WHOLE: Rect = { x: 0, y: 0, ...PHOTO };

describe("photoDecodePlan", () => {
  it("asks for what the frame needs at 300 dpi", () => {
    // 100 mm at 300 dpi are 1181 pixels.
    const plan = photoDecodePlan(
      { crop: WHOLE, width: 100, height: 75 },
      PHOTO,
      EXPORT_PIXELS_PER_MM
    );
    expect(plan).toEqual({
      region: { x: 0, y: 0, width: 4032, height: 3024 },
      size: { width: 1181, height: 886 }
    });
  });

  it("never asks for more pixels than the source has", () => {
    // Across the page, a 4032 pixel photo is below 300 dpi.
    const plan = photoDecodePlan(
      { crop: WHOLE, width: 400, height: 300 },
      PHOTO,
      EXPORT_PIXELS_PER_MM
    );
    expect(plan.size).toEqual(PHOTO);

    const cropped = photoDecodePlan(
      {
        crop: { x: 1000, y: 1000, width: 200, height: 100 },
        width: 200,
        height: 100
      },
      PHOTO,
      EXPORT_PIXELS_PER_MM
    );
    expect(cropped.region).toEqual({
      x: 1000,
      y: 1000,
      width: 200,
      height: 100
    });
    expect(cropped.size).toEqual({ width: 200, height: 100 });
  });

  it("sizes a crop by its own pixels, not by those of the whole photo", () => {
    // Half the photo in a 50 mm frame: 591 pixels for 2016.
    const plan = photoDecodePlan(
      {
        crop: { x: 2016, y: 0, width: 2016, height: 3024 },
        width: 50,
        height: 75
      },
      PHOTO,
      EXPORT_PIXELS_PER_MM
    );
    expect(plan.region).toEqual({ x: 2016, y: 0, width: 2016, height: 3024 });
    expect(plan.size).toEqual({ width: 591, height: 886 });
  });

  it("grows a crop that is not on whole pixels outwards", () => {
    const plan = photoDecodePlan(
      {
        crop: { x: 10.4, y: 20.6, width: 100.2, height: 50.1 },
        width: 400,
        height: 200
      },
      PHOTO,
      EXPORT_PIXELS_PER_MM
    );
    // From 10.4 to 110.6 and from 20.6 to 70.7.
    expect(plan.region).toEqual({ x: 10, y: 20, width: 101, height: 51 });
    expect(plan.size).toEqual({ width: 101, height: 51 });
  });

  it("keeps the region inside the source", () => {
    const plan = photoDecodePlan(
      {
        crop: { x: -5.5, y: 3000.2, width: 4050, height: 100 },
        width: 100,
        height: 2.5
      },
      PHOTO,
      EXPORT_PIXELS_PER_MM
    );
    expect(plan.region).toEqual({ x: 0, y: 3000, width: 4032, height: 24 });
  });

  it("always has a pixel to decode and a pixel to give", () => {
    const outside = photoDecodePlan(
      {
        crop: { x: 5000, y: -300, width: 100, height: 100 },
        width: 10,
        height: 10
      },
      PHOTO,
      EXPORT_PIXELS_PER_MM
    );
    expect(outside.region).toEqual({ x: 4031, y: 0, width: 1, height: 1 });
    expect(outside.size).toEqual({ width: 1, height: 1 });

    const empty = photoDecodePlan(
      { crop: { x: 10, y: 10, width: 0, height: 0 }, width: 10, height: 10 },
      PHOTO,
      EXPORT_PIXELS_PER_MM
    );
    expect(empty.region).toEqual({ x: 10, y: 10, width: 1, height: 1 });
    expect(empty.size).toEqual({ width: 1, height: 1 });

    const tiny = photoDecodePlan(
      { crop: WHOLE, width: 0.01, height: 0.0075 },
      PHOTO,
      EXPORT_PIXELS_PER_MM
    );
    expect(tiny.size).toEqual({ width: 1, height: 1 });
  });

  it("follows the resolution asked for", () => {
    const plan = photoDecodePlan(
      { crop: WHOLE, width: 100, height: 75 },
      PHOTO,
      150 / 25.4
    );
    expect(plan.size).toEqual({ width: 591, height: 443 });
  });
});

describe("cropInDecoded", () => {
  const crop: Rect = { x: 1010.4, y: 520.6, width: 1000.2, height: 750.1 };
  const plan: PhotoDecodePlan = {
    region: { x: 1010, y: 520, width: 1001, height: 751 },
    size: { width: 500, height: 375 }
  };

  it("gives the crop in the pixels of the bitmap asked for", () => {
    const inside = cropInDecoded(crop, plan, plan.size);
    expect(inside.x).toBeCloseTo((0.4 * 500) / 1001, 9);
    expect(inside.y).toBeCloseTo((0.6 * 375) / 751, 9);
    expect(inside.width).toBeCloseTo((1000.2 * 500) / 1001, 9);
    expect(inside.height).toBeCloseTo((750.1 * 375) / 751, 9);
  });

  it("only moves the crop when the bitmap came back at the size of the region", () => {
    // A web view that ignored the size it was asked for.
    const inside = cropInDecoded(crop, plan, { width: 1001, height: 751 });
    expect(inside.x).toBeCloseTo(0.4, 9);
    expect(inside.y).toBeCloseTo(0.6, 9);
    expect(inside.width).toBeCloseTo(1000.2, 9);
    expect(inside.height).toBeCloseTo(750.1, 9);
  });

  it("is the whole bitmap for a crop that is the whole region", () => {
    const whole = photoDecodePlan(
      { crop: WHOLE, width: 100, height: 75 },
      PHOTO,
      EXPORT_PIXELS_PER_MM
    );
    expect(cropInDecoded(WHOLE, whole, whole.size)).toEqual({
      x: 0,
      y: 0,
      ...whole.size
    });
  });

  it("goes back to the source pixels with the factors of the bitmap", () => {
    for (const decoded of [plan.size, { width: 1001, height: 751 }]) {
      const inside = cropInDecoded(crop, plan, decoded);
      const factorX = plan.region.width / decoded.width;
      const factorY = plan.region.height / decoded.height;
      expect(plan.region.x + inside.x * factorX).toBeCloseTo(crop.x, 9);
      expect(plan.region.y + inside.y * factorY).toBeCloseTo(crop.y, 9);
      expect(inside.width * factorX).toBeCloseTo(crop.width, 9);
      expect(inside.height * factorY).toBeCloseTo(crop.height, 9);
    }
  });
});

describe("decodePhotoRegion", () => {
  function bitmap(
    size: Size
  ): ImageBitmap & { close: ReturnType<typeof vi.fn> } {
    return { ...size, close: vi.fn() } as unknown as ImageBitmap & {
      close: ReturnType<typeof vi.fn>;
    };
  }

  const blob = new Blob(["photo"]);
  const plan: PhotoDecodePlan = {
    region: { x: 100, y: 50, width: 2000, height: 1500 },
    size: { width: 1000, height: 750 }
  };

  it("cuts and reduces the full decode, and closes it", async () => {
    const full = bitmap(PHOTO);
    const reduced = bitmap(plan.size);
    const decodeFull = vi.fn(async () => full);
    const cropAndScale = vi.fn(async () => {
      // Still open while it is read from.
      expect(full.close).not.toHaveBeenCalled();
      return reduced;
    });

    const result = await decodePhotoRegion(blob, PHOTO, plan, {
      decodeFull,
      cropAndScale
    });

    expect(result).toBe(reduced);
    expect(decodeFull).toHaveBeenCalledExactlyOnceWith(blob);
    expect(cropAndScale).toHaveBeenCalledExactlyOnceWith(
      full,
      plan.region,
      plan.size
    );
    expect(full.close).toHaveBeenCalledTimes(1);
    expect(reduced.close).not.toHaveBeenCalled();
  });

  it("gives the full decode itself for a whole image at its own size", async () => {
    const full = bitmap(PHOTO);
    const cropAndScale = vi.fn();
    const result = await decodePhotoRegion(
      blob,
      PHOTO,
      { region: WHOLE, size: PHOTO },
      { decodeFull: async () => full, cropAndScale }
    );
    expect(result).toBe(full);
    expect(cropAndScale).not.toHaveBeenCalled();
    expect(full.close).not.toHaveBeenCalled();
  });

  it("reduces a whole image that is asked for smaller", async () => {
    const full = bitmap(PHOTO);
    const reduced = bitmap({ width: 1181, height: 886 });
    const result = await decodePhotoRegion(
      blob,
      PHOTO,
      { region: WHOLE, size: { width: 1181, height: 886 } },
      { decodeFull: async () => full, cropAndScale: async () => reduced }
    );
    expect(result).toBe(reduced);
    expect(full.close).toHaveBeenCalledTimes(1);
  });

  it("rejects a decode that is not the size recorded, and closes it", async () => {
    // A web view that would turn the photo the other way.
    const full = bitmap({ width: 3024, height: 4032 });
    const cropAndScale = vi.fn();
    await expect(
      decodePhotoRegion(blob, PHOTO, plan, {
        decodeFull: async () => full,
        cropAndScale
      })
    ).rejects.toBeInstanceOf(PhotoSizeMismatch);
    expect(cropAndScale).not.toHaveBeenCalled();
    expect(full.close).toHaveBeenCalledTimes(1);
  });

  it("closes the full decode when it cannot be reduced", async () => {
    const full = bitmap(PHOTO);
    const failure = new Error("out of memory");
    await expect(
      decodePhotoRegion(blob, PHOTO, plan, {
        decodeFull: async () => full,
        cropAndScale: async () => {
          throw failure;
        }
      })
    ).rejects.toBe(failure);
    expect(full.close).toHaveBeenCalledTimes(1);
  });

  it("rejects as the decode does", async () => {
    const failure = new Error("not an image");
    await expect(
      decodePhotoRegion(blob, PHOTO, plan, {
        decodeFull: async () => {
          throw failure;
        }
      })
    ).rejects.toBe(failure);
  });

  it("asks the web view for the region and the size, from the decoded bitmap", async () => {
    const full = bitmap(PHOTO);
    const reduced = bitmap(plan.size);
    const createImageBitmap = vi.fn(async (source: unknown) =>
      source === blob ? full : reduced
    );
    vi.stubGlobal("createImageBitmap", createImageBitmap);
    try {
      expect(await decodePhotoRegion(blob, PHOTO, plan)).toBe(reduced);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(createImageBitmap.mock.calls).toEqual([
      [blob],
      [
        full,
        100,
        50,
        2000,
        1500,
        { resizeWidth: 1000, resizeHeight: 750, resizeQuality: "high" }
      ]
    ]);
    expect(full.close).toHaveBeenCalledTimes(1);
  });
});
