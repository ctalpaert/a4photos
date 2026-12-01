import { describe, expect, it } from "vitest";

import { pageSize } from "../geometry";
import type { Size } from "../types";
import { WHEEL_LINE_PX, WHEEL_MAX_STEP_PX, WHEEL_ZOOM_RATE } from "./constants";
import {
  clampScale,
  clampViewport,
  clientToStage,
  FIT_TOLERANCE,
  fitViewport,
  isFitScale,
  pageRectToStage,
  pageToStage,
  panBy,
  pinchViewport,
  resolveViewport,
  revealRect,
  stageRectToPage,
  stageToPage,
  viewportToZoom,
  wheelPanDelta,
  wheelZoomFactor,
  zoomAt,
  zoomLimits
} from "./viewport";
import type { PageAlign, ViewFrame, Viewport } from "./viewport";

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

describe("clientToStage", () => {
  it("subtracts the corner of the stage", () => {
    expect(clientToStage({ x: 300, y: 120 }, { x: 280, y: 50 })).toEqual({
      x: 20,
      y: 70
    });
  });

  it("round-trips with the page coordinates", () => {
    const viewport = { scale: 3.7, x: -120.5, y: 16 };
    const stageOrigin = { x: 280, y: 50.5 };
    const point = { x: 123.4, y: 56.7 };
    const onStage = pageToStage(point, viewport);
    const client = {
      x: onStage.x + stageOrigin.x,
      y: onStage.y + stageOrigin.y
    };
    const back = stageToPage(clientToStage(client, stageOrigin), viewport);
    expect(back.x).toBeCloseTo(point.x, 9);
    expect(back.y).toBeCloseTo(point.y, 9);
  });
});

const PADDING = 16;
const MAX_SCALE = 8;

function frameOf(
  container: Size,
  overrides: Partial<ViewFrame> = {}
): ViewFrame {
  return {
    container,
    page: PORTRAIT,
    padding: PADDING,
    align: "centre",
    maxScale: MAX_SCALE,
    ...overrides
  };
}

function fitOf(frame: ViewFrame): Viewport {
  return fitViewport(frame.container, frame.page, frame.padding, frame.align);
}

/** A window wider than tall: the page is limited by the height, scale 2. */
const DESKTOP = frameOf({ width: 1200, height: 626 });
/** A phone held upright: the page is limited by the width, free height under it. */
const PHONE = frameOf({ width: 360, height: 590 }, { align: "top" });

/** Sizes whose fit scale is not a round number, to catch rounding. */
const CONTAINERS: Size[] = [
  { width: 1200, height: 626 },
  { width: 360, height: 590 },
  { width: 733, height: 511 },
  { width: 411, height: 731 },
  { width: 1366, height: 697 },
  { width: 1086, height: 713 },
  { width: 0, height: 0 }
];
const ALIGNMENTS: PageAlign[] = ["centre", "top"];

function everyFrame(): ViewFrame[] {
  return CONTAINERS.flatMap(container =>
    ALIGNMENTS.flatMap(align =>
      [PORTRAIT, LANDSCAPE].map(page => frameOf(container, { align, page }))
    )
  );
}

describe("zoomLimits", () => {
  it("starts at the scale that shows the whole page", () => {
    expect(zoomLimits(DESKTOP).min).toBe(fitOf(DESKTOP).scale);
    expect(zoomLimits(DESKTOP).min).toBeCloseTo(2, 9);
    const landscape = frameOf(
      { width: 626, height: 1200 },
      { page: LANDSCAPE }
    );
    expect(zoomLimits(landscape).min).toBe(fitOf(landscape).scale);
    expect(zoomLimits(landscape).min).toBeCloseTo(2, 9);
  });

  it("does so for a container without a size", () => {
    const unsized = frameOf({ width: 0, height: 0 });
    const limits = zoomLimits(unsized);
    expect(limits.min).toBe(fitOf(unsized).scale);
    expect(limits.min).toBeGreaterThan(0);
  });

  it("ends at the largest scale of the frame", () => {
    expect(zoomLimits(DESKTOP).max).toBe(MAX_SCALE);
    expect(zoomLimits(PHONE).max).toBe(MAX_SCALE);
  });

  it("leaves no zoom when the whole page is already shown above it", () => {
    const limits = zoomLimits(frameOf(DESKTOP.container, { maxScale: 1 }));
    expect(limits.max).toBe(limits.min);
    expect(limits.min).toBeCloseTo(2, 9);
  });
});

describe("clampScale", () => {
  const limits = { min: 2, max: 8 };

  it("keeps a scale inside the limits", () => {
    expect(clampScale(2, limits)).toBe(2);
    expect(clampScale(5.5, limits)).toBe(5.5);
    expect(clampScale(8, limits)).toBe(8);
  });

  it("brings a scale outside back to the nearest limit", () => {
    expect(clampScale(0.1, limits)).toBe(2);
    expect(clampScale(80, limits)).toBe(8);
  });
});

