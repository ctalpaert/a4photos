import { onScopeDispose, shallowRef } from "vue";
import type { ShallowRef } from "vue";

import { TRAY_TOUCH_DRAG } from "@/editor/constants";
import { shouldStartDrag } from "@/editor/photo-drag";
import type { Point } from "@/editor/types";
import { useEditorUiStore } from "@/stores/editor-ui";
import type { TrayPhoto } from "@/stores/library";

/** A photo on its way from the tray to the page, under the pointer. */
export interface PhotoDragState {
  assetId: string;
  thumbnailUrl: string;
  /** Pointer position in the browser viewport (clientX, clientY). */
  x: number;
  y: number;
  /** A release here adds the photo. */
  overCanvas: boolean;
}

/**
 * Set on the body during a drag: PhotoDragGhost.vue styles the cursor and
 * the text selection of the whole window with it.
 */
const DRAGGING_BODY_CLASS = "photo-dragging";

// One for the window: there is one pointer, and the ghost that shows the
// drag is not a child of the tray that starts it.
const drag = shallowRef<PhotoDragState | null>(null);

export const photoDrag: Readonly<ShallowRef<PhotoDragState | null>> = drag;

interface Press {
  pointerId: number;
  pointerType: string;
  start: Point;
  photo: TrayPhoto;
  /** The tile, which holds the pointer until it is released. */
  target: HTMLElement;
  /**
   * "pressed" until the pointer has moved far enough; "cancelled" once
   * Escape gave the drag up, the pointer still being down.
   */
  phase: "pressed" | "dragging" | "cancelled";
}

/**
 * Dragging a photo of the tray onto the page, with pointer events: HTML drag
 * and drop does not exist for a finger in the Android web view.
 *
 * `onPointerDown` goes on the tile; a press that does not move stays the
 * click it is, and the click that ends a drag is told apart with
 * `consumeClick`.
 */
export function usePhotoDrag(options: {
  enabled: () => boolean;
  /** The photo was released at this point of the browser viewport. */
  onDrop(assetId: string, client: Point): void;
}): {
  onPointerDown(event: PointerEvent, photo: TrayPhoto): void;
  /** True, once, for the click that ends a press which moved the photo. */
  consumeClick(): boolean;
} {
  const editorUi = useEditorUiStore();

  let press: Press | null = null;
  let dragged = false;

  function showDrag(current: Press, event: PointerEvent): void {
    const client = { x: event.clientX, y: event.clientY };
    drag.value = {
      assetId: current.photo.asset.id,
      thumbnailUrl: current.photo.thumbnailUrl,
      ...client,
      overCanvas: editorUi.pageFromClient(client) !== null
    };
  }

  function startDrag(current: Press): void {
    current.phase = "dragging";
    dragged = true;
    document.body.classList.add(DRAGGING_BODY_CLASS);
    window.addEventListener("keydown", onKeyDown, true);
    // A mouse press has focused the tile, a finger has not. With the focus
    // in the panel, the keys typed during the drag (Escape, Delete) are not
    // taken by the canvas for the item selected on the page.
    current.target.focus({ preventScroll: true });
  }

  function hideDrag(): void {
    drag.value = null;
    document.body.classList.remove(DRAGGING_BODY_CLASS);
    window.removeEventListener("keydown", onKeyDown, true);
  }

  function endPress(): void {
    if (!press) return;
    const { target, phase } = press;
    press = null;
    target.removeEventListener("pointermove", onPointerMove);
    target.removeEventListener("pointerup", onPointerUp);
    target.removeEventListener("pointercancel", onPointerLost);
    target.removeEventListener("lostpointercapture", onPointerLost);
    if (phase === "pressed") return;

    if (phase === "dragging") hideDrag();
    // A focused tile would take Enter, and place its photo once more.
    if (document.activeElement === target) target.blur();
    // The click of this press, if there is one, is dispatched right after
    // the release. A finger that dragged gives none: the flag must not wait
    // for it and swallow a later click made with the keyboard.
    setTimeout(() => {
      dragged = false;
    }, 0);
  }

  function onPointerMove(event: PointerEvent): void {
    if (!press || event.pointerId !== press.pointerId) return;
    if (press.phase === "cancelled") return;
    if (press.phase === "pressed") {
      const dx = event.clientX - press.start.x;
      const dy = event.clientY - press.start.y;
      if (!shouldStartDrag(press.pointerType, dx, dy)) return;
      startDrag(press);
    }
    showDrag(press, event);
  }

  function onPointerUp(event: PointerEvent): void {
    if (!press || event.pointerId !== press.pointerId) return;
    const { phase, photo } = press;
    endPress();
    if (phase === "dragging") {
      options.onDrop(photo.asset.id, { x: event.clientX, y: event.clientY });
    }
  }

  /**
   * The browser took the touch for a scroll of the tray, or the tile lost
   * the pointer: nothing is dropped.
   */
  function onPointerLost(event: PointerEvent): void {
    if (press && event.pointerId === press.pointerId) endPress();
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.key !== "Escape" || press?.phase !== "dragging") return;
    event.preventDefault();
    event.stopPropagation();
    // The tile keeps the pointer until it is released: the click of that
    // release then comes to the tile, where it is swallowed, and not to
    // whatever is under the pointer.
    press.phase = "cancelled";
    hideDrag();
  }

  function onPointerDown(event: PointerEvent, photo: TrayPhoto): void {
    if (press || !options.enabled()) return;
    if (!event.isPrimary || event.button !== 0) return;
    if (event.pointerType === "touch" && !TRAY_TOUCH_DRAG) return;
    const target = event.currentTarget;
    if (!(target instanceof HTMLElement)) return;

    dragged = false;
    press = {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      start: { x: event.clientX, y: event.clientY },
      photo,
      target,
      phase: "pressed"
    };
    // The moves and the release come to the tile wherever the pointer goes,
    // and not to the canvas, which would take them for a gesture of its own.
    target.setPointerCapture(event.pointerId);
    target.addEventListener("pointermove", onPointerMove);
    target.addEventListener("pointerup", onPointerUp);
    target.addEventListener("pointercancel", onPointerLost);
    target.addEventListener("lostpointercapture", onPointerLost);
  }

  function consumeClick(): boolean {
    const swallowed = dragged;
    dragged = false;
    return swallowed;
  }

  // A tile taken out of the page (the panel leaves when the window gets
  // narrow) is not told that it lost the pointer.
  onScopeDispose(endPress);

  return { onPointerDown, consumeClick };
}
