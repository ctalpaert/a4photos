import { describe, expect, it } from "vitest";

import { itemBounds, itemCorners } from "../geometry";
import type { ItemFrame, Rect } from "../types";
import {
  anchorHitRect,
  barEdgeAwayFrom,
  constrainDrag,
  isCornerAnchor,
  isUnrotated,
  quarterTurns,
  resizeFromTop,
  rotateHandleSide,
  snapResizedBox,
  snapTurnedBox
} from "./placement";

function frame(overrides: Partial<ItemFrame> = {}): ItemFrame {
  return { x: 100, y: 100, width: 40, height: 20, rotation: 0, ...overrides };
}

function expectRect(actual: Rect, expected: Rect): void {
  expect(actual.x).toBeCloseTo(expected.x, 9);
  expect(actual.y).toBeCloseTo(expected.y, 9);
  expect(actual.width).toBeCloseTo(expected.width, 9);
  expect(actual.height).toBeCloseTo(expected.height, 9);
}

describe("constrainDrag", () => {
  it("leaves a centre that is on the page untouched without the grid", () => {
    expect(
      constrainDrag(frame({ x: 101.3, y: 57.9 }), "portrait", false)
    ).toEqual({ x: 101.3, y: 57.9 });
  });

  it("keeps the centre on the page", () => {
    expect(constrainDrag(frame({ x: -12, y: 400 }), "portrait", false)).toEqual(
      { x: 0, y: 297 }
    );
    expect(
      constrainDrag(frame({ x: 250, y: 250 }), "landscape", false)
    ).toEqual({ x: 250, y: 210 });
  });

  it("snaps the nearest bounding-box edges to the grid", () => {
    // Left edge at 81.2 (nearest line 80), top edge at 91.1 (nearest line 90).
    const centre = constrainDrag(
      frame({ x: 101.2, y: 101.1 }),
      "portrait",
      true
    );
    expect(centre.x).toBeCloseTo(100, 9);
    expect(centre.y).toBeCloseTo(100, 9);
  });

  it("always lands an edge on a grid line, even from midway between two", () => {
    // Edges at 82.5 and 122.5: both exactly between two lines.
    const centre = constrainDrag(frame({ x: 102.5, y: 100 }), "portrait", true);
    expect(Math.abs(centre.x - 102.5)).toBeCloseTo(2.5, 9);
  });

  it("snaps the bounding box of a rotated item, not its frame", () => {
    // Rotated by 90 degrees, the 40 x 20 frame covers 20 x 40 on the page.
    const dragged = frame({ x: 100.8, y: 100, rotation: 90 });
    const centre = constrainDrag(dragged, "portrait", true);
    const bounds = itemBounds({ ...dragged, ...centre });
    expect(bounds.x).toBeCloseTo(90, 9);
    expect(bounds.x + bounds.width).toBeCloseTo(110, 9);
  });

  it("lets the page edge win over a grid line beyond it", () => {
    // Bottom edge at 300.5 would snap to 300, but the centre is held at 297.
    const centre = constrainDrag(
      frame({ x: 100, y: 298.5, height: 4 }),
      "portrait",
      true
    );
    expect(centre.y).toBeLessThanOrEqual(297);
  });
});

describe("resizeFromTop", () => {
  it("moves the centre down by half the growth of an unrotated frame", () => {
    expect(resizeFromTop(frame(), 30)).toEqual({ x: 100, y: 105, height: 30 });
  });

  it("moves the centre up when the frame shrinks", () => {
    expect(resizeFromTop(frame(), 10)).toEqual({ x: 100, y: 95, height: 10 });
  });

  it("returns the same centre when the height does not change", () => {
    const result = resizeFromTop(frame({ rotation: 37 }), 20);
    expect(result.x).toBeCloseTo(100, 9);
    expect(result.y).toBeCloseTo(100, 9);
  });

  it.each([0, 30, 90, 180, 270, 333])(
    "keeps the top edge in place at %d degrees",
    rotation => {
      const before = frame({ rotation });
      const after = { ...before, ...resizeFromTop(before, 55) };
      const [topLeftBefore, topRightBefore] = itemCorners(before);
      const [topLeftAfter, topRightAfter] = itemCorners(after);
      expect(topLeftAfter.x).toBeCloseTo(topLeftBefore.x, 9);
      expect(topLeftAfter.y).toBeCloseTo(topLeftBefore.y, 9);
      expect(topRightAfter.x).toBeCloseTo(topRightBefore.x, 9);
      expect(topRightAfter.y).toBeCloseTo(topRightBefore.y, 9);
    }
  );
});

