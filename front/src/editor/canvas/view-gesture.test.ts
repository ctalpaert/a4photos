import { describe, expect, it } from "vitest";

import type { Point } from "../types";
import { DRAG_DISTANCE_PX, PINCH_TAKEOVER_MS } from "./constants";
import { touchDown, touchMove, touchUp } from "./view-gesture";
import type { GestureStep, TouchGesture } from "./view-gesture";
import { panBy, pinchViewport, stageToPage } from "./viewport";
import type { Viewport } from "./viewport";

const VIEW: Viewport = { scale: 4, x: -100, y: -50 };
const LIMITS = { min: 2, max: 8 };
const SLOP = DRAG_DISTANCE_PX.touch;
const TAKEOVER = PINCH_TAKEOVER_MS;

/** Fingers on the stage: [identifier, x, y]. */
function fingers(...entries: [number, number, number][]): Map<number, Point> {
  return new Map(entries.map(([id, x, y]) => [id, { x, y }]));
}

const IDLE: TouchGesture = { kind: "idle" };
const SPENT: TouchGesture = { kind: "spent" };
const PRESS: TouchGesture = {
  kind: "press",
  id: 1,
  start: { x: 100, y: 200 },
  time: 1000
};
const ITEM: TouchGesture = { kind: "item", id: 1, time: 1000 };
const PAN: TouchGesture = { kind: "pan", id: 1, start: { x: 100, y: 200 } };
const PINCH: TouchGesture = {
  kind: "pinch",
  a: 1,
  b: 2,
  startA: { x: 100, y: 200 },
  startB: { x: 200, y: 200 },
  origin: VIEW
};
const EVERY_STATE = [IDLE, PRESS, ITEM, PAN, PINCH, SPENT];

/** A step that changes nothing but the state, and lets the event through. */
function quiet(state: TouchGesture): GestureStep {
  return {
    state,
    block: false,
    cancelItem: false,
    viewport: null,
    ended: false
  };
}

function down(
  state: TouchGesture,
  touches: Map<number, Point>,
  id: number,
  now = 1000
): GestureStep {
  return touchDown(state, touches, id, now, VIEW, TAKEOVER);
}

function move(
  state: TouchGesture,
  touches: Map<number, Point>,
  grabbed = false,
  viewport = VIEW
): GestureStep {
  return touchMove(state, touches, grabbed, SLOP, viewport, LIMITS);
}

describe("a first finger", () => {
  it("is a press, which the canvas gets", () => {
    expect(down(IDLE, fingers([7, 100, 200]), 7, 1234)).toEqual(
      quiet({ kind: "press", id: 7, start: { x: 100, y: 200 }, time: 1234 })
    );
  });

  it("is not a press when nothing is known of the finger", () => {
    expect(down(IDLE, fingers(), 7)).toEqual(quiet(IDLE));
  });

  it("lifted where it came down is a tap: back to idle, nothing ended", () => {
    expect(touchUp(PRESS, fingers(), 1)).toEqual(quiet(IDLE));
  });
});

describe("a pressed finger that moves", () => {
  it("stays a press under the slop", () => {
    for (const [x, y] of [
      [100, 200],
      [100 + SLOP - 0.1, 200],
      [100, 200 - (SLOP - 0.1)],
      // Like the canvas, the distance is the larger of the two axes: this
      // diagonal is more than the slop away as the crow flies.
      [100 + SLOP - 1, 200 + SLOP - 1]
    ] as const) {
      for (const grabbed of [true, false]) {
        expect(move(PRESS, fingers([1, x, y]), grabbed)).toEqual(quiet(PRESS));
      }
    }
  });

  it("drags the item it grabbed once over the slop, and the canvas gets the move", () => {
    for (const [x, y] of [
      [100 + SLOP, 200],
      [100, 200 - SLOP],
      [40, 300]
    ] as const) {
      expect(move(PRESS, fingers([1, x, y]), true)).toEqual(
        quiet({ kind: "item", id: 1, time: 1000 })
      );
    }
  });

  it("pans the page once over the slop when it grabbed nothing", () => {
    const step = move(PRESS, fingers([1, 100 + SLOP, 200]));
    expect(step).toEqual({
      state: { kind: "pan", id: 1, start: { x: 100 + SLOP, y: 200 } },
      block: true,
      cancelItem: false,
      // The page does not jump by the slop.
      viewport: null,
      ended: false
    });
  });

  it("stays a press when the finger that moved is another one", () => {
    expect(move(PRESS, fingers([9, 500, 500]))).toEqual(quiet(PRESS));
  });
});

