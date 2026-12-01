import Konva from "konva";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { itemCorners, pageSize } from "../geometry";
import type { ItemFrame, Point } from "../types";
import { renderPageCanvas, renderRegion } from "./render-page";
import {
  createRecordingCanvas,
  installRecordingCanvas
} from "./testing/recording-canvas";
import type { RecordingCanvas } from "./testing/recording-canvas";
import { fitViewport } from "./viewport";
import type { Viewport } from "./viewport";

const PORTRAIT = pageSize("portrait");
const LANDSCAPE = pageSize("landscape");

/** Pixels per millimetre: a screen preview, 150, 300 and 600 dpi, and odd ones. */
const PIXEL_RATIOS = [1, 2, 150 / 25.4, 300 / 25.4, 600 / 25.4, 3.7, 0.333];

/** Zoomed on the bottom-right corner of the page, at an awkward scale. */
const ZOOMED: Viewport = { scale: 7.3, x: -311.7, y: -1234.5 };

const VIEWPORTS: Viewport[] = [
  fitViewport({ width: 1200, height: 626 }, PORTRAIT, 16),
  fitViewport({ width: 360, height: 590 }, PORTRAIT, 16, "top"),
  fitViewport({ width: 733, height: 511 }, PORTRAIT, 16),
  // A canvas that is not laid out yet.
  fitViewport({ width: 0, height: 0 }, PORTRAIT, 16),
  ZOOMED,
  { scale: 8, x: -1304, y: -1766 },
  { scale: 328 / 210, x: 16, y: 16 },
  { scale: 10 / 3, x: -0.1, y: -700.7 }
];

describe("renderRegion", () => {
  it("makes Konva allocate exactly the size of the rendered page", () => {
    for (const page of [PORTRAIT, LANDSCAPE]) {
      for (const viewport of VIEWPORTS) {
        for (const pixelRatio of PIXEL_RATIOS) {
          const region = renderRegion(page, viewport, pixelRatio);
          // Konva floors the product to size its bitmap.
          expect(Math.floor(region.width * region.pixelRatio)).toBe(
            Math.round(page.width * pixelRatio)
          );
          expect(Math.floor(region.height * region.pixelRatio)).toBe(
            Math.round(page.height * pixelRatio)
          );
        }
      }
    }
  });

  it("starts at the corner of the page on the stage", () => {
    for (const viewport of VIEWPORTS) {
      const region = renderRegion(PORTRAIT, viewport, 3.7);
      expect(region.x).toBe(viewport.x);
      expect(region.y).toBe(viewport.y);
    }
  });

  it("gives an output size that does not depend on the viewport", () => {
    for (const page of [PORTRAIT, LANDSCAPE]) {
      for (const pixelRatio of PIXEL_RATIOS) {
        for (const viewport of VIEWPORTS) {
          const region = renderRegion(page, viewport, pixelRatio);
          expect(region.outputWidth).toBe(Math.round(page.width * pixelRatio));
          expect(region.outputHeight).toBe(
            Math.round(page.height * pixelRatio)
          );
        }
      }
    }
  });

  it("renders an A4 page at 300 dpi as 2480 by 3508 pixels", () => {
    const region = renderRegion(PORTRAIT, ZOOMED, 300 / 25.4);
    expect(region.outputWidth).toBe(2480);
    expect(region.outputHeight).toBe(3508);
  });

  it("draws the page at the asked number of pixels per millimetre", () => {
    for (const viewport of VIEWPORTS) {
      const region = renderRegion(PORTRAIT, viewport, 3.7);
      // Output pixels per screen pixel, times screen pixels per millimetre.
      expect(region.pixelRatio * viewport.scale).toBeCloseTo(3.7, 9);
    }
  });

  it("covers the page and at most one output pixel more", () => {
    for (const viewport of VIEWPORTS) {
      for (const pixelRatio of PIXEL_RATIOS) {
        const region = renderRegion(PORTRAIT, viewport, pixelRatio);
        const width = PORTRAIT.width * viewport.scale;
        const height = PORTRAIT.height * viewport.scale;
        const pixel = viewport.scale / pixelRatio;
        expect(region.width).toBeGreaterThanOrEqual(width);
        expect(region.width).toBeLessThanOrEqual(width + pixel + 1e-9);
        expect(region.height).toBeGreaterThanOrEqual(height);
        expect(region.height).toBeLessThanOrEqual(height + pixel + 1e-9);
      }
    }
  });
});

