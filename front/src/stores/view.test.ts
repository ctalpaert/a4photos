import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it } from "vitest";

import {
  fitViewport,
  resolveViewport,
  stageToPage
} from "@/editor/canvas/viewport";
import type { ViewFrame, Viewport } from "@/editor/canvas/viewport";
import { pageSize } from "@/editor/geometry";

import { useDocumentStore } from "./document";
import { useViewStore } from "./view";

/**
 * A window wider than tall. The portrait page is limited by the height: the
 * whole page is shown at 2 px per mm, at x 390 and y 16.
 */
const FRAME: ViewFrame = {
  container: { width: 1200, height: 626 },
  page: pageSize("portrait"),
  padding: 16,
  align: "centre",
  maxScale: 8
};
const CENTRE = { x: 600, y: 313 };

/** Inside the bounds of FRAME: the page overflows both ways at this scale. */
const ZOOMED: Viewport = { scale: 6, x: -30, y: -500 };

let documentStore: ReturnType<typeof useDocumentStore>;
let view: ReturnType<typeof useViewStore>;

/** The viewport the canvas would show. */
function shown(): Viewport {
  return resolveViewport(view.pageZoom, FRAME);
}

beforeEach(() => {
  setActivePinia(createPinia());
  documentStore = useDocumentStore();
  view = useViewStore();
});

describe("before the canvas says what it shows", () => {
  it("shows the whole page and knows no zoom", () => {
    expect(view.pageZoom).toBeNull();
    expect(view.frame).toBeNull();
    expect(view.limits).toBeNull();
    expect(view.zoomPercent).toBeNull();
    expect(view.zoomedIn).toBe(false);
    expect(view.canZoomIn).toBe(false);
    expect(view.canZoomOut).toBe(false);
  });

  it("does not zoom", () => {
    view.zoomBy(1.5);
    expect(view.pageZoom).toBeNull();
    view.setViewport(ZOOMED);
    expect(view.pageZoom).toBeNull();
    view.zoomToFit();
    expect(view.pageZoom).toBeNull();
  });
});