describe("a second finger", () => {
  it("turns a press into a pinch, kept from the canvas, and puts the canvas back", () => {
    const touches = fingers([1, 100, 200], [2, 180, 260]);
    expect(down(PRESS, touches, 2, 1010)).toEqual({
      state: {
        kind: "pinch",
        a: 1,
        b: 2,
        startA: { x: 100, y: 200 },
        startB: { x: 180, y: 260 },
        origin: VIEW
      },
      block: true,
      cancelItem: true,
      viewport: null,
      ended: false
    });
  });

  it("starts the pinch where the first finger is now, not where it came down", () => {
    // Moved 5 px since the press, under the slop.
    const step = down(PRESS, fingers([1, 105, 200], [2, 180, 260]), 2);
    expect(step.state).toMatchObject({
      kind: "pinch",
      startA: { x: 105, y: 200 }
    });
  });

  it("takes over an item drag that has just started, and reverts it", () => {
    const touches = fingers([1, 130, 200], [2, 180, 260]);
    for (const now of [1000, 1001, 1000 + TAKEOVER - 1]) {
      expect(down(ITEM, touches, 2, now)).toEqual({
        state: {
          kind: "pinch",
          a: 1,
          b: 2,
          startA: { x: 130, y: 200 },
          startB: { x: 180, y: 260 },
          origin: VIEW
        },
        block: true,
        cancelItem: true,
        viewport: null,
        ended: false
      });
    }
  });

  it("is ignored by an item drag that is under way", () => {
    const touches = fingers([1, 130, 200], [2, 180, 260]);
    for (const now of [1000 + TAKEOVER, 1000 + TAKEOVER + 1, 60_000]) {
      const step = down(ITEM, touches, 2, now);
      expect(step).toEqual({ ...quiet(ITEM), block: true });
      expect(step.state).toBe(ITEM);
    }
  });

  it("turns a pan into a pinch on the view as it is, with nothing to put back", () => {
    const shown = { scale: 4, x: -260, y: -90 };
    const touches = fingers([1, 140, 230], [2, 300, 400]);
    const step = touchDown(PAN, touches, 2, 5000, shown, TAKEOVER);
    expect(step).toEqual({
      state: {
        kind: "pinch",
        a: 1,
        b: 2,
        startA: { x: 140, y: 230 },
        startB: { x: 300, y: 400 },
        origin: shown
      },
      block: true,
      cancelItem: false,
      viewport: null,
      ended: false
    });
    // No jump: until a finger moves, the pinch shows the same view.
    const first = touchMove(step.state, touches, false, SLOP, shown, LIMITS);
    expect(first.viewport?.scale).toBe(shown.scale);
    expect(first.viewport?.x).toBeCloseTo(shown.x, 9);
    expect(first.viewport?.y).toBeCloseTo(shown.y, 9);
  });

  it("is blocked and changes nothing when the first finger is not known", () => {
    for (const state of [PRESS, ITEM, PAN]) {
      const step = down(state, fingers([2, 180, 260]), 2);
      expect(step).toEqual({ ...quiet(state), block: true });
    }
  });
});

describe("an item drag", () => {
  it("leaves every move to the canvas", () => {
    const step = move(ITEM, fingers([1, 300, 400]), true);
    expect(step).toEqual(quiet(ITEM));
    expect(step.state).toBe(ITEM);
  });

  it("ends with its finger, with no pan or pinch to end", () => {
    expect(touchUp(ITEM, fingers(), 1)).toEqual(quiet(IDLE));
  });

  it("goes on when an ignored finger is lifted first", () => {
    const step = touchUp(ITEM, fingers([1, 300, 400]), 2);
    expect(step).toEqual(quiet(ITEM));
    expect(step.state).toBe(ITEM);
  });

  it("is spent when its finger is lifted while an ignored one is down", () => {
    expect(touchUp(ITEM, fingers([2, 180, 260]), 1)).toEqual(quiet(SPENT));
  });
});

