import { describe, expect, it } from "vitest";

import { PHOTO_DRAG_THRESHOLD_PX } from "./constants";
import { shouldStartDrag } from "./photo-drag";

const MOUSE = PHOTO_DRAG_THRESHOLD_PX.mouse;
const TOUCH = PHOTO_DRAG_THRESHOLD_PX.touch;

describe("shouldStartDrag", () => {
  it.each(["mouse", "pen"])(
    "starts a %s drag beyond its threshold, in any direction",
    pointerType => {
      expect(shouldStartDrag(pointerType, 0, 0)).toBe(false);
      expect(shouldStartDrag(pointerType, MOUSE, 0)).toBe(false);
      expect(shouldStartDrag(pointerType, MOUSE + 1, 0)).toBe(true);
      expect(shouldStartDrag(pointerType, -(MOUSE + 1), 0)).toBe(true);
      expect(shouldStartDrag(pointerType, 0, MOUSE + 1)).toBe(true);
      expect(shouldStartDrag(pointerType, 0, -(MOUSE + 1))).toBe(true);
    }
  );

  it("measures the distance, not each axis", () => {
    const side = MOUSE / Math.SQRT2;
    expect(shouldStartDrag("mouse", side - 0.5, side - 0.5)).toBe(false);
    expect(shouldStartDrag("mouse", side + 0.5, side + 0.5)).toBe(true);
  });

  it("asks a finger for a longer move than a mouse", () => {
    expect(TOUCH).toBeGreaterThan(MOUSE);
    expect(shouldStartDrag("touch", MOUSE + 1, 0)).toBe(false);
    expect(shouldStartDrag("touch", TOUCH, 0)).toBe(false);
    expect(shouldStartDrag("touch", TOUCH + 1, 0)).toBe(true);
    expect(shouldStartDrag("touch", -(TOUCH + 1), 0)).toBe(true);
  });

  it("leaves a finger that moves mostly up or down to the scroll", () => {
    expect(shouldStartDrag("touch", 0, TOUCH + 1)).toBe(false);
    expect(shouldStartDrag("touch", 0, -(TOUCH * 4))).toBe(false);
    expect(shouldStartDrag("touch", TOUCH, TOUCH + 1)).toBe(false);
    expect(shouldStartDrag("touch", TOUCH + 1, TOUCH)).toBe(true);
    // A diagonal counts as sideways.
    expect(shouldStartDrag("touch", TOUCH, TOUCH)).toBe(true);
  });
});