// These tests render with a real Konva tree, built as the editor builds its
// own: the content group, clipped to the page, inside a group that carries
// the viewport. The canvases remember where they were drawn on.
describe("renderPageCanvas", () => {
  /** A photo-like item: placed by its centre, and turned. */
  const TURNED: ItemFrame = {
    x: 150,
    y: 200,
    width: 60,
    height: 40,
    rotation: 30
  };
  /** A plain rectangle at the bottom-right corner of the page. */
  const CORNER = { x: 180, y: 277, width: 30, height: 20 };
  /** Stands for a text being edited: its node is hidden on the stage. */
  const HIDDEN = { x: 10, y: 250, width: 30, height: 30 };

  let stage: Konva.Stage | undefined;

  beforeAll(installRecordingCanvas);

  afterEach(() => {
    stage?.destroy();
    stage = undefined;
    vi.unstubAllGlobals();
  });

  function mount(): { root: Konva.Group; content: Konva.Group } {
    stage = new Konva.Stage({ width: 1200, height: 626 } as Konva.StageConfig);
    const layer = new Konva.Layer();
    const root = new Konva.Group();
    const content = new Konva.Group({
      clipX: 0,
      clipY: 0,
      clipWidth: PORTRAIT.width,
      clipHeight: PORTRAIT.height
    });
    stage.add(layer);
    layer.add(root);
    root.add(content);
    content.add(
      new Konva.Rect({
        ...TURNED,
        offsetX: TURNED.width / 2,
        offsetY: TURNED.height / 2,
        fill: "#336699"
      }),
      new Konva.Rect({ ...CORNER, fill: "#996633" }),
      new Konva.Rect({ ...HIDDEN, fill: "#000000", visible: false })
    );
    return { root, content };
  }

  function render(
    tree: { root: Konva.Group; content: Konva.Group },
    viewport: Viewport,
    pixelRatio: number
  ): RecordingCanvas {
    tree.root.setAttrs({
      x: viewport.x,
      y: viewport.y,
      scaleX: viewport.scale,
      scaleY: viewport.scale
    });
    // Only the canvas the page is put on comes from the document.
    vi.stubGlobal("document", { createElement: createRecordingCanvas });
    return renderPageCanvas(
      tree.content,
      PORTRAIT,
      viewport,
      pixelRatio
    ) as unknown as RecordingCanvas;
  }

  /** The canvas Konva drew the content on, as it was put on the page. */
  function drawnContent(output: RecordingCanvas): RecordingCanvas {
    const image = output.drawings.find(({ call }) => call === "drawImage");
    if (!image?.source) throw new Error("no content was drawn on the page");
    return image.source;
  }

  function corners(rect: {
    x: number;
    y: number;
    width: number;
    height: number;
  }): Point[] {
    return [
      { x: rect.x, y: rect.y },
      { x: rect.x + rect.width, y: rect.y },
      { x: rect.x + rect.width, y: rect.y + rect.height },
      { x: rect.x, y: rect.y + rect.height }
    ];
  }

  function expectPoints(
    actual: Point[],
    expected: Point[],
    pixelRatio: number
  ): void {
    expect(actual).toHaveLength(expected.length);
    for (const [index, point] of expected.entries()) {
      expect(actual[index]?.x).toBeCloseTo(point.x * pixelRatio, 6);
      expect(actual[index]?.y).toBeCloseTo(point.y * pixelRatio, 6);
    }
  }

  it("gives the page its size in pixels, whatever the view", () => {
    const tree = mount();
    for (const viewport of VIEWPORTS) {
      for (const pixelRatio of PIXEL_RATIOS) {
        const output = render(tree, viewport, pixelRatio);
        const width = Math.round(PORTRAIT.width * pixelRatio);
        const height = Math.round(PORTRAIT.height * pixelRatio);
        expect([output.width, output.height]).toEqual([width, height]);

        // A white page first, then the content over the whole of it: its
        // bitmap has the size of the page, so it is neither cut nor scaled.
        const [background, image] = output.drawings;
        expect(background?.call).toBe("fillRect");
        expect(background?.points).toEqual(
          corners({ x: 0, y: 0, width, height })
        );
        expect(image?.call).toBe("drawImage");
        expect(image?.points).toEqual([{ x: 0, y: 0 }]);
        expect([image?.source?.width, image?.source?.height]).toEqual([
          width,
          height
        ]);
      }
    }
  });

  it("draws every item at its place on the page, whatever the view", () => {
    const tree = mount();
    for (const viewport of VIEWPORTS) {
      for (const pixelRatio of PIXEL_RATIOS) {
        const rects = drawnContent(
          render(tree, viewport, pixelRatio)
        ).drawings.filter(({ call }) => call === "rect");
        // Millimetres of the page times the pixels asked for each of them:
        // the view the page is shown with has left no trace.
        const [clip, turned, corner, hidden] = rects;
        expect(rects).toHaveLength(4);
        expectPoints(
          clip?.points ?? [],
          corners({ x: 0, y: 0, ...PORTRAIT }),
          pixelRatio
        );
        expectPoints(turned?.points ?? [], itemCorners(TURNED), pixelRatio);
        expectPoints(corner?.points ?? [], corners(CORNER), pixelRatio);
        expectPoints(hidden?.points ?? [], corners(HIDDEN), pixelRatio);
      }
    }
  });

  it("draws a node hidden on the stage, and leaves it hidden", () => {
    const tree = mount();
    const hidden = tree.content.getChildren(node => !node.visible());
    expect(hidden).toHaveLength(1);
    render(tree, ZOOMED, 2);
    expect(hidden[0]?.visible()).toBe(false);
    expect(tree.content.getChildren(node => node.visible())).toHaveLength(2);
  });
});