describe("isFitScale", () => {
  const limits = { min: 2, max: 8 };

  it("is true at the smallest scale and under it", () => {
    expect(isFitScale(2, limits)).toBe(true);
    expect(isFitScale(1, limits)).toBe(true);
  });

  it("is true a hair above it, within the tolerance", () => {
    expect(isFitScale(2 * (1 + FIT_TOLERANCE / 2), limits)).toBe(true);
  });

  it("is false beyond the tolerance", () => {
    expect(isFitScale(2 * (1 + 2 * FIT_TOLERANCE), limits)).toBe(false);
    expect(isFitScale(8, limits)).toBe(false);
  });
});

describe("clampViewport", () => {
  it("returns exactly the fitted view at the fit scale", () => {
    for (const frame of everyFrame()) {
      const fit = fitOf(frame);
      expect(clampViewport(fit, frame)).toEqual(fit);
    }
  });

  it("pins a page that fits, whatever offset is asked for", () => {
    for (const frame of everyFrame()) {
      // The unsized container has no room: nothing fits in it.
      if (frame.container.width === 0) continue;
      const fit = fitOf(frame);
      expect(
        clampViewport({ scale: fit.scale, x: -5000, y: 9000 }, frame)
      ).toEqual(fit);
    }
  });

  it("pins the axis that still fits when the other overflows", () => {
    // 10% above fit on the phone: the width overflows, the height does not.
    const scale = fitOf(PHONE).scale * 1.1;
    const height = PORTRAIT.height * scale;
    expect(height).toBeLessThan(PHONE.container.height - 2 * PADDING);

    const top = clampViewport({ scale, x: 0, y: -300 }, PHONE);
    expect(top.y).toBe(PADDING);
    expect(top.x).toBe(0);

    const centred = clampViewport(
      { scale, x: 0, y: -300 },
      { ...PHONE, align: "centre" }
    );
    expect(centred.y).toBeCloseTo((PHONE.container.height - height) / 2, 9);
  });

  it("centres across a page that fits in the width", () => {
    // Scale 3 on the desktop: 630 px wide in 1200, 891 px high in 626.
    const clamped = clampViewport({ scale: 3, x: -700, y: -100 }, DESKTOP);
    expect(clamped.x).toBeCloseTo((1200 - 630) / 2, 9);
    expect(clamped.y).toBe(-100);
  });

  it("stops an overflowing page at the padding, at both ends", () => {
    const scale = 6;
    const width = PORTRAIT.width * scale;
    const height = PORTRAIT.height * scale;
    const { container } = DESKTOP;

    const pulled = clampViewport({ scale, x: 5000, y: 5000 }, DESKTOP);
    expect(pulled).toEqual({ scale, x: PADDING, y: PADDING });

    const pushed = clampViewport({ scale, x: -50000, y: -50000 }, DESKTOP);
    expect(pushed.x).toBeCloseTo(container.width - PADDING - width, 9);
    expect(pushed.y).toBeCloseTo(container.height - PADDING - height, 9);
    // The far edges of the page are then at the padding from the far edges
    // of the canvas.
    expect(pushed.x + width).toBeCloseTo(container.width - PADDING, 9);
    expect(pushed.y + height).toBeCloseTo(container.height - PADDING, 9);
  });

  it("leaves an offset inside the bounds as it is", () => {
    const viewport = { scale: 6, x: -30, y: -500 };
    expect(clampViewport(viewport, DESKTOP)).toEqual(viewport);
  });

  it("is the same for both alignments once the page overflows in height", () => {
    const viewport = { scale: 6, x: -30, y: -500 };
    expect(clampViewport(viewport, { ...DESKTOP, align: "top" })).toEqual(
      clampViewport(viewport, DESKTOP)
    );
  });

  it("is continuous where the page starts to overflow in height", () => {
    const available = PHONE.container.height - 2 * PADDING;
    for (const align of ALIGNMENTS) {
      const frame: ViewFrame = { ...PHONE, align };
      // Just under the height of the padded canvas, exactly it, then over
      // it by more and more: the page never leaves the padding by more
      // than it overflows.
      for (const overflow of [-1e-7, 0, 1e-9, 1e-7, 1e-3, 0.5, 10]) {
        const scale = (available + overflow) / PORTRAIT.height;
        for (const y of [PADDING, 1000, -1000]) {
          const clamped = clampViewport({ scale, x: 0, y }, frame);
          expect(Math.abs(clamped.y - PADDING)).toBeLessThanOrEqual(
            Math.abs(overflow) + 1e-9
          );
        }
      }
    }
  });

  it("never changes the scale", () => {
    expect(clampViewport({ scale: 0.01, x: 0, y: 0 }, DESKTOP).scale).toBe(
      0.01
    );
    expect(clampViewport({ scale: 99, x: 0, y: 0 }, DESKTOP).scale).toBe(99);
  });

  describe("with a reserve at the bottom", () => {
    const RESERVE = 60;
    const reserved = (frame: ViewFrame): ViewFrame => ({
      ...frame,
      reserveBottom: RESERVE
    });

    it("leaves the fitted view, and a page that fits, where they are", () => {
      for (const frame of everyFrame()) {
        const fit = fitOf(frame);
        expect(clampViewport(fit, reserved(frame))).toEqual(fit);
        expect(resolveViewport(null, reserved(frame))).toEqual(fit);
        expect(zoomLimits(reserved(frame))).toEqual(zoomLimits(frame));
        if (frame.container.width === 0) continue;
        expect(
          clampViewport(
            { scale: fit.scale, x: -5000, y: -9000 },
            reserved(frame)
          )
        ).toEqual(fit);
      }
    });

    it("lets the bottom of an overflowing page come up by the reserve", () => {
      const scale = 6;
      const width = PORTRAIT.width * scale;
      const height = PORTRAIT.height * scale;
      const { container } = DESKTOP;

      const pushed = clampViewport(
        { scale, x: -50000, y: -50000 },
        reserved(DESKTOP)
      );
      expect(pushed.y + height).toBeCloseTo(
        container.height - PADDING - RESERVE,
        9
      );
      // Across, and at the top, nothing changes.
      expect(pushed.x + width).toBeCloseTo(container.width - PADDING, 9);
      expect(
        clampViewport({ scale, x: 5000, y: 5000 }, reserved(DESKTOP))
      ).toEqual({ scale, x: PADDING, y: PADDING });
    });

    it("leaves an offset inside the bounds as it is", () => {
      const viewport = { scale: 6, x: -30, y: -500 };
      expect(clampViewport(viewport, reserved(DESKTOP))).toEqual(viewport);
    });

    it("opens up with the overflow: no jump where the page starts to overflow", () => {
      const available = PHONE.container.height - 2 * PADDING;
      for (const align of ALIGNMENTS) {
        const frame = reserved({ ...PHONE, align });
        for (const overflow of [-1e-7, 0, 1e-9, 1e-7, 1e-3, 0.5, 10, 59]) {
          const scale = (available + overflow) / PORTRAIT.height;
          for (const y of [PADDING, 1000, -1000]) {
            const clamped = clampViewport({ scale, x: 0, y }, frame);
            // The page leaves the padding by what it overflows, and by as
            // much again of the reserve at most.
            expect(Math.abs(clamped.y - PADDING)).toBeLessThanOrEqual(
              2 * Math.abs(overflow) + 1e-9
            );
          }
        }
        // From an overflow of the reserve on, all of it is there.
        const scale = (available + RESERVE + 40) / PORTRAIT.height;
        const pushed = clampViewport({ scale, x: 0, y: -1000 }, frame);
        expect(pushed.y + PORTRAIT.height * scale).toBeCloseTo(
          PHONE.container.height - PADDING - RESERVE,
          9
        );
      }
    });

    it("ignores a negative reserve", () => {
      const frame: ViewFrame = { ...DESKTOP, reserveBottom: -40 };
      const viewport = { scale: 6, x: -30, y: -50000 };
      expect(clampViewport(viewport, frame)).toEqual(
        clampViewport(viewport, DESKTOP)
      );
    });

    it("gives back the view it bounded, in the same frame", () => {
      const frame = reserved(DESKTOP);
      const lifted = clampViewport({ scale: 6, x: -30, y: -50000 }, frame);
      const back = resolveViewport(viewportToZoom(lifted), frame);
      expect(back.scale).toBe(6);
      expect(back.x).toBeCloseTo(lifted.x, 9);
      expect(back.y).toBeCloseTo(lifted.y, 9);
    });
  });
});