describe("isUnrotated", () => {
  it("accepts zero and full turns, with rounding noise", () => {
    expect(isUnrotated(0)).toBe(true);
    expect(isUnrotated(360)).toBe(true);
    expect(isUnrotated(-0.000001)).toBe(true);
    expect(isUnrotated(359.9999)).toBe(true);
  });

  it("rejects any visible rotation, quarter turns included", () => {
    expect(isUnrotated(0.5)).toBe(false);
    expect(isUnrotated(90)).toBe(false);
    expect(isUnrotated(180)).toBe(false);
    expect(isUnrotated(-90)).toBe(false);
  });
});

describe("quarterTurns", () => {
  it("counts the quarter turns of a frame parallel to the page", () => {
    expect(quarterTurns(0)).toBe(0);
    expect(quarterTurns(90)).toBe(1);
    expect(quarterTurns(180)).toBe(2);
    expect(quarterTurns(270)).toBe(3);
    expect(quarterTurns(-90)).toBe(3);
    expect(quarterTurns(450)).toBe(1);
  });

  it("allows rounding noise, around a full turn too", () => {
    expect(quarterTurns(89.995)).toBe(1);
    expect(quarterTurns(270.004)).toBe(3);
    expect(quarterTurns(359.9999)).toBe(0);
    expect(quarterTurns(-0.000001)).toBe(0);
  });

  it("is null for any other angle", () => {
    expect(quarterTurns(37)).toBeNull();
    expect(quarterTurns(89.9)).toBeNull();
    expect(quarterTurns(180.5)).toBeNull();
    expect(quarterTurns(45)).toBeNull();
  });
});

describe("isCornerAnchor", () => {
  it("tells corner anchors from the others", () => {
    expect(isCornerAnchor("top-left")).toBe(true);
    expect(isCornerAnchor("bottom-right")).toBe(true);
    expect(isCornerAnchor("middle-left")).toBe(false);
    expect(isCornerAnchor("rotater")).toBe(false);
    expect(isCornerAnchor(null)).toBe(false);
  });
});

describe("snapResizedBox", () => {
  const box: Rect = { x: 20, y: 30, width: 40.8, height: 20.4 };

  it("snaps the right edge of a width-only resize", () => {
    expectRect(snapResizedBox(box, "middle-right", 5, 1.5), {
      x: 20,
      y: 30,
      width: 40,
      height: 20.4
    });
  });

  it("snaps the left edge of a width-only resize and keeps the right edge", () => {
    const moved: Rect = { x: 19.2, y: 30, width: 40, height: 20 };
    expectRect(snapResizedBox(moved, "middle-left", 5, 1.5), {
      x: 20,
      y: 30,
      width: 39.2,
      height: 20
    });
  });

  it("keeps the aspect ratio and the opposite corner for a corner anchor", () => {
    expectRect(snapResizedBox(box, "bottom-right", 5, 1.5), {
      x: 20,
      y: 30,
      width: 40,
      height: 20
    });
    // Dragging the top-left corner: the bottom-right corner (60, 50) stays.
    const moved: Rect = { x: 19, y: 29.5, width: 41, height: 20.5 };
    expectRect(snapResizedBox(moved, "top-left", 5, 1.5), {
      x: 20,
      y: 30,
      width: 40,
      height: 20
    });
  });

  it("falls back to the horizontal edge when the vertical one is too far", () => {
    // Right edge at 62.5 (2.5 mm from a line), bottom edge at 50.9.
    const moved: Rect = { x: 20, y: 30, width: 42.5, height: 20.9 };
    const snapped = snapResizedBox(moved, "bottom-right", 5, 1.5);
    expect(snapped.y + snapped.height).toBeCloseTo(50, 9);
    expect(snapped.width / snapped.height).toBeCloseTo(42.5 / 20.9, 9);
    expect(snapped.x).toBe(20);
    expect(snapped.y).toBe(30);
  });

  it("does not move an edge that is already on a line to snap the other", () => {
    const moved: Rect = { x: 20, y: 30, width: 40, height: 20.7 };
    expect(snapResizedBox(moved, "bottom-right", 5, 1.5)).toEqual(moved);
  });

  it("returns the box unchanged when no moved edge is near a line", () => {
    const moved: Rect = { x: 20, y: 30, width: 42.5, height: 22.5 };
    expect(snapResizedBox(moved, "bottom-right", 5, 1.5)).toEqual(moved);
    expect(snapResizedBox(moved, "middle-right", 5, 1.5)).toEqual(moved);
  });

  it("ignores an anchor that moves no edge", () => {
    expect(snapResizedBox(box, "rotater", 5, 1.5)).toBe(box);
  });

  it("leaves a box whose moved edge is already on a line as it is", () => {
    expect(snapResizedBox(box, "top-center", 5, 1.5)).toBe(box);
  });

  it("snaps the edge of a height-only resize and changes the height only", () => {
    expectRect(snapResizedBox(box, "bottom-center", 5, 1.5), {
      x: 20,
      y: 30,
      width: 40.8,
      height: 20
    });
    // The bottom edge (50) stays; the top edge goes from 29.3 to 30.
    const moved: Rect = { x: 20, y: 29.3, width: 40.8, height: 20.7 };
    expectRect(snapResizedBox(moved, "top-center", 5, 1.5), {
      x: 20,
      y: 30,
      width: 40.8,
      height: 20
    });
  });

  it("never collapses the box", () => {
    // The right edge at 20.5 would snap to 20, left of the fixed left edge.
    const thin: Rect = { x: 20.2, y: 30, width: 0.3, height: 10 };
    expect(snapResizedBox(thin, "middle-right", 5, 1.5)).toBe(thin);
  });
});