describe("a spent gesture", () => {
  it("ignores new fingers and keeps them from the canvas", () => {
    const step = down(SPENT, fingers([2, 180, 260], [3, 50, 50]), 3);
    expect(step).toEqual({ ...quiet(SPENT), block: true });
  });

  it("ignores moves and keeps them from the canvas", () => {
    for (const grabbed of [true, false]) {
      const step = move(SPENT, fingers([2, 400, 500]), grabbed);
      expect(step).toEqual({ ...quiet(SPENT), block: true });
    }
  });

  it("lasts until every finger is up", () => {
    expect(touchUp(SPENT, fingers([3, 50, 50]), 2)).toEqual(quiet(SPENT));
    expect(touchUp(SPENT, fingers(), 3)).toEqual(quiet(IDLE));
  });
});

describe("a pan", () => {
  it("moves the view shown by what the finger moved, kept from the canvas", () => {
    const step = move(PAN, fingers([1, 130, 180]));
    expect(step).toEqual({
      state: { kind: "pan", id: 1, start: { x: 130, y: 180 } },
      block: true,
      cancelItem: false,
      viewport: panBy(VIEW, { x: 30, y: -20 }),
      ended: false
    });
  });

  it("adds up over several moves to the whole travel of the finger", () => {
    let state: TouchGesture = PAN;
    let shown = VIEW;
    for (const [x, y] of [
      [110, 205],
      [150, 190],
      [90, 260]
    ] as const) {
      const step = move(state, fingers([1, x, y]), false, shown);
      state = step.state;
      shown = step.viewport ?? shown;
    }
    expect(shown.scale).toBe(VIEW.scale);
    expect(shown.x).toBeCloseTo(VIEW.x - 10, 9);
    expect(shown.y).toBeCloseTo(VIEW.y + 60, 9);
  });

  it("moves the page again as soon as the finger turns back from a bound", () => {
    // The finger pushes 200 px to the right, but the bounds stop the page
    // after 16: the view shown is not the one asked for.
    const pushed = move(PAN, fingers([1, 300, 200]));
    expect(pushed.viewport).toEqual(panBy(VIEW, { x: 200, y: 0 }));
    const bounded = panBy(VIEW, { x: 16, y: 0 });
    // It turns back by 10 px: the page follows by 10 px at once.
    const back = move(pushed.state, fingers([1, 290, 200]), false, bounded);
    expect(back.viewport).toEqual(panBy(bounded, { x: -10, y: 0 }));
  });

  it("asks for the same view when the finger has not moved", () => {
    const step = move(PAN, fingers([1, 100, 200]));
    expect(step.viewport).toEqual(VIEW);
    expect(step.block).toBe(true);
  });

  it("is not grabbed back by an item under the finger", () => {
    const step = move(PAN, fingers([1, 130, 180]), true);
    expect(step.state.kind).toBe("pan");
    expect(step.block).toBe(true);
  });

  it("is blocked and still when its finger is not known", () => {
    expect(move(PAN, fingers([9, 5, 5]))).toEqual({
      ...quiet(PAN),
      block: true
    });
  });

  it("ends with its finger", () => {
    expect(touchUp(PAN, fingers(), 1)).toEqual({
      ...quiet(IDLE),
      ended: true
    });
  });

  it("ends spent when other fingers are still down", () => {
    expect(touchUp(PAN, fingers([3, 50, 50]), 1)).toEqual({
      ...quiet(SPENT),
      ended: true
    });
  });

  it("goes on when another finger is lifted", () => {
    const step = touchUp(PAN, fingers([1, 100, 200]), 3);
    expect(step).toEqual(quiet(PAN));
    expect(step.state).toBe(PAN);
  });
});