describe("zoomAt", () => {
  const viewport = { scale: 2, x: 390, y: 16 };
  const anchor = { x: 700, y: 300 };

  it("keeps the page point under the anchor", () => {
    const before = stageToPage(anchor, viewport);
    for (const scale of [2.5, 7.3, 0.4]) {
      const zoomed = zoomAt(viewport, anchor, scale);
      expect(zoomed.scale).toBe(scale);
      const after = stageToPage(anchor, zoomed);
      expect(after.x).toBeCloseTo(before.x, 9);
      expect(after.y).toBeCloseTo(before.y, 9);
    }
  });

  it("moves every other point away from the anchor when zooming in", () => {
    const zoomed = zoomAt(viewport, anchor, 4);
    // The page origin was left of and above the anchor: twice as far now.
    expect(zoomed.x).toBeCloseTo(700 - (700 - 390) * 2, 9);
    expect(zoomed.y).toBeCloseTo(300 - (300 - 16) * 2, 9);
  });

  it("is the identity at the same scale", () => {
    expect(zoomAt(viewport, anchor, viewport.scale)).toBe(viewport);
    const awkward = { scale: 328 / 210, x: 16.3, y: 0.1 };
    expect(zoomAt(awkward, { x: 0.7, y: 123.456 }, awkward.scale)).toBe(
      awkward
    );
  });

  it("round-trips in and out", () => {
    const back = zoomAt(zoomAt(viewport, anchor, 7.3), anchor, viewport.scale);
    expect(back.scale).toBe(viewport.scale);
    expect(back.x).toBeCloseTo(viewport.x, 9);
    expect(back.y).toBeCloseTo(viewport.y, 9);
  });
});

