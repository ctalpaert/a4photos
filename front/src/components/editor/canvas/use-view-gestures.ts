import Konva from "konva";
import { onBeforeUnmount, onMounted } from "vue";
import type { ComputedRef, ShallowRef } from "vue";

import {
  DOUBLE_TAP_ZOOM,
  DRAG_DISTANCE_PX,
  PINCH_TAKEOVER_MS
} from "@/editor/canvas/constants";
import { touchDown, touchMove, touchUp } from "@/editor/canvas/view-gesture";
import type { GestureStep, TouchGesture } from "@/editor/canvas/view-gesture";
import {
  clampScale,
  clientToStage,
  isFitScale,
  panBy,
  resolveViewport,
  wheelPanDelta,
  wheelZoomFactor,
  zoomAt,
  zoomLimits
} from "@/editor/canvas/viewport";
import type { ViewFrame, Viewport } from "@/editor/canvas/viewport";
import type { Point } from "@/editor/types";

/** What the gestures need from the canvas they are read on. */
export interface ViewGestureHost {
  /** The element that holds the stage; the listeners are put on it. */
  container: Readonly<ShallowRef<HTMLElement | null>>;
  /** The view as it is shown. */
  viewport: ComputedRef<Viewport>;
  frame: ComputedRef<ViewFrame>;
  /** Shows the page as the viewport does, as far as the bounds allow. */
  setViewport(viewport: Viewport): void;
  /** Whether the press in progress took an item or a handle to drag. */
  isGrabbed(): boolean;
  /** Whether an item is being dragged or transformed. */
  isBusy(): boolean;
  /** A first finger is about to reach the canvas: time to note its state. */
  onPress(): void;
  /**
   * Stops what the first finger started on the canvas and puts everything
   * back as it was noted on the press, without an undo step.
   */
  cancelItemGesture(): void;
}

/**
 * The stage element Konva listens on. Touches and presses that start
 * anywhere else in the container (the field a text is typed in) are not
 * gestures on the page.
 */
const STAGE_CONTENT_SELECTOR = ".konvajs-content";

const LISTENER_OPTIONS = { capture: true, passive: false };

function onStage(target: EventTarget | null): boolean {
  return (
    target instanceof Element && target.closest(STAGE_CONTENT_SELECTOR) !== null
  );
}

/** Keeps the event from the canvas and from the browser. */
function block(event: Event): void {
  if (event.cancelable) event.preventDefault();
  event.stopPropagation();
}

/**
 * Pan and zoom of the page with fingers, wheel and mouse, read from the
 * native events of the canvas container.
 *
 * The touch and wheel listeners run in the capture phase, so before the
 * ones Konva has on its stage element and on the window: an event that
 * belongs to the view is stopped here and Konva, which would select, drag
 * or hit-test with it, never sees it. The end of a touch is always let
 * through, so that Konva forgets every finger it knows. A mouse press is
 * looked at after Konva instead, once it is known what the press took.
 *
 * Must be called during the setup of the canvas component.
 */
