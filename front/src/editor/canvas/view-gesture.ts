import type { Point } from "../types";
import { panBy, pinchViewport } from "./viewport";
import type { Viewport, ZoomLimits } from "./viewport";

/**
 * What the fingers on the canvas are doing, as far as the view is concerned.
 * It decides, for every touch event, whether the event goes on to the canvas
 * (which selects, drags and resizes items with one finger) or pans and zooms
 * the page instead.
 *
 * - idle: no finger.
 * - press: one finger, which has not moved far enough to mean anything yet.
 * - item: that finger drags an item or a handle; the canvas has the gesture.
 * - pan: that finger moves the page.
 * - pinch: two fingers zoom and move the page.
 * - spent: the gesture is over and fingers that took no part in it are still
 *   down; nothing happens until they are all lifted.
 *
 * Points are in stage pixels. `time` is when the finger came down. The
 * `start` of a pan is where its finger was when the view last followed it:
 * a pan keeps no view of its own, each move starts from the view as shown.
 */
export type TouchGesture =
  | { kind: "idle" }
  | { kind: "press"; id: number; start: Point; time: number }
  | { kind: "item"; id: number; time: number }
  | { kind: "pan"; id: number; start: Point }
  | {
      kind: "pinch";
      a: number;
      b: number;
      startA: Point;
      startB: Point;
      origin: Viewport;
    }
  | { kind: "spent" };

/** What one touch event leads to. */
export interface GestureStep {
  state: TouchGesture;
  /** The event is kept from the canvas, and its default action prevented. */
  block: boolean;
  /** The item gesture in progress is stopped and what it did is undone. */
  cancelItem: boolean;
  /** The view asked for, before it is brought back inside its bounds. */
  viewport: Viewport | null;
  /** A pan or a pinch is over. */
  ended: boolean;
}

function step(
  state: TouchGesture,
  outcome: Partial<Omit<GestureStep, "state">> = {}
): GestureStep {
  return {
    state,
    block: false,
    cancelItem: false,
    viewport: null,
    ended: false,
    ...outcome
  };
}

/** The pinch two fingers start on the view as it is now. */
function pinchBetween(
  a: number,
  b: number,
  touches: ReadonlyMap<number, Point>,
  viewport: Viewport
): TouchGesture | null {
  const startA = touches.get(a);
  const startB = touches.get(b);
  if (!startA || !startB) return null;
  return { kind: "pinch", a, b, startA, startB, origin: viewport };
}

/**
 * A finger comes down.
 *
 * @param touches every finger on the stage, the new one included
 * @param id the finger that came down
 * @param now time of the event, in milliseconds
 * @param viewport the view as it is shown
 * @param takeoverMs how long after an item was pressed a second finger still
 *   turns the gesture into a pinch
 */
export function touchDown(
  state: TouchGesture,
  touches: ReadonlyMap<number, Point>,
  id: number,
  now: number,
  viewport: Viewport,
  takeoverMs: number
): GestureStep {
  switch (state.kind) {
    case "idle": {
      const start = touches.get(id);
      // The canvas gets the press: it selects, and readies a drag.
      return start
        ? step({ kind: "press", id, start, time: now })
        : step(state);
    }
    case "press": {
      // Two fingers always mean the page. What the first one readied on the
      // canvas (a drag, a handle, a selection) is put back.
      const pinch = pinchBetween(state.id, id, touches, viewport);
      return pinch
        ? step(pinch, { block: true, cancelItem: true })
        : step(state, { block: true });
    }
    case "item": {
      // Two fingers that land on a photo a moment apart mean the page, and
      // the photo goes back where it was. A finger added to a drag that is
      // well under way is a stray one: reverting a long drag for it would
      // be worse than ignoring it.
      const pinch =
        now - state.time < takeoverMs
          ? pinchBetween(state.id, id, touches, viewport)
          : null;
      return pinch
        ? step(pinch, { block: true, cancelItem: true })
        : step(state, { block: true });
    }
    case "pan": {
      // From the view as it is: the page does not jump under the fingers.
      const pinch = pinchBetween(state.id, id, touches, viewport);
      return step(pinch ?? state, { block: true });
    }
    case "pinch":
    case "spent":
      return step(state, { block: true });
  }
}

/**
 * Fingers moved.
 *
 * @param touches every finger on the stage, at its new position
 * @param grabbed whether the canvas has something under the pressed finger
 *   that it will drag (an item, a handle)
 * @param slop how far a pressed finger moves, along either axis, before the
 *   press becomes a drag; the canvas starts its own drags at the same
 *   distance
 * @param viewport the view as it is shown
 */
export function touchMove(
  state: TouchGesture,
  touches: ReadonlyMap<number, Point>,
  grabbed: boolean,
  slop: number,
  viewport: Viewport,
  limits: ZoomLimits
): GestureStep {
  switch (state.kind) {
    case "idle":
    case "item":
      return step(state);
    case "press": {
      const point = touches.get(state.id);
      if (!point) return step(state);
      const moved = Math.max(
        Math.abs(point.x - state.start.x),
        Math.abs(point.y - state.start.y)
      );
      if (moved < slop) return step(state);
      if (grabbed)
        return step({ kind: "item", id: state.id, time: state.time });
      // The pan starts from here: the page does not jump by the distance the
      // finger travelled to get out of the slop.
      return step({ kind: "pan", id: state.id, start: point }, { block: true });
    }
    case "pan": {
      const point = touches.get(state.id);
      if (!point) return step(state, { block: true });
      // Each move starts from the view as it is shown, bounds applied: a
      // finger that pushed the page against a bound moves it again as soon
      // as it turns back, without first undoing the push.
      return step(
        { ...state, start: point },
        {
          block: true,
          viewport: panBy(viewport, {
            x: point.x - state.start.x,
            y: point.y - state.start.y
          })
        }
      );
    }
    case "pinch": {
      const a = touches.get(state.a);
      const b = touches.get(state.b);
      if (!a || !b) return step(state, { block: true });
      return step(state, {
        block: true,
        viewport: pinchViewport(
          state.origin,
          state.startA,
          state.startB,
          a,
          b,
          limits
        )
      });
    }
    case "spent":
      return step(state, { block: true });
  }
}

/**
 * A finger is lifted, or the system took it away. The event is never
 * blocked: the canvas must see every finger it knows leave.
 *
 * @param touches the fingers still on the stage
 * @param id the finger that left
 */
export function touchUp(
  state: TouchGesture,
  touches: ReadonlyMap<number, Point>,
  id: number
): GestureStep {
  const rest: TouchGesture =
    touches.size > 0 ? { kind: "spent" } : { kind: "idle" };
  switch (state.kind) {
    case "idle":
      return step(state);
    case "press":
      // A tap: the canvas makes of it what it wants.
      return id === state.id ? step({ kind: "idle" }) : step(state);
    case "item":
      return id === state.id ? step(rest) : step(state);
    case "pan":
      return id === state.id ? step(rest, { ended: true }) : step(state);
    case "pinch": {
      if (id !== state.a && id !== state.b) return step(state);
      const other = id === state.a ? state.b : state.a;
      const start = touches.get(other);
      // The finger that stays goes on moving the page, from where it is.
      return start
        ? step({ kind: "pan", id: other, start })
        : step(rest, { ended: true });
    }
    case "spent":
      return step(rest);
  }
}