describe("panBy", () => {
  it("adds the move and keeps the scale", () => {
    expect(panBy({ scale: 3, x: 10, y: -20 }, { x: -4, y: 7.5 })).toEqual({
      scale: 3,
      x: 6,
      y: -12.5
    });
  });

  it("does not change the viewport it is given", () => {
    const viewport = { scale: 3, x: 10, y: -20 };
    panBy(viewport, { x: 5, y: 5 });
    expect(viewport).toEqual({ scale: 3, x: 10, y: -20 });
  });
});

describe("pinchViewport", () => {
  const origin = { scale: 3, x: -50, y: -200 };
  const limits = { min: 2, max: 8 };
  const startA = { x: 100, y: 300 };
  const startB = { x: 200, y: 300 };
  const startMiddle = { x: 150, y: 300 };

  it("doubles the scale when the fingers are twice as far apart", () => {
    const pinched = pinchViewport(
      origin,
      startA,
      startB,
      { x: 50, y: 300 },
      { x: 250, y: 300 },
      limits
    );
    expect(pinched.scale).toBeCloseTo(6, 9);
  });

  it("follows the distance, not the direction, of the fingers", () => {
    // Same distance, fingers now one above the other.
    const pinched = pinchViewport(
      origin,
      startA,
      startB,
      { x: 150, y: 250 },
      { x: 150, y: 350 },
      limits
    );
    expect(pinched.scale).toBeCloseTo(3, 9);
  });

  it("keeps between the fingers the page point that was between them", () => {
    const a = { x: 30, y: 420 };
    const b = { x: 260, y: 180 };
    const pinched = pinchViewport(origin, startA, startB, a, b, limits);
    const before = stageToPage(startMiddle, origin);
    const after = stageToPage({ x: 145, y: 300 }, pinched);
    expect(after.x).toBeCloseTo(before.x, 9);
    expect(after.y).toBeCloseTo(before.y, 9);
  });

  it("pans without scaling when both fingers move the same way", () => {
    const pinched = pinchViewport(
      origin,
      startA,
      startB,
      { x: 130, y: 280 },
      { x: 230, y: 280 },
      limits
    );
    expect(pinched.scale).toBeCloseTo(origin.scale, 9);
    expect(pinched.x).toBeCloseTo(origin.x + 30, 9);
    expect(pinched.y).toBeCloseTo(origin.y - 20, 9);
  });

  it("gives back the view it started on while the fingers have not moved", () => {
    const pinched = pinchViewport(
      origin,
      startA,
      startB,
      startA,
      startB,
      limits
    );
    expect(pinched.scale).toBe(origin.scale);
    expect(pinched.x).toBeCloseTo(origin.x, 9);
    expect(pinched.y).toBeCloseTo(origin.y, 9);
  });

  it("stops at the largest scale, still anchored between the fingers", () => {
    const a = { x: -900, y: 300 };
    const b = { x: 1300, y: 300 };
    const pinched = pinchViewport(origin, startA, startB, a, b, limits);
    expect(pinched.scale).toBe(8);
    const before = stageToPage(startMiddle, origin);
    const after = stageToPage({ x: 200, y: 300 }, pinched);
    expect(after.x).toBeCloseTo(before.x, 9);
    expect(after.y).toBeCloseTo(before.y, 9);
  });

  it("stops at the smallest scale, still anchored between the fingers", () => {
    const a = { x: 149, y: 310 };
    const b = { x: 151, y: 310 };
    const pinched = pinchViewport(origin, startA, startB, a, b, limits);
    expect(pinched.scale).toBe(2);
    const before = stageToPage(startMiddle, origin);
    const after = stageToPage({ x: 150, y: 310 }, pinched);
    expect(after.x).toBeCloseTo(before.x, 9);
    expect(after.y).toBeCloseTo(before.y, 9);
  });

  it("does not divide by zero for fingers that start on the same point", () => {
    const pinched = pinchViewport(
      origin,
      startA,
      startA,
      { x: 90, y: 290 },
      { x: 150, y: 330 },
      limits
    );
    // No distance to compare with: the scale is kept and the page follows
    // the middle of the fingers.
    expect(pinched.scale).toBe(origin.scale);
    expect(pinched.x).toBeCloseTo(origin.x + 20, 9);
    expect(pinched.y).toBeCloseTo(origin.y + 10, 9);
    expect(Number.isFinite(pinched.x)).toBe(true);
    expect(Number.isFinite(pinched.y)).toBe(true);
  });

  it("does not add up rounding: the same fingers give the same view", () => {
    const a = { x: 37.3, y: 411.9 };
    const b = { x: 263.1, y: 177.7 };
    expect(pinchViewport(origin, startA, startB, a, b, limits)).toEqual(
      pinchViewport(origin, startA, startB, a, b, limits)
    );
  });
});