describe("a pinch", () => {
  it("follows its two fingers from the view it started on", () => {
    const touches = fingers([1, 50, 200], [2, 250, 200]);
    const step = move(PINCH, touches);
    expect(step).toEqual({
      state: PINCH,
      block: true,
      cancelItem: false,
      viewport: pinchViewport(
        VIEW,
        { x: 100, y: 200 },
        { x: 200, y: 200 },
        { x: 50, y: 200 },
        { x: 250, y: 200 },
        LIMITS
      ),
      ended: false
    });
    expect(step.state).toBe(PINCH);
    expect(step.viewport?.scale).toBeCloseTo(8, 9);
  });

  it("is worked out from its start, whatever view is shown meanwhile", () => {
    const touches = fingers([1, 80, 210], [2, 230, 190]);
    const elsewhere = { scale: 2.5, x: 7, y: 9 };
    expect(move(PINCH, touches, false, elsewhere).viewport).toEqual(
      move(PINCH, touches, false, VIEW).viewport
    );
  });

  it("only moves the page by what the middle of the fingers moved while their distance does not change", () => {
    // Both fingers 40 px right and 25 px down: same distance.
    const step = move(PINCH, fingers([1, 140, 225], [2, 240, 225]));
    expect(step.viewport?.scale).toBe(VIEW.scale);
    expect(step.viewport?.x).toBeCloseTo(VIEW.x + 40, 9);
    expect(step.viewport?.y).toBeCloseTo(VIEW.y + 25, 9);

    // The fingers turn around their middle: nothing moves.
    const turned = move(PINCH, fingers([1, 150, 150], [2, 150, 250]));
    expect(turned.viewport?.scale).toBeCloseTo(VIEW.scale, 9);
    expect(turned.viewport?.x).toBeCloseTo(VIEW.x, 9);
    expect(turned.viewport?.y).toBeCloseTo(VIEW.y, 9);
  });

  it("keeps between the fingers the page point that was between them", () => {
    const step = move(PINCH, fingers([1, 60, 320], [2, 280, 140]));
    const before = stageToPage({ x: 150, y: 200 }, VIEW);
    const after = stageToPage({ x: 170, y: 230 }, step.viewport ?? VIEW);
    expect(after.x).toBeCloseTo(before.x, 9);
    expect(after.y).toBeCloseTo(before.y, 9);
  });

  it("stops at the limits of the zoom", () => {
    const wide = move(PINCH, fingers([1, -900, 200], [2, 1300, 200]));
    expect(wide.viewport?.scale).toBe(LIMITS.max);
    const tight = move(PINCH, fingers([1, 149, 200], [2, 151, 200]));
    expect(tight.viewport?.scale).toBe(LIMITS.min);
  });

  it("is blocked whatever the canvas has grabbed", () => {
    const step = move(PINCH, fingers([1, 50, 200], [2, 250, 200]), true);
    expect(step.block).toBe(true);
    expect(step.state).toBe(PINCH);
  });

  it("ignores a third finger and keeps it from the canvas", () => {
    const touches = fingers([1, 100, 200], [2, 200, 200], [3, 50, 50]);
    const step = down(PINCH, touches, 3);
    expect(step).toEqual({ ...quiet(PINCH), block: true });
    expect(step.state).toBe(PINCH);
    // Moving it changes nothing either.
    touches.set(3, { x: 400, y: 400 });
    expect(move(PINCH, touches).viewport?.scale).toBe(VIEW.scale);
  });

  it("goes on when a third finger is lifted", () => {
    const step = touchUp(PINCH, fingers([1, 100, 200], [2, 200, 200]), 3);
    expect(step).toEqual(quiet(PINCH));
    expect(step.state).toBe(PINCH);
  });

  it("is blocked and still when one of its fingers is not known", () => {
    expect(move(PINCH, fingers([1, 50, 200]))).toEqual({
      ...quiet(PINCH),
      block: true
    });
  });

  it("becomes a pan with the finger that stays, with nothing ended", () => {
    expect(touchUp(PINCH, fingers([2, 260, 210]), 1)).toEqual(
      quiet({ kind: "pan", id: 2, start: { x: 260, y: 210 } })
    );
    expect(touchUp(PINCH, fingers([1, 40, 190]), 2)).toEqual(
      quiet({ kind: "pan", id: 1, start: { x: 40, y: 190 } })
    );
  });

  it("goes on as a pan without a jump", () => {
    // The pinch left the view somewhere; the finger that stays is far from
    // where it came down.
    const shown = { scale: 6.5, x: -420, y: -333 };
    const touches = fingers([2, 260, 210]);
    const { state } = touchUp(PINCH, touches, 1);
    expect(move(state, touches, false, shown).viewport).toEqual(shown);
    touches.set(2, { x: 265, y: 200 });
    expect(move(state, touches, false, shown).viewport).toEqual(
      panBy(shown, { x: 5, y: -10 })
    );
  });

  it("ends when its last finger is up", () => {
    const pan = touchUp(PINCH, fingers([2, 260, 210]), 1);
    expect(pan.ended).toBe(false);
    expect(touchUp(pan.state, fingers(), 2)).toEqual({
      ...quiet(IDLE),
      ended: true
    });
  });

  it("ends at once when the finger that should stay is not known", () => {
    expect(touchUp(PINCH, fingers(), 1)).toEqual({
      ...quiet(IDLE),
      ended: true
    });
    expect(touchUp(PINCH, fingers([3, 50, 50]), 1)).toEqual({
      ...quiet(SPENT),
      ended: true
    });
  });

  it("is spent when its fingers are up and an ignored one is still down", () => {
    const third = [3, 50, 50] as [number, number, number];
    const pan = touchUp(PINCH, fingers([2, 260, 210], third), 1);
    expect(pan.state.kind).toBe("pan");
    const spent = touchUp(pan.state, fingers(third), 2);
    expect(spent).toEqual({ ...quiet(SPENT), ended: true });
    expect(touchUp(spent.state, fingers(), 3)).toEqual(quiet(IDLE));
  });
});