export function useViewGestures(host: ViewGestureHost): {
  /** A pan or a pinch was made since the last press: its taps mean nothing. */
  tapSuppressed(): boolean;
  /** A pan or a pinch ended so recently that a double tap may be made of it. */
  recentlyEnded(): boolean;
  toStagePoint(clientX: number, clientY: number): Point;
  /** Switches between the whole page and a closer view of a stage point. */
  toggleZoomAt(point: Point): void;
} {
  /** Fingers that came down on the stage, in stage pixels. */
  const touches = new Map<number, Point>();
  let gesture: TouchGesture = { kind: "idle" };
  let suppressed = false;
  let endedAt = Number.NEGATIVE_INFINITY;

  /** A mouse press on the empty area; it pans once it has moved. */
  let mousePan: { last: Point; moved: boolean } | null = null;

  let element: HTMLElement | null = null;
  const dragDistanceBefore = Konva.dragDistance;

  function toStagePoint(clientX: number, clientY: number): Point {
    const rect = host.container.value?.getBoundingClientRect();
    return clientToStage(
      { x: clientX, y: clientY },
      { x: rect?.left ?? 0, y: rect?.top ?? 0 }
    );
  }

  function limits() {
    return zoomLimits(host.frame.value);
  }

  function apply(step: GestureStep): void {
    gesture = step.state;
    if (gesture.kind === "pan" || gesture.kind === "pinch") suppressed = true;
    // First: the view must not move under an item that is still dragged.
    if (step.cancelItem) host.cancelItemGesture();
    if (step.viewport) host.setViewport(step.viewport);
    if (step.ended) endedAt = performance.now();
  }

  function lift(id: number): void {
    if (!touches.delete(id)) return;
    apply(touchUp(gesture, touches, id));
  }

  function onTouchStart(event: TouchEvent): void {
    if (!onStage(event.target)) return;
    // A finger whose end was never reported (the system took the touch
    // without a touchcancel) would hold the gesture for ever.
    const down = new Set(Array.from(event.touches, touch => touch.identifier));
    for (const id of touches.keys()) if (!down.has(id)) lift(id);

    let blocked = false;
    for (const touch of Array.from(event.changedTouches)) {
      if (gesture.kind === "idle") {
        // A new gesture, and Konva is about to see its press.
        suppressed = false;
        Konva.dragDistance = DRAG_DISTANCE_PX.touch;
        host.onPress();
      }
      touches.set(touch.identifier, toStagePoint(touch.clientX, touch.clientY));
      const step = touchDown(
        gesture,
        touches,
        touch.identifier,
        performance.now(),
        host.viewport.value,
        PINCH_TAKEOVER_MS
      );
      apply(step);
      blocked ||= step.block;
    }
    // Two fingers reported down together cannot be told apart for Konva:
    // it gets neither.
    if (blocked) block(event);
  }

  function onTouchMove(event: TouchEvent): void {
    let tracked = false;
    for (const touch of Array.from(event.changedTouches)) {
      if (!touches.has(touch.identifier)) continue;
      touches.set(touch.identifier, toStagePoint(touch.clientX, touch.clientY));
      tracked = true;
    }
    if (!tracked) return;
    const step = touchMove(
      gesture,
      touches,
      host.isGrabbed(),
      DRAG_DISTANCE_PX.touch,
      host.viewport.value,
      limits()
    );
    apply(step);
    if (step.block) block(event);
  }

  function onTouchEnd(event: TouchEvent): void {
    for (const touch of Array.from(event.changedTouches)) {
      lift(touch.identifier);
    }
  }

  function onWheel(event: WheelEvent): void {
    // Always: the browser would zoom the whole app on Ctrl + wheel.
    block(event);
    if (host.isBusy() || gesture.kind !== "idle" || mousePan?.moved) return;
    const viewport = host.viewport.value;
    if (event.ctrlKey || event.metaKey) {
      // A pinch on a trackpad also arrives as a wheel with the Ctrl key.
      const scale = clampScale(
        viewport.scale * wheelZoomFactor(event.deltaY, event.deltaMode),
        limits()
      );
      host.setViewport(
        zoomAt(viewport, toStagePoint(event.clientX, event.clientY), scale)
      );
    } else {
      host.setViewport(
        panBy(viewport, wheelPanDelta(event, host.frame.value.container))
      );
    }
  }

  function onMousePress(): void {
    Konva.dragDistance = DRAG_DISTANCE_PX.mouse;
    // A new gesture, unless fingers are in the middle of one.
    if (gesture.kind === "idle") suppressed = false;
  }

  // In the bubble phase, after Konva: it is then known whether the press
  // took an item or a handle.
  function onMouseDown(event: MouseEvent): void {
    if (event.button !== 0 || !onStage(event.target)) return;
    if (gesture.kind !== "idle" || mousePan || host.isGrabbed()) return;
    // The whole page cannot be moved: a press on the empty area stays the
    // plain click it has always been.
    if (isFitScale(host.viewport.value.scale, limits())) return;
    mousePan = { last: { x: event.clientX, y: event.clientY }, moved: false };
    window.addEventListener("mousemove", onMouseMove, true);
    window.addEventListener("mouseup", endMousePan, true);
  }

  function onMouseMove(event: MouseEvent): void {
    if (!mousePan) return;
    // The button was released where no event could tell.
    if ((event.buttons & 1) === 0) {
      endMousePan();
      return;
    }
    const point = { x: event.clientX, y: event.clientY };
    const delta = {
      x: point.x - mousePan.last.x,
      y: point.y - mousePan.last.y
    };
    if (!mousePan.moved) {
      const distance = Math.max(Math.abs(delta.x), Math.abs(delta.y));
      if (distance < DRAG_DISTANCE_PX.mouse) return;
      mousePan.moved = true;
      // The click that ends the press must not deselect.
      suppressed = true;
      if (element) element.style.cursor = "grabbing";
    } else {
      host.setViewport(panBy(host.viewport.value, delta));
    }
    mousePan.last = point;
    // Konva would look for the shape under the pointer on every move.
    event.stopPropagation();
  }

  // The release itself goes on to Konva, which ends the press it has seen.
  function endMousePan(): void {
    if (!mousePan) return;
    if (mousePan.moved) endedAt = performance.now();
    mousePan = null;
    if (element) element.style.cursor = "";
    window.removeEventListener("mousemove", onMouseMove, true);
    window.removeEventListener("mouseup", endMousePan, true);
  }

  function toggleZoomAt(point: Point): void {
    const range = limits();
    const viewport = host.viewport.value;
    const fitted = resolveViewport(null, host.frame.value);
    host.setViewport(
      isFitScale(viewport.scale, range)
        ? zoomAt(fitted, point, clampScale(range.min * DOUBLE_TAP_ZOOM, range))
        : fitted
    );
  }

  onMounted(() => {
    element = host.container.value;
    if (!element) return;
    element.addEventListener("touchstart", onTouchStart, LISTENER_OPTIONS);
    element.addEventListener("touchmove", onTouchMove, LISTENER_OPTIONS);
    element.addEventListener("touchend", onTouchEnd, LISTENER_OPTIONS);
    element.addEventListener("touchcancel", onTouchEnd, LISTENER_OPTIONS);
    element.addEventListener("wheel", onWheel, LISTENER_OPTIONS);
    element.addEventListener("mousedown", onMousePress, true);
    element.addEventListener("mousedown", onMouseDown);
  });

  onBeforeUnmount(() => {
    endMousePan();
    if (!element) return;
    element.removeEventListener("touchstart", onTouchStart, LISTENER_OPTIONS);
    element.removeEventListener("touchmove", onTouchMove, LISTENER_OPTIONS);
    element.removeEventListener("touchend", onTouchEnd, LISTENER_OPTIONS);
    element.removeEventListener("touchcancel", onTouchEnd, LISTENER_OPTIONS);
    element.removeEventListener("wheel", onWheel, LISTENER_OPTIONS);
    element.removeEventListener("mousedown", onMousePress, true);
    element.removeEventListener("mousedown", onMouseDown);
    // The setting belongs to Konva as a whole, not to this canvas.
    Konva.dragDistance = dragDistanceBefore;
    element = null;
  });

  return {
    tapSuppressed: () => suppressed,
    recentlyEnded: () => performance.now() - endedAt < Konva.dblClickWindow,
    toStagePoint,
    toggleZoomAt
  };
}