describe("viewportToZoom and resolveViewport", () => {
  it("names the page point at the top-left corner of the canvas", () => {
    const zoom = viewportToZoom({ scale: 4, x: -100, y: -200 });
    expect(zoom.scale).toBe(4);
    expect(zoom.origin.x).toBeCloseTo(25, 9);
    expect(zoom.origin.y).toBeCloseTo(50, 9);
  });

  it("round-trips a viewport inside the bounds", () => {
    for (const viewport of [
      { scale: 6, x: -30, y: -500 },
      { scale: 7.3, x: -311.7, y: -1234.5 },
      { scale: 8, x: 16, y: 16 }
    ]) {
      const back = resolveViewport(viewportToZoom(viewport), DESKTOP);
      expect(back.scale).toBe(viewport.scale);
      expect(back.x).toBeCloseTo(viewport.x, 9);
      expect(back.y).toBeCloseTo(viewport.y, 9);
    }
  });

  it("is exactly the fitted view without a zoom", () => {
    for (const frame of everyFrame()) {
      expect(resolveViewport(null, frame)).toEqual(fitOf(frame));
    }
  });

  it("is exactly the fitted view for any scale at or under fit", () => {
    for (const frame of everyFrame()) {
      const fit = fitOf(frame);
      for (const scale of [
        fit.scale,
        fit.scale * (1 + FIT_TOLERANCE / 2),
        fit.scale / 2,
        1e-6
      ]) {
        expect(
          resolveViewport({ scale, origin: { x: 40, y: 70 } }, frame)
        ).toEqual(fit);
      }
    }
  });

  it("clamps a scale above the largest and keeps the top-left page point", () => {
    const origin = { x: 10, y: 20 };
    const viewport = resolveViewport({ scale: 50, origin }, DESKTOP);
    expect(viewport.scale).toBe(MAX_SCALE);
    const corner = stageToPage({ x: 0, y: 0 }, viewport);
    expect(corner.x).toBeCloseTo(origin.x, 9);
    expect(corner.y).toBeCloseTo(origin.y, 9);
  });

  it("brings a view outside the bounds back inside", () => {
    // The page origin far inside the canvas: the page would float away.
    const viewport = resolveViewport(
      { scale: 6, origin: { x: -100, y: -100 } },
      DESKTOP
    );
    expect(viewport).toEqual({ scale: 6, x: PADDING, y: PADDING });
  });
});

