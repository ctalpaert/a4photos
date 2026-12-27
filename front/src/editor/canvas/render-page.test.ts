import { describe, expect, it } from "vitest";

import { pageSize } from "../geometry";
import { renderRegion } from "./render-page";
import { fitViewport } from "./viewport";
import type { Viewport } from "./viewport";

const PORTRAIT = pageSize("portrait");
const LANDSCAPE = pageSize("landscape");

/** Pixels per millimetre: a screen preview, 150, 300 and 600 dpi, and odd ones. */
const PIXEL_RATIOS = [1, 2, 150 / 25.4, 300 / 25.4, 600 / 25.4, 3.7, 0.333];

/** Zoomed on the bottom-right corner of the page, at an awkward scale. */
const ZOOMED: Viewport = { scale: 7.3, x: -311.7, y: -1234.5 };

const VIEWPORTS: Viewport[] = [
  fitViewport({ width: 1200, height: 626 }, PORTRAIT, 16),
  fitViewport({ width: 360, height: 590 }, PORTRAIT, 16, "top"),
  fitViewport({ width: 733, height: 511 }, PORTRAIT, 16),
  // A canvas that is not laid out yet.
  fitViewport({ width: 0, height: 0 }, PORTRAIT, 16),
  ZOOMED,
  { scale: 8, x: -1304, y: -1766 },
  { scale: 328 / 210, x: 16, y: 16 },
  { scale: 10 / 3, x: -0.1, y: -700.7 }
];

describe("renderRegion", () => {
  it("makes Konva allocate exactly the size of the rendered page", () => {
    for (const page of [PORTRAIT, LANDSCAPE]) {
      for (const viewport of VIEWPORTS) {
        for (const pixelRatio of PIXEL_RATIOS) {
          const region = renderRegion(page, viewport, pixelRatio);
          // Konva floors the product to size its bitmap.
          expect(Math.floor(region.width * region.pixelRatio)).toBe(
            Math.round(page.width * pixelRatio)
          );
          expect(Math.floor(region.height * region.pixelRatio)).toBe(
            Math.round(page.height * pixelRatio)
          );
        }
      }
    }
  });

  it("starts at the corner of the page on the stage", () => {
    for (const viewport of VIEWPORTS) {
      const region = renderRegion(PORTRAIT, viewport, 3.7);
      expect(region.x).toBe(viewport.x);
      expect(region.y).toBe(viewport.y);
    }
  });

  it("gives an output size that does not depend on the viewport", () => {
    for (const page of [PORTRAIT, LANDSCAPE]) {
      for (const pixelRatio of PIXEL_RATIOS) {
        for (const viewport of VIEWPORTS) {
          const region = renderRegion(page, viewport, pixelRatio);
          expect(region.outputWidth).toBe(Math.round(page.width * pixelRatio));
          expect(region.outputHeight).toBe(
            Math.round(page.height * pixelRatio)
          );
        }
      }
    }
  });

  it("renders an A4 page at 300 dpi as 2480 by 3508 pixels", () => {
    const region = renderRegion(PORTRAIT, ZOOMED, 300 / 25.4);
    expect(region.outputWidth).toBe(2480);
    expect(region.outputHeight).toBe(3508);
  });

  it("draws the page at the asked number of pixels per millimetre", () => {
    for (const viewport of VIEWPORTS) {
      const region = renderRegion(PORTRAIT, viewport, 3.7);
      // Output pixels per screen pixel, times screen pixels per millimetre.
      expect(region.pixelRatio * viewport.scale).toBeCloseTo(3.7, 9);
    }
  });

  it("covers the page and at most one output pixel more", () => {
    for (const viewport of VIEWPORTS) {
      for (const pixelRatio of PIXEL_RATIOS) {
        const region = renderRegion(PORTRAIT, viewport, pixelRatio);
        const width = PORTRAIT.width * viewport.scale;
        const height = PORTRAIT.height * viewport.scale;
        const pixel = viewport.scale / pixelRatio;
        expect(region.width).toBeGreaterThanOrEqual(width);
        expect(region.width).toBeLessThanOrEqual(width + pixel + 1e-9);
        expect(region.height).toBeGreaterThanOrEqual(height);
        expect(region.height).toBeLessThanOrEqual(height + pixel + 1e-9);
      }
    }
  });
});