describe("snapTurnedBox", () => {
  /** Corners on the page of a transformer box turned by quarter turns. */
  function cornersOf(turned: Rect, turns: number): Rect {
    return itemBounds({
      ...rotatedCentre(turned, turns),
      width: turned.width,
      height: turned.height,
      rotation: turns * 90
    });
  }

  /** Centre of a box anchored on its (turned) top-left corner. */
  function rotatedCentre(
    turned: Rect,
    turns: number
  ): { x: number; y: number } {
    const [first, , third] = itemCorners({
      x: 0,
      y: 0,
      width: turned.width,
      height: turned.height,
      rotation: turns * 90
    });
    // The first corner is the anchored one: the centre follows from it.
    return {
      x: turned.x - first.x + (first.x + third.x) / 2,
      y: turned.y - first.y + (first.y + third.y) / 2
    };
  }

  it("is snapResizedBox for a frame that is not turned", () => {
    const box: Rect = { x: 20, y: 30, width: 40.8, height: 20.4 };
    for (const anchor of ["bottom-right", "top-left", "middle-right"]) {
      expect(snapTurnedBox(box, anchor, 0, 5, 1.5)).toEqual(
        snapResizedBox(box, anchor, 5, 1.5)
      );
    }
  });

  it("returns the very box when nothing snaps", () => {
    // Turned once it covers x 42.5..62.5 and y 30..72.5: the left and bottom
    // edges that the anchor moves are both midway between two lines.
    const box: Rect = { x: 62.5, y: 30, width: 42.5, height: 20 };
    for (const turns of [0, 1, 2, 3]) {
      expect(snapTurnedBox(box, "rotater", turns, 5, 1.5)).toBe(box);
    }
    expect(snapTurnedBox(box, "bottom-right", 1, 5, 1.5)).toBe(box);
  });

  it("snaps the page edge a corner anchor moves after a quarter turn", () => {
    // A 40.8 x 20.4 frame turned by 90 degrees around its corner (60, 30)
    // covers x 39.6..60 and y 30..70.8 on the page. Its bottom-right anchor
    // is the bottom-left corner on the page: the left edge goes to 40.
    const turned: Rect = { x: 60, y: 30, width: 40.8, height: 20.4 };
    expectRect(cornersOf(turned, 1), {
      x: 39.6,
      y: 30,
      width: 20.4,
      height: 40.8
    });

    const snapped = snapTurnedBox(turned, "bottom-right", 1, 5, 1.5);
    expectRect(snapped, { x: 60, y: 30, width: 40, height: 20 });
    expectRect(cornersOf(snapped, 1), { x: 40, y: 30, width: 20, height: 40 });
  });

  it("snaps the horizontal page edge that a side anchor moves at 90 degrees", () => {
    // The right side of the frame is the bottom edge on the page: 70.8 -> 70.
    const turned: Rect = { x: 60, y: 30, width: 40.8, height: 20.4 };
    const snapped = snapTurnedBox(turned, "middle-right", 1, 5, 1.5);
    expectRect(snapped, { x: 60, y: 30, width: 40, height: 20.4 });
    expectRect(cornersOf(snapped, 1), {
      x: 39.6,
      y: 30,
      width: 20.4,
      height: 40
    });
  });

  it("keeps the opposite corner on the page at 180 degrees", () => {
    // Anchored on (60, 50), the frame covers x 19.2..60 and y 29.6..50. Its
    // bottom-right anchor is the top-left corner on the page.
    const turned: Rect = { x: 60, y: 50, width: 40.8, height: 20.4 };
    const snapped = snapTurnedBox(turned, "bottom-right", 2, 5, 1.5);
    expectRect(snapped, { x: 60, y: 50, width: 40, height: 20 });
    expectRect(cornersOf(snapped, 2), { x: 20, y: 30, width: 40, height: 20 });
  });

  it("moves the anchored corner with a left anchor at 180 degrees", () => {
    // The left side of the frame is the right edge on the page: 60.7 -> 60.
    const turned: Rect = { x: 60.7, y: 50, width: 40.7, height: 20 };
    const snapped = snapTurnedBox(turned, "middle-left", 2, 5, 1.5);
    expectRect(snapped, { x: 60, y: 50, width: 40, height: 20 });
    expectRect(cornersOf(snapped, 2), { x: 20, y: 30, width: 40, height: 20 });
  });

  it("snaps at 270 degrees, where the right of the frame points up", () => {
    // Anchored on (20, 70), the frame covers x 20..40.4 and y 29.2..70.
    const turned: Rect = { x: 20, y: 70, width: 40.8, height: 20.4 };
    expectRect(cornersOf(turned, 3), {
      x: 20,
      y: 29.2,
      width: 20.4,
      height: 40.8
    });

    // Side anchor: the top edge on the page goes from 29.2 to 30.
    const side = snapTurnedBox(turned, "middle-right", 3, 5, 1.5);
    expectRect(side, { x: 20, y: 70, width: 40, height: 20.4 });
    // Corner anchor: the right edge on the page is preferred, 40.4 -> 40.
    const corner = snapTurnedBox(turned, "bottom-right", 3, 5, 1.5);
    expectRect(corner, { x: 20, y: 70, width: 40, height: 20 });
    expectRect(cornersOf(corner, 3), { x: 20, y: 30, width: 20, height: 40 });
  });

  it("always leaves a moved edge of the page on a grid line", () => {
    const anchors = ["top-left", "top-right", "bottom-left", "bottom-right"];
    for (const turns of [0, 1, 2, 3]) {
      for (const anchor of anchors) {
        const turned: Rect = { x: 101.3, y: 87.9, width: 61.7, height: 33.1 };
        const before = cornersOf(turned, turns);
        const after = cornersOf(snapTurnedBox(turned, anchor, turns), turns);
        const edges = [
          after.x,
          after.x + after.width,
          after.y,
          after.y + after.height
        ];
        const onLine = edges.filter(
          edge => Math.abs(edge / 5 - Math.round(edge / 5)) < 1e-9
        );
        expect(onLine.length).toBeGreaterThanOrEqual(1);
        // The corner opposite to the anchor did not move: two edges are kept.
        const kept = [
          Math.abs(after.x - before.x),
          Math.abs(after.x + after.width - before.x - before.width),
          Math.abs(after.y - before.y),
          Math.abs(after.y + after.height - before.y - before.height)
        ].filter(shift => shift < 1e-9);
        expect(kept.length).toBeGreaterThanOrEqual(2);
        expect(after.width / after.height).toBeCloseTo(
          before.width / before.height,
          9
        );
      }
    }
  });
});