describe("a zoomed view when the canvas changes size", () => {
  // Scale 4 on the phone: the page overflows both ways, and the view is
  // somewhere in the middle of it.
  const zoom = { scale: 4, origin: { x: 50, y: 100 } };
  const shorter = (height: number): ViewFrame => ({
    ...PHONE,
    container: { ...PHONE.container, height }
  });

  it("does not move when a bar or the keyboard takes height at the bottom", () => {
    const before = resolveViewport(zoom, PHONE);
    expect(before).toEqual({ scale: 4, x: -200, y: -400 });
    // The format bar swapped for the page bar, then the keyboard.
    for (const height of [548, 502, 300, 120]) {
      const during = resolveViewport(zoom, shorter(height));
      expect(during).toEqual(before);
      expect(stageToPage({ x: 0, y: 0 }, during)).toEqual(zoom.origin);
    }
    expect(resolveViewport(zoom, PHONE)).toEqual(before);
  });

  it("does not move when width is taken on the right", () => {
    const before = resolveViewport(zoom, PHONE);
    const narrower: ViewFrame = {
      ...PHONE,
      container: { width: 300, height: 590 }
    };
    expect(resolveViewport(zoom, narrower)).toEqual(before);
  });

  it("does not depend on the alignment of the fitted page", () => {
    expect(resolveViewport(zoom, { ...PHONE, align: "centre" })).toEqual(
      resolveViewport(zoom, PHONE)
    );
  });

  it("comes back as it was after a canvas that had to bound it", () => {
    // The bottom of the page is at the bottom of the canvas: a taller
    // canvas has to pull the page down, to keep it covering the area.
    const atBottom = viewportToZoom(
      clampViewport({ scale: 4, x: -200, y: -50000 }, PHONE)
    );
    const before = resolveViewport(atBottom, PHONE);
    const taller = resolveViewport(atBottom, shorter(800));
    expect(taller.y).toBeGreaterThan(before.y + 200);
    expect(taller.y + PORTRAIT.height * 4).toBeCloseTo(800 - PADDING, 9);
    expect(resolveViewport(atBottom, PHONE)).toEqual(before);
  });

  it("shows the whole page in a canvas that is large enough, and zooms again in a smaller one", () => {
    const slight = { scale: 2.5, origin: { x: 20, y: 30 } };
    const zoomed = resolveViewport(slight, DESKTOP);
    expect(zoomed.scale).toBe(2.5);
    const large = frameOf({ width: 2000, height: 1000 });
    expect(resolveViewport(slight, large)).toEqual(fitOf(large));
    expect(resolveViewport(slight, DESKTOP)).toEqual(zoomed);
  });
});