describe("with a frame", () => {
  beforeEach(() => view.setFrame(FRAME));

  it("shows the whole page at 100%", () => {
    expect(view.frame).toEqual(FRAME);
    expect(view.pageZoom).toBeNull();
    expect(view.limits?.min).toBeCloseTo(2, 9);
    expect(view.limits?.max).toBe(8);
    expect(view.zoomPercent).toBe(100);
    expect(view.zoomedIn).toBe(false);
    expect(view.canZoomIn).toBe(true);
    expect(view.canZoomOut).toBe(false);
    expect(shown()).toEqual(
      fitViewport(FRAME.container, FRAME.page, FRAME.padding)
    );
  });

  describe("zoomBy", () => {
    it("zooms from the whole page about the centre of the canvas", () => {
      const before = stageToPage(CENTRE, shown());
      view.zoomBy(1.5);
      expect(view.pageZoom?.scale).toBeCloseTo(3, 9);
      expect(view.zoomPercent).toBe(150);
      expect(view.zoomedIn).toBe(true);
      expect(view.canZoomOut).toBe(true);
      const after = stageToPage(CENTRE, shown());
      expect(after.x).toBeCloseTo(before.x, 9);
      expect(after.y).toBeCloseTo(before.y, 9);
    });

    it("zooms a zoomed view about the centre of the canvas", () => {
      view.setViewport(ZOOMED);
      const before = stageToPage(CENTRE, shown());
      view.zoomBy(1.2);
      expect(view.pageZoom?.scale).toBeCloseTo(7.2, 9);
      const after = stageToPage(CENTRE, shown());
      expect(after.x).toBeCloseTo(before.x, 9);
      expect(after.y).toBeCloseTo(before.y, 9);
    });

    it("stops at the largest scale, where zooming in is no longer possible", () => {
      view.zoomBy(1.5);
      expect(view.canZoomIn).toBe(true);
      view.zoomBy(100);
      expect(view.pageZoom?.scale).toBe(8);
      expect(view.zoomPercent).toBe(400);
      expect(view.canZoomIn).toBe(false);
      expect(view.canZoomOut).toBe(true);
      // Once more changes nothing.
      const zoom = view.pageZoom;
      view.zoomBy(1.5);
      expect(view.pageZoom).toEqual(zoom);
    });

    it("reaches the largest scale step by step and stops there", () => {
      for (let step = 0; step < 10; step++) view.zoomBy(1.5);
      expect(view.pageZoom?.scale).toBe(8);
      expect(view.canZoomIn).toBe(false);
    });

    it("stores no zoom once back at the whole page", () => {
      view.zoomBy(1.5);
      view.zoomBy(1 / 1.5);
      expect(view.pageZoom).toBeNull();
      expect(view.zoomPercent).toBe(100);
      expect(view.zoomedIn).toBe(false);
    });

    it("comes back to the whole page by the steps that left it", () => {
      for (let step = 0; step < 3; step++) view.zoomBy(1.5);
      expect(view.zoomPercent).toBe(338);
      for (let step = 0; step < 3; step++) view.zoomBy(1 / 1.5);
      expect(view.pageZoom).toBeNull();
    });

    it("does not zoom out of the whole page", () => {
      view.zoomBy(0.5);
      expect(view.pageZoom).toBeNull();
      view.zoomBy(1.5);
      view.zoomBy(0.01);
      expect(view.pageZoom).toBeNull();
    });

    it("keeps the view inside the bounds when zooming out near an edge", () => {
      // The bottom-right corner of the page, at the largest scale.
      view.setViewport({ scale: 8, x: -50000, y: -50000 });
      view.zoomBy(0.5);
      const viewport = shown();
      expect(viewport.scale).toBeCloseTo(4, 9);
      // 840 px wide in 1200: the page fits across, and is centred.
      expect(viewport.x).toBeCloseTo((1200 - 840) / 2, 9);
      // Its bottom edge stays at the padding from the bottom of the canvas.
      expect(viewport.y + 297 * 4).toBeCloseTo(626 - 16, 9);
    });
  });

  describe("setViewport", () => {
    it("stores the scale and the page point at the top-left of the canvas", () => {
      view.setViewport(ZOOMED);
      expect(view.pageZoom?.scale).toBe(6);
      expect(view.pageZoom?.origin.x).toBeCloseTo(5, 9);
      expect(view.pageZoom?.origin.y).toBeCloseTo(500 / 6, 9);
      const viewport = shown();
      expect(viewport.x).toBeCloseTo(ZOOMED.x, 9);
      expect(viewport.y).toBeCloseTo(ZOOMED.y, 9);
      expect(view.zoomPercent).toBe(300);
    });

    it("stores no zoom at the scale of the whole page or under it", () => {
      view.setViewport(ZOOMED);
      view.setViewport({ scale: 2, x: 390, y: 16 });
      expect(view.pageZoom).toBeNull();

      view.setViewport(ZOOMED);
      view.setViewport({ scale: 0.5, x: 0, y: 0 });
      expect(view.pageZoom).toBeNull();

      // A hair above it, as a pinch may end.
      view.setViewport(ZOOMED);
      view.setViewport({ scale: 2.001, x: 380, y: 10 });
      expect(view.pageZoom).toBeNull();
    });

    it("brings the view back inside the bounds before storing it", () => {
      view.setViewport({ scale: 6, x: 500, y: 500 });
      expect(shown()).toEqual({ scale: 6, x: 16, y: 16 });
      expect(view.pageZoom?.origin.x).toBeCloseTo(-16 / 6, 9);
      expect(view.pageZoom?.origin.y).toBeCloseTo(-16 / 6, 9);
    });

    it("stores a scale above the largest as the largest", () => {
      view.setViewport({ scale: 20, x: -100, y: -200 });
      expect(view.pageZoom?.scale).toBe(8);
      expect(view.canZoomIn).toBe(false);
    });

    it("replaces the zoom object: whoever holds the old one sees no change", () => {
      view.setViewport(ZOOMED);
      const first = view.pageZoom;
      view.setViewport({ scale: 6, x: -40, y: -500 });
      expect(view.pageZoom).not.toBe(first);
      expect(first?.origin.x).toBeCloseTo(5, 9);
    });
  });

  describe("zoomToFit", () => {
    it("shows the whole page again", () => {
      view.setViewport(ZOOMED);
      view.zoomToFit();
      expect(view.pageZoom).toBeNull();
      expect(view.zoomPercent).toBe(100);
      expect(view.canZoomOut).toBe(false);
    });
  });

  describe("setFrame", () => {
    it("never rewrites the zoom", () => {
      view.setViewport(ZOOMED);
      const zoom = view.pageZoom;
      // The keyboard takes most of the height, then gives it back.
      view.setFrame({ ...FRAME, container: { width: 1200, height: 250 } });
      expect(view.pageZoom).toBe(zoom);
      view.setFrame(FRAME);
      expect(view.pageZoom).toBe(zoom);
      // A canvas so large that the whole page is shown above the zoom.
      view.setFrame({ ...FRAME, container: { width: 4000, height: 2400 } });
      expect(view.pageZoom).toBe(zoom);
      view.setFrame(FRAME);
      expect(view.pageZoom).toBe(zoom);
    });

    it("gives the percentage of the whole page in the new canvas", () => {
      view.setViewport(ZOOMED);
      expect(view.zoomPercent).toBe(300);
      // Half the free height: the whole page is shown at 1 px per mm.
      view.setFrame({ ...FRAME, container: { width: 1200, height: 329 } });
      expect(view.limits?.min).toBeCloseTo(1, 9);
      expect(view.zoomPercent).toBe(600);
      view.setFrame(FRAME);
      expect(view.zoomPercent).toBe(300);
    });

    it("is not zoomed in while a larger canvas shows the whole page above the zoom", () => {
      view.zoomBy(1.5);
      expect(view.zoomedIn).toBe(true);
      // The whole page is shown at about 3.9 px per mm here.
      view.setFrame({ ...FRAME, container: { width: 2000, height: 1200 } });
      expect(view.zoomedIn).toBe(false);
      expect(view.canZoomOut).toBe(false);
      expect(view.zoomPercent).toBe(100);
      view.setFrame(FRAME);
      expect(view.zoomedIn).toBe(true);
      expect(view.zoomPercent).toBe(150);
    });

    it("leaves nothing to zoom when the whole page is shown above the largest scale", () => {
      view.setFrame({ ...FRAME, maxScale: 1 });
      expect(view.limits?.max).toBe(view.limits?.min);
      expect(view.canZoomIn).toBe(false);
      view.zoomBy(1.5);
      expect(view.pageZoom).toBeNull();
    });
  });

  describe("back to the whole page when the page shown changes", () => {
    beforeEach(() => {
      documentStore.addPage();
      documentStore.goToPage(0);
      view.setViewport(ZOOMED);
      expect(view.pageZoom).not.toBeNull();
    });

    it("on going to another page", () => {
      documentStore.goToPage(1);
      expect(view.pageZoom).toBeNull();
    });

    it("on adding a page after the current one", () => {
      documentStore.addPage("portrait", 1);
      expect(documentStore.currentPageIndex).toBe(1);
      expect(view.pageZoom).toBeNull();
    });

    it("on adding a page where the current one is, the index staying the same", () => {
      documentStore.addPage("portrait", 0);
      expect(documentStore.currentPageIndex).toBe(0);
      expect(view.pageZoom).toBeNull();
    });

    it("on removing the page shown", () => {
      documentStore.removePage(0);
      expect(view.pageZoom).toBeNull();
    });

    it("on removing the last page while it is shown", () => {
      documentStore.goToPage(1);
      view.setViewport(ZOOMED);
      documentStore.removePage(1);
      expect(documentStore.currentPageIndex).toBe(0);
      expect(view.pageZoom).toBeNull();
    });

    it("on undoing and redoing a page added at the end, shown meanwhile", () => {
      documentStore.addPage();
      expect(documentStore.currentPageIndex).toBe(2);
      view.setViewport(ZOOMED);
      documentStore.undo();
      expect(documentStore.currentPageIndex).toBe(0);
      expect(view.pageZoom).toBeNull();

      view.setViewport(ZOOMED);
      documentStore.redo();
      expect(documentStore.currentPageIndex).toBe(2);
      expect(view.pageZoom).toBeNull();
    });

    it("on turning the page", () => {
      documentStore.setOrientation("landscape");
      expect(view.pageZoom).toBeNull();
    });

    it("on an undo that turns the page back", () => {
      documentStore.setOrientation("landscape");
      view.setViewport(ZOOMED);
      documentStore.undo();
      expect(documentStore.currentPage.orientation).toBe("portrait");
      expect(view.pageZoom).toBeNull();
    });

    it("on an undo and a redo that change the page shown", () => {
      documentStore.addPage("portrait", 1);
      view.setViewport(ZOOMED);
      documentStore.undo();
      expect(documentStore.currentPageIndex).toBe(0);
      expect(view.pageZoom).toBeNull();

      view.setViewport(ZOOMED);
      documentStore.redo();
      expect(documentStore.currentPageIndex).toBe(1);
      expect(view.pageZoom).toBeNull();
    });

    it("on loading a project", () => {
      documentStore.loadProject({
        version: 1,
        pages: [{ id: "loaded", orientation: "portrait", items: [] }]
      });
      expect(view.pageZoom).toBeNull();
    });
  });

  describe("the zoom is kept when the page shown stays the same", () => {
    beforeEach(() => view.setViewport(ZOOMED));

    it("on adding, selecting, changing and removing items", () => {
      const zoom = view.pageZoom;
      const id = documentStore.addPhoto("asset-1", 1600, 1200);
      documentStore.addText("Text");
      documentStore.select(id);
      documentStore.updateItem(id, { x: 50 });
      documentStore.rotateBy(id, 90);
      documentStore.removeItem(id);
      expect(view.pageZoom).toBe(zoom);
    });

    it("on an undo and a redo of a change of the page shown", () => {
      const zoom = view.pageZoom;
      const id = documentStore.addText("Text");
      documentStore.updateItem(id, { x: 50 });
      documentStore.undo();
      documentStore.undo();
      documentStore.redo();
      expect(view.pageZoom).toBe(zoom);
    });

    it("on a gesture that is dropped", () => {
      const zoom = view.pageZoom;
      const id = documentStore.addText("Text");
      documentStore.updateItem(id, { x: 50 }, { transient: true });
      documentStore.discardTransient();
      expect(view.pageZoom).toBe(zoom);
    });

    it("on asking for the orientation the page already has", () => {
      const zoom = view.pageZoom;
      documentStore.setOrientation("portrait");
      expect(view.pageZoom).toBe(zoom);
    });
  });
});
