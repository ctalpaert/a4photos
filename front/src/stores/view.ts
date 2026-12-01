import { defineStore } from "pinia";
import { computed, shallowRef, watch } from "vue";

import {
  clampScale,
  FIT_TOLERANCE,
  isFitScale,
  resolveViewport,
  viewportToZoom,
  zoomAt,
  zoomLimits
} from "@/editor/canvas/viewport";
import type {
  PageZoom,
  ViewFrame,
  Viewport,
  ZoomLimits
} from "@/editor/canvas/viewport";

import { useDocumentStore } from "./document";

/**
 * How the page is shown in the canvas. It is apart from the editor-ui store
 * because it belongs to the canvas gestures, and from the document because a
 * zoom is never an undo step.
 *
 * The view is kept as an intent, a scale and the page point at the top-left
 * of the canvas, and only turned into a viewport for the canvas as it is
 * now. Nothing here is rewritten when the canvas changes size: a view that
 * a smaller canvas had to bound comes back as it was with the larger one.
 */
export const useViewStore = defineStore("view", () => {
  const documentStore = useDocumentStore();

  /** The zoomed view; null shows the whole page. */
  const pageZoom = shallowRef<PageZoom | null>(null);
  /** The canvas and the page it shows; null until the canvas says. */
  const frame = shallowRef<ViewFrame | null>(null);

  const limits = computed<ZoomLimits | null>(() =>
    frame.value ? zoomLimits(frame.value) : null
  );

  /** Scale the page is shown at, in screen pixels per millimetre. */
  const scale = computed<number | null>(() =>
    frame.value ? resolveViewport(pageZoom.value, frame.value).scale : null
  );

  const zoomedIn = computed(
    () =>
      pageZoom.value !== null &&
      limits.value !== null &&
      !isFitScale(pageZoom.value.scale, limits.value)
  );

  /** Zoom as a percentage of the whole page: 100 shows all of it. */
  const zoomPercent = computed<number | null>(() =>
    scale.value !== null && limits.value !== null
      ? Math.round((scale.value / limits.value.min) * 100)
      : null
  );

  const canZoomIn = computed(
    () =>
      scale.value !== null &&
      limits.value !== null &&
      scale.value < limits.value.max * (1 - FIT_TOLERANCE)
  );

  const canZoomOut = computed(() => zoomedIn.value);

  /** Called by the canvas whenever its size or its page changes. */
  function setFrame(next: ViewFrame): void {
    frame.value = next;
  }

  /**
   * Shows the page as the given viewport does, as far as the bounds allow.
   * Does nothing while the canvas has not said what it shows.
   */
  function setViewport(viewport: Viewport): void {
    const current = frame.value;
    if (!current) return;
    const zoom = viewportToZoom(viewport);
    pageZoom.value = isFitScale(zoom.scale, zoomLimits(current))
      ? null
      : viewportToZoom(resolveViewport(zoom, current));
  }

  /**
   * Zooms by a factor about the centre of the canvas, for the buttons and
   * the keys, which have no pointer to zoom at.
   */
  function zoomBy(factor: number): void {
    const current = frame.value;
    if (!current) return;
    const viewport = resolveViewport(pageZoom.value, current);
    const centre = {
      x: current.container.width / 2,
      y: current.container.height / 2
    };
    setViewport(
      zoomAt(
        viewport,
        centre,
        clampScale(viewport.scale * factor, zoomLimits(current))
      )
    );
  }

  function zoomToFit(): void {
    pageZoom.value = null;
  }

  // A view made on a page means nothing on another one, or on the same page
  // turned. Synchronous, so that the canvas never resolves the view of a
  // page against the frame of another. The page is watched by its id as
  // well as by its index: a page inserted where the current one was takes
  // its index.
  watch(
    [
      () => documentStore.currentPageIndex,
      () => documentStore.currentPage.id,
      () => documentStore.currentPage.orientation
    ],
    zoomToFit,
    { flush: "sync" }
  );

  return {
    pageZoom,
    frame,
    limits,
    zoomedIn,
    zoomPercent,
    canZoomIn,
    canZoomOut,
    setFrame,
    setViewport,
    zoomBy,
    zoomToFit
  };
});