describe("revealRect", () => {
  const viewport = { scale: 4, x: -200, y: -400 };
  const container = { width: 360, height: 300 };
  const MARGIN = 24;

  it("returns the viewport itself for a rectangle already shown", () => {
    const rect = { x: 100, y: 80, width: 120, height: 60 };
    expect(revealRect(viewport, rect, container, MARGIN)).toBe(viewport);
  });

  it("counts a rectangle that touches the margins as shown", () => {
    const rect = { x: MARGIN, y: MARGIN, width: 312, height: 252 };
    expect(revealRect(viewport, rect, container, MARGIN)).toBe(viewport);
  });

  it("moves by the smallest amount for a rectangle cut on the left", () => {
    const rect = { x: -30, y: 80, width: 120, height: 60 };
    expect(revealRect(viewport, rect, container, MARGIN)).toEqual({
      scale: 4,
      x: -200 + 54,
      y: -400
    });
  });

  it("moves by the smallest amount for a rectangle cut on the right", () => {
    const rect = { x: 300, y: 80, width: 120, height: 60 };
    // Its right edge, at 420, goes to 360 - 24.
    expect(revealRect(viewport, rect, container, MARGIN)).toEqual({
      scale: 4,
      x: -200 - 84,
      y: -400
    });
  });

  it("moves by the smallest amount for a rectangle cut at the top", () => {
    const rect = { x: 100, y: 10, width: 120, height: 60 };
    expect(revealRect(viewport, rect, container, MARGIN)).toEqual({
      scale: 4,
      x: -200,
      y: -400 + 14
    });
  });

  it("moves by the smallest amount for a rectangle cut at the bottom", () => {
    // Under the keyboard: its bottom edge, at 340, goes to 300 - 24.
    const rect = { x: 100, y: 280, width: 120, height: 60 };
    expect(revealRect(viewport, rect, container, MARGIN)).toEqual({
      scale: 4,
      x: -200,
      y: -400 - 64
    });
  });

  it("moves along both axes for a rectangle cut at a corner", () => {
    const rect = { x: 300, y: 280, width: 120, height: 60 };
    expect(revealRect(viewport, rect, container, MARGIN)).toEqual({
      scale: 4,
      x: -200 - 84,
      y: -400 - 64
    });
  });

  it("shows a rectangle larger than the room from the corner that is in sight", () => {
    const rect = { x: -50, y: 100, width: 400, height: 500 };
    const revealed = revealRect(viewport, rect, container, MARGIN);
    // Across, it covers the room already: what is looked at stays. Down, its
    // top is in the room and lands on the margin.
    expect(revealed).toEqual({ scale: 4, x: -200, y: -400 - 76 });
  });

  it("leaves a rectangle larger than the room that is already at its corner", () => {
    const rect = { x: MARGIN, y: MARGIN, width: 400, height: 500 };
    expect(revealRect(viewport, rect, container, MARGIN)).toBe(viewport);
  });

  it("leaves a rectangle that covers the room, whatever part of it shows", () => {
    // The end of a right-aligned line, then the middle of a long text.
    for (const rect of [
      { x: -270, y: -400, width: 606, height: 676 },
      { x: -100, y: -100, width: 600, height: 600 },
      { x: MARGIN, y: MARGIN, width: 312 + 1, height: 252 + 1 }
    ]) {
      expect(revealRect(viewport, rect, container, MARGIN)).toBe(viewport);
    }
  });

  it("does not pan the glyphs of a right-aligned text out of sight", () => {
    // A phone 375 px wide at 6 px/mm: a block 100 mm wide whose short text
    // is at its right end, from 180 to 330 px, in sight.
    const shown = { scale: 6, x: -600, y: -100 };
    const block = { x: -270, y: 200, width: 600, height: 60 };
    const phone = { width: 375, height: 670 };
    const revealed = revealRect(shown, block, phone, MARGIN);
    // The end of the block goes to the far margin, 21 px away, and the
    // glyphs with it: they are not sent 294 px to the right, off the canvas.
    expect(revealed).toEqual({ scale: 6, x: -600 + 21, y: -100 });
    expect(block.x + block.width + 21).toBe(phone.width - MARGIN);
  });

  it("fills the room with a larger rectangle that leaves part of it empty", () => {
    // Its end is in the room: it goes to the far margin, not out of sight.
    const cutAtStart = { x: -300, y: -400, width: 500, height: 500 };
    expect(revealRect(viewport, cutAtStart, container, MARGIN)).toEqual({
      scale: 4,
      // Right edge from 200 to 336, bottom edge from 100 to 276.
      x: -200 + 136,
      y: -400 + 176
    });
    // Its start is in the room: it goes to the near margin.
    const cutAtEnd = { x: 200, y: 150, width: 500, height: 500 };
    expect(revealRect(viewport, cutAtEnd, container, MARGIN)).toEqual({
      scale: 4,
      x: -200 - 176,
      y: -400 - 126
    });
  });

  it("shows from its start a larger rectangle that is out of sight", () => {
    // Off to the left and above, then off to the right and below: showing
    // it by its end would show the empty end of a left-aligned text.
    for (const rect of [
      { x: -700, y: -900, width: 500, height: 600 },
      { x: 400, y: 320, width: 500, height: 600 },
      // Ending on the near margin exactly is still out of the room.
      { x: MARGIN - 500, y: MARGIN - 600, width: 500, height: 600 }
    ]) {
      const revealed = revealRect(viewport, rect, container, MARGIN);
      expect(revealed).toEqual({
        scale: 4,
        x: -200 + MARGIN - rect.x,
        y: -400 + MARGIN - rect.y
      });
    }
  });

  describe("with a margin for each edge", () => {
    // A bar 46 px high floats 8 px from the top edge, and buttons as high
    // 8 px from the bottom edge.
    const margins = { top: 24 + 54, right: 24, bottom: 24 + 60, left: 24 };

    it("is the same as one margin when the four are equal", () => {
      const even = { top: MARGIN, right: MARGIN, bottom: MARGIN, left: MARGIN };
      for (const rect of [
        { x: 100, y: 80, width: 120, height: 60 },
        { x: -30, y: 10, width: 120, height: 60 },
        { x: 300, y: 280, width: 120, height: 60 },
        { x: -50, y: 100, width: 400, height: 500 }
      ]) {
        expect(revealRect(viewport, rect, container, even)).toEqual(
          revealRect(viewport, rect, container, MARGIN)
        );
      }
    });

    it("leaves a rectangle that is clear of what covers the edges", () => {
      const rect = { x: 100, y: 78, width: 120, height: 138 };
      expect(revealRect(viewport, rect, container, margins)).toBe(viewport);
    });

    it("brings a rectangle out from under a bar at the top", () => {
      // Shown whole with one margin of 24, but behind the bar.
      const rect = { x: 100, y: 30, width: 120, height: 60 };
      expect(revealRect(viewport, rect, container, MARGIN)).toBe(viewport);
      expect(revealRect(viewport, rect, container, margins)).toEqual({
        scale: 4,
        x: -200,
        y: -400 + 48
      });
    });

    it("brings a rectangle out from under what floats at the bottom", () => {
      // Its bottom edge, at 270, goes to 300 - 84.
      const rect = { x: 100, y: 210, width: 120, height: 60 };
      expect(revealRect(viewport, rect, container, MARGIN)).toBe(viewport);
      expect(revealRect(viewport, rect, container, margins)).toEqual({
        scale: 4,
        x: -200,
        y: -400 - 54
      });
    });

    it("counts as larger than the room what does not fit between the margins", () => {
      // 150 px high in a room of 300 - 78 - 84 = 138: it covers the room.
      const rect = { x: 100, y: 70, width: 120, height: 150 };
      expect(revealRect(viewport, rect, container, margins)).toBe(viewport);
      // Its top is in the room: it lands on the top margin.
      const lower = { x: 100, y: 120, width: 120, height: 150 };
      expect(revealRect(viewport, lower, container, margins)).toEqual({
        scale: 4,
        x: -200,
        y: -400 - 42
      });
    });
  });
});