describe("with no finger down", () => {
  it("ignores moves and lifts", () => {
    expect(move(IDLE, fingers([4, 10, 10]))).toEqual(quiet(IDLE));
    expect(touchUp(IDLE, fingers(), 4)).toEqual(quiet(IDLE));
  });
});

describe("whatever the gesture", () => {
  it("never blocks the end of a touch, and never moves the view on it", () => {
    for (const state of EVERY_STATE) {
      for (const id of [1, 2, 3]) {
        for (const touches of [fingers(), fingers([2, 260, 210])]) {
          const step = touchUp(state, touches, id);
          expect(step.block).toBe(false);
          expect(step.cancelItem).toBe(false);
          expect(step.viewport).toBeNull();
        }
      }
    }
  });

  it("only puts the canvas back when a second finger starts a pinch", () => {
    const touches = fingers([1, 100, 200], [2, 200, 200], [3, 50, 50]);
    for (const state of EVERY_STATE) {
      expect(move(state, touches, true).cancelItem).toBe(false);
      expect(move(state, touches, false).cancelItem).toBe(false);
      const step = down(state, touches, 2, 1000);
      expect(step.cancelItem).toBe(
        state.kind === "press" || state.kind === "item"
      );
    }
  });

  it("blocks every finger after the first", () => {
    const touches = fingers([1, 100, 200], [2, 200, 200], [3, 50, 50]);
    for (const state of EVERY_STATE) {
      expect(down(state, touches, 3, 9999).block).toBe(state.kind !== "idle");
    }
  });

  it("only moves the view while panning or pinching", () => {
    const touches = fingers([1, 160, 260], [2, 300, 200]);
    for (const state of EVERY_STATE) {
      const moving = state.kind === "pan" || state.kind === "pinch";
      for (const grabbed of [true, false]) {
        expect(move(state, touches, grabbed).viewport !== null).toBe(moving);
      }
      expect(down(state, touches, 2).viewport).toBeNull();
    }
  });

  it("never reports an end when a finger comes down or moves", () => {
    const touches = fingers([1, 160, 260], [2, 300, 200]);
    for (const state of EVERY_STATE) {
      expect(down(state, touches, 2).ended).toBe(false);
      expect(move(state, touches, true).ended).toBe(false);
      expect(move(state, touches, false).ended).toBe(false);
    }
  });

  it("does not change the state it is given", () => {
    const touches = fingers([1, 160, 260], [2, 300, 200]);
    for (const state of EVERY_STATE) {
      const copy = structuredClone(state);
      down(state, touches, 2);
      move(state, touches, false);
      touchUp(state, fingers([2, 300, 200]), 1);
      expect(state).toEqual(copy);
    }
  });
});