describe("anchorHitRect", () => {
  it("reaches outwards only from a corner", () => {
    expect(anchorHitRect("top-left", 16, 14)).toEqual({
      x: -14,
      y: -14,
      width: 30,
      height: 30
    });
    expect(anchorHitRect("bottom-right", 16, 14)).toEqual({
      x: 0,
      y: 0,
      width: 30,
      height: 30
    });
    expect(anchorHitRect("top-right", 16, 14)).toEqual({
      x: 0,
      y: -14,
      width: 30,
      height: 30
    });
  });

  it("keeps the whole margin along the edge of a side handle", () => {
    expect(anchorHitRect("middle-left", 16, 14)).toEqual({
      x: -14,
      y: -14,
      width: 30,
      height: 44
    });
    expect(anchorHitRect("middle-right", 12, 4)).toEqual({
      x: 0,
      y: -4,
      width: 16,
      height: 20
    });
  });

  it("surrounds a handle that is not on the item, like the rotation one", () => {
    expect(anchorHitRect("rotater", 16, 14)).toEqual({
      x: -14,
      y: -14,
      width: 44,
      height: 44
    });
  });

  it("leaves the middle of a small item free between its corner handles", () => {
    // A 39 x 30 px photo with 16 px handles centred on its corners: each hit
    // area reaches 8 px into the item, never the 22 px that covered it.
    const size = 16;
    const inwards = [
      "top-left",
      "top-right",
      "bottom-left",
      "bottom-right"
    ].map(anchor => {
      const hit = anchorHitRect(anchor, size, 14);
      // Reach from the centre of the handle towards the inside of the item.
      const right = hit.x + hit.width - size / 2;
      const left = -hit.x + size / 2;
      const down = hit.y + hit.height - size / 2;
      const up = -hit.y + size / 2;
      return {
        x: anchor.includes("left") ? right : left,
        y: anchor.includes("top") ? down : up
      };
    });
    for (const reach of inwards) expect(reach).toEqual({ x: 8, y: 8 });
  });
});