describe("wheelZoomFactor", () => {
  const PIXEL = 0;
  const LINE = 1;
  const PAGE = 2;

  it("zooms in when the wheel turns away, out when it turns back", () => {
    expect(wheelZoomFactor(-10, PIXEL)).toBeGreaterThan(1);
    expect(wheelZoomFactor(10, PIXEL)).toBeLessThan(1);
    expect(wheelZoomFactor(0, PIXEL)).toBe(1);
  });

  it("follows small movements exponentially", () => {
    expect(wheelZoomFactor(-5, PIXEL)).toBeCloseTo(
      Math.exp(5 * WHEEL_ZOOM_RATE),
      12
    );
    // Two events of 5 px zoom as much as one of 10 px.
    expect(wheelZoomFactor(-5, PIXEL) ** 2).toBeCloseTo(
      wheelZoomFactor(-10, PIXEL),
      12
    );
  });

  it("undoes itself: as far back as forth gives the scale back", () => {
    expect(
      wheelZoomFactor(-17, PIXEL) * wheelZoomFactor(17, PIXEL)
    ).toBeCloseTo(1, 12);
  });

  it("caps one notch of a mouse wheel", () => {
    const cap = Math.exp(WHEEL_MAX_STEP_PX * WHEEL_ZOOM_RATE);
    expect(cap).toBeCloseTo(Math.exp(0.3), 12);
    expect(wheelZoomFactor(-100, PIXEL)).toBeCloseTo(cap, 12);
    expect(wheelZoomFactor(-10000, PIXEL)).toBeCloseTo(cap, 12);
    expect(wheelZoomFactor(100, PIXEL)).toBeCloseTo(1 / cap, 12);
  });

  it("counts a line as its height in pixels", () => {
    expect(wheelZoomFactor(-1, LINE)).toBeCloseTo(
      wheelZoomFactor(-WHEEL_LINE_PX, PIXEL),
      12
    );
    // Three lines are more than the cap.
    expect(wheelZoomFactor(-3, LINE)).toBeCloseTo(
      wheelZoomFactor(-100, PIXEL),
      12
    );
  });

  it("counts a page as the largest step", () => {
    expect(wheelZoomFactor(-1, PAGE)).toBeCloseTo(
      wheelZoomFactor(-100, PIXEL),
      12
    );
    expect(wheelZoomFactor(1, PAGE)).toBeCloseTo(
      wheelZoomFactor(100, PIXEL),
      12
    );
  });
});

describe("wheelPanDelta", () => {
  const container = { width: 800, height: 600 };
  const wheel = { deltaX: 0, deltaY: 0, deltaMode: 0, shiftKey: false };

  it("moves the page against the wheel, like a scrolled document", () => {
    const delta = wheelPanDelta(
      { ...wheel, deltaX: 10, deltaY: 40 },
      container
    );
    expect(delta.x).toBe(-10);
    expect(delta.y).toBe(-40);
    const back = wheelPanDelta({ ...wheel, deltaY: -40 }, container);
    expect(back.x).toBeCloseTo(0, 12);
    expect(back.y).toBe(40);
  });

  it("counts lines and pages in pixels", () => {
    const lines = wheelPanDelta(
      { ...wheel, deltaX: 1, deltaY: 3, deltaMode: 1 },
      container
    );
    expect(lines.x).toBe(-WHEEL_LINE_PX);
    expect(lines.y).toBe(-3 * WHEEL_LINE_PX);
    const pages = wheelPanDelta(
      { ...wheel, deltaX: 1, deltaY: -1, deltaMode: 2 },
      container
    );
    expect(pages.x).toBe(-800);
    expect(pages.y).toBe(600);
  });

  it("pans across with Shift when only the vertical wheel turns", () => {
    const delta = wheelPanDelta(
      { ...wheel, deltaY: 40, shiftKey: true },
      container
    );
    expect(delta).toEqual({ x: -40, y: 0 });
    const lines = wheelPanDelta(
      { ...wheel, deltaY: 2, deltaMode: 1, shiftKey: true },
      container
    );
    expect(lines).toEqual({ x: -2 * WHEEL_LINE_PX, y: 0 });
    const pages = wheelPanDelta(
      { ...wheel, deltaY: 1, deltaMode: 2, shiftKey: true },
      container
    );
    expect(pages).toEqual({ x: -800, y: 0 });
  });

  it("leaves a wheel the browser already turned sideways as it is", () => {
    const delta = wheelPanDelta(
      { ...wheel, deltaX: 40, shiftKey: true },
      container
    );
    expect(delta.x).toBe(-40);
    expect(delta.y).toBeCloseTo(0, 12);
  });
});