describe("whole gestures", () => {
  it("two fingers landing on a photo zoom the page and put the photo back", () => {
    const touches = fingers([1, 100, 200]);
    let step = down(IDLE, touches, 1, 0);
    expect(step.block).toBe(false);

    // The first finger slips, far enough to start dragging the photo.
    touches.set(1, { x: 100 + SLOP, y: 200 });
    step = move(step.state, touches, true);
    expect(step.state.kind).toBe("item");
    expect(step.block).toBe(false);

    // The second finger lands 80 ms after the first.
    touches.set(2, { x: 200, y: 200 });
    step = down(step.state, touches, 2, 80);
    expect(step.state.kind).toBe("pinch");
    expect(step.block).toBe(true);
    expect(step.cancelItem).toBe(true);

    touches.set(2, { x: 300, y: 200 });
    step = move(step.state, touches, false);
    expect(step.block).toBe(true);
    expect(step.cancelItem).toBe(false);
    expect(step.viewport?.scale).toBeGreaterThan(VIEW.scale);
    const shown = step.viewport ?? VIEW;

    touches.delete(1);
    step = touchUp(step.state, touches, 1);
    expect(step.state.kind).toBe("pan");
    expect(step.ended).toBe(false);

    touches.delete(2);
    step = touchUp(step.state, touches, 2);
    expect(step).toEqual({ ...quiet(IDLE), ended: true });
    expect(shown.scale).toBeLessThanOrEqual(LIMITS.max);
  });

  it("a stray finger during a long drag changes nothing, and the drag ends as usual", () => {
    const touches = fingers([1, 100, 200]);
    let step = down(IDLE, touches, 1, 0);
    touches.set(1, { x: 160, y: 200 });
    step = move(step.state, touches, true);
    expect(step.state.kind).toBe("item");

    touches.set(2, { x: 300, y: 400 });
    step = down(step.state, touches, 2, 1200);
    expect(step.state.kind).toBe("item");
    expect(step.block).toBe(true);
    expect(step.cancelItem).toBe(false);

    // The drag goes on, seen by the canvas.
    touches.set(1, { x: 220, y: 240 });
    step = move(step.state, touches, true);
    expect(step).toEqual(quiet({ kind: "item", id: 1, time: 0 }));

    // The stray finger leaves first: still the drag.
    touches.delete(2);
    step = touchUp(step.state, touches, 2);
    expect(step.state.kind).toBe("item");

    touches.delete(1);
    step = touchUp(step.state, touches, 1);
    expect(step).toEqual(quiet(IDLE));
  });

  it("one finger on the empty area pans, then a tap is a tap again", () => {
    const touches = fingers([1, 100, 200]);
    let step = down(IDLE, touches, 1, 0);
    touches.set(1, { x: 100, y: 200 + SLOP });
    step = move(step.state, touches, false);
    expect(step.state.kind).toBe("pan");
    touches.set(1, { x: 100, y: 260 });
    step = move(step.state, touches, false);
    expect(step.viewport).toEqual(panBy(VIEW, { x: 0, y: 60 - SLOP }));
    touches.delete(1);
    step = touchUp(step.state, touches, 1);
    expect(step).toEqual({ ...quiet(IDLE), ended: true });

    touches.set(5, { x: 30, y: 40 });
    step = down(step.state, touches, 5, 900);
    expect(step.state.kind).toBe("press");
    touches.delete(5);
    expect(touchUp(step.state, touches, 5)).toEqual(quiet(IDLE));
  });
});