describe("rotateHandleSide", () => {
  const stage = { width: 1366, height: 718 };

  it("keeps the handle above an item that has room there", () => {
    const item = frame({ x: 600, y: 300, width: 290, height: 218 });
    expect(rotateHandleSide(item, 40, stage, 8)).toBe(0);
  });

  it("moves the handle below an item near the top of the stage", () => {
    // Top edge at 27.5 px: the handle would be centred at -12.5 px.
    const item = frame({ x: 600, y: 136.5, width: 290, height: 218 });
    expect(rotateHandleSide(item, 40, stage, 8)).toBe(180);
    // With a mouse the handle is closer and smaller, and still cut off.
    expect(rotateHandleSide(item, 28, stage, 6)).toBe(180);
  });

  it("requires the whole handle inside, not only its centre", () => {
    const item = frame({ x: 600, y: 156, width: 290, height: 218 });
    // Centre of the handle at 7 px: inside, but the 16 px disc is cut.
    expect(rotateHandleSide(item, 40, stage, 0)).toBe(0);
    expect(rotateHandleSide(item, 40, stage, 8)).toBe(180);
  });

  it("follows the rotation of the item", () => {
    // Turned upside down near the bottom: its top side points down, out of
    // the stage; the opposite side has room.
    const item = frame({
      x: 600,
      y: 590,
      width: 290,
      height: 218,
      rotation: 180
    });
    expect(rotateHandleSide(item, 40, stage, 8)).toBe(180);
  });

  it("uses a side of the item when it has no room above or below", () => {
    const tall = frame({ x: 600, y: 359, width: 200, height: 700 });
    expect(rotateHandleSide(tall, 40, stage, 8)).toBe(90);
    const tallOnTheRight = frame({ x: 1250, y: 359, width: 200, height: 700 });
    expect(rotateHandleSide(tallOnTheRight, 40, stage, 8)).toBe(270);
  });

  it("falls back to the top when the handle fits nowhere", () => {
    const huge = frame({ x: 683, y: 359, width: 1400, height: 800 });
    expect(rotateHandleSide(huge, 40, stage, 8)).toBe(0);
  });
});

describe("barEdgeAwayFrom", () => {
  const portrait = { width: 210, height: 297 };
  const landscape = { width: 297, height: 210 };

  it("moves the bar to the bottom for an item in the upper half of the page", () => {
    // A title on the top margin, which a bar at the top would cover.
    expect(barEdgeAwayFrom({ x: 105, y: 12 }, portrait)).toBe("bottom");
    expect(barEdgeAwayFrom({ x: 20, y: 148 }, portrait)).toBe("bottom");
  });

  it("keeps the bar at the top for an item in the lower half", () => {
    expect(barEdgeAwayFrom({ x: 105, y: 280 }, portrait)).toBe("top");
    expect(barEdgeAwayFrom({ x: 20, y: 149 }, portrait)).toBe("top");
  });

  it("keeps the bar at the top for an item in the middle, where a text is added", () => {
    expect(barEdgeAwayFrom({ x: 105, y: 148.5 }, portrait)).toBe("top");
    expect(barEdgeAwayFrom({ x: 148.5, y: 105 }, landscape)).toBe("top");
  });

  it("goes by the height of the page shown", () => {
    const centre = { x: 100, y: 120 };
    expect(barEdgeAwayFrom(centre, portrait)).toBe("bottom");
    expect(barEdgeAwayFrom(centre, landscape)).toBe("top");
  });
});
