import { describe, expect, it } from "vitest";

import { pageSize } from "../geometry";
import {
  fitViewport,
  pageRectToStage,
  pageToStage,
  stageRectToPage,
  stageToPage
} from "./viewport";

const PORTRAIT = pageSize("portrait");
const LANDSCAPE = pageSize("landscape");

describe("fitViewport", () => {
  it("fits the page height in a wide container and centres it", () => {
    const viewport = fitViewport({ width: 1200, height: 626 }, PORTRAIT, 16);
    expect(viewport.scale).toBeCloseTo(2, 9);
    expect(viewport.y).toBeCloseTo(16, 9);
    expect(viewport.x).toBeCloseTo((1200 - 420) / 2, 9);
  });

  it("fits the page width in a narrow container and centres it", () => {
    const viewport = fitViewport({ width: 242, height: 900 }, PORTRAIT, 16);
    expect(viewport.scale).toBeCloseTo(1, 9);
    expect(viewport.x).toBeCloseTo(16, 9);
    expect(viewport.y).toBeCloseTo((900 - 297) / 2, 9);
  });

  it("uses the landscape size for a landscape page", () => {
    const viewport = fitViewport({ width: 626, height: 1200 }, LANDSCAPE, 16);
    expect(viewport.scale).toBeCloseTo(2, 9);
    expect(viewport.x).toBeCloseTo(16, 9);
    expect(viewport.y).toBeCloseTo((1200 - 420) / 2, 9);
  });

  it("keeps the padding free on every side", () => {
    const container = { width: 733, height: 511 };
    const viewport = fitViewport(container, PORTRAIT, 16);
    const right = viewport.x + PORTRAIT.width * viewport.scale;
    const bottom = viewport.y + PORTRAIT.height * viewport.scale;
    expect(viewport.x).toBeGreaterThanOrEqual(16 - 1e-9);
    expect(viewport.y).toBeGreaterThanOrEqual(16 - 1e-9);
    expect(right).toBeLessThanOrEqual(container.width - 16 + 1e-9);
    expect(bottom).toBeLessThanOrEqual(container.height - 16 + 1e-9);
  });

  it("aligns the page to the top on request, still centred across", () => {
    const viewport = fitViewport(
      { width: 242, height: 900 },
      PORTRAIT,
      16,
      "top"
    );
    expect(viewport.scale).toBeCloseTo(1, 9);
    expect(viewport.x).toBeCloseTo(16, 9);
    expect(viewport.y).toBe(16);
  });

  it("does not move a top-aligned page when free height is taken away", () => {
    // A phone: the page is limited by the width, and a bar docked at the
    // bottom of the work area takes 88 px of the space left under it.
    const before = fitViewport(
      { width: 360, height: 590 },
      PORTRAIT,
      16,
      "top"
    );
    const after = fitViewport({ width: 360, height: 502 }, PORTRAIT, 16, "top");
    expect(after).toEqual(before);

    // Centred, the same change moves the page under the pointer.
    const centred = fitViewport({ width: 360, height: 590 }, PORTRAIT, 16);
    expect(
      fitViewport({ width: 360, height: 502 }, PORTRAIT, 16).y
    ).toBeCloseTo(centred.y - 44, 9);
  });

  it("is the same as centred when the page fills the height", () => {
    const container = { width: 1200, height: 626 };
    expect(fitViewport(container, PORTRAIT, 16, "top")).toEqual(
      fitViewport(container, PORTRAIT, 16)
    );
  });

  it("keeps a positive scale for a container without a size", () => {
    const viewport = fitViewport({ width: 0, height: 0 }, PORTRAIT, 16);
    expect(viewport.scale).toBeGreaterThan(0);
    expect(Number.isFinite(viewport.x)).toBe(true);
    expect(Number.isFinite(viewport.y)).toBe(true);
  });
});

describe("page and stage coordinates", () => {
  const viewport = { scale: 2.5, x: 40, y: 16 };

  it("maps the page origin to the viewport offset", () => {
    expect(pageToStage({ x: 0, y: 0 }, viewport)).toEqual({ x: 40, y: 16 });
  });

  it("scales millimetres to pixels", () => {
    expect(pageToStage({ x: 10, y: 20 }, viewport)).toEqual({ x: 65, y: 66 });
  });

  it("round-trips a point", () => {
    const point = { x: 123.4, y: 56.7 };
    const back = stageToPage(pageToStage(point, viewport), viewport);
    expect(back.x).toBeCloseTo(point.x, 9);
    expect(back.y).toBeCloseTo(point.y, 9);
  });

  it("converts rectangles both ways", () => {
    const rect = { x: 10, y: 20, width: 30, height: 40 };
    const onStage = pageRectToStage(rect, viewport);
    expect(onStage).toEqual({ x: 65, y: 66, width: 75, height: 100 });
    const back = stageRectToPage(onStage, viewport);
    expect(back.x).toBeCloseTo(rect.x, 9);
    expect(back.y).toBeCloseTo(rect.y, 9);
    expect(back.width).toBeCloseTo(rect.width, 9);
    expect(back.height).toBeCloseTo(rect.height, 9);
  });
});
