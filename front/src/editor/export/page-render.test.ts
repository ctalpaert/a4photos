import Konva from "konva";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isAbortError } from "../../services/abort";
import {
  contentClipConfig,
  settledTextFrame,
  textNodeConfig
} from "../canvas/item-nodes";
import {
  createRecordingCanvas,
  installRecordingCanvas
} from "../canvas/testing/recording-canvas";
import type {
  Drawing,
  RecordingCanvas
} from "../canvas/testing/recording-canvas";
import {
  EXPORT_JPEG_QUALITY,
  EXPORT_PIXELS_PER_MM,
  TEXT_LINE_HEIGHT
} from "../constants";
import { itemCorners, pageSize, ptToMm } from "../geometry";
import type {
  Asset,
  Item,
  Page,
  PhotoItem,
  Point,
  Size,
  TextItem
} from "../types";
import { drawPage, PageRenderError, renderPageJpeg } from "./page-render";
import type { DrawnPage, PageRenderDeps } from "./page-render";
import {
  cropInDecoded,
  photoDecodePlan,
  PhotoSizeMismatch
} from "./photo-decode";
import type { PhotoDecodePlan } from "./photo-decode";

// The pages are drawn by a real Konva, on canvases that draw nothing and
// remember what they were asked: where an image or a text ends up in the
// rendering is checked to the pixel, without a browser.

const PPM = EXPORT_PIXELS_PER_MM;

/** Like a real bitmap, it has no size any more once closed. */
class FakeBitmap {
  closes = 0;

  constructor(
    private readonly size: Size,
    readonly assetId: string
  ) {}

  get width(): number {
    return this.closes > 0 ? 0 : this.size.width;
  }

  get height(): number {
    return this.closes > 0 ? 0 : this.size.height;
  }

  close(): void {
    this.closes++;
    log.push(`close ${this.assetId}`);
  }
}

/** What happened, in order: decodes, closes, fonts. */
let log: string[];
let bitmaps: FakeBitmap[];
let assets: Map<string, Asset>;
/** What each decode was asked for. */
let plans: { assetId: string; plan: PhotoDecodePlan }[];
/** Decodes of an asset that fail before one succeeds. */
let decodeFailures: Map<string, unknown[]>;
/** Stands for a web view that ignores the size it is asked for. */
let ignoreResize: boolean;
let drawnPages: DrawnPage[];
let stagesBefore: number;

function tick(): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, 0));
}

function asset(id: string, width = 4032, height = 3024): Asset {
  const one: Asset = {
    id,
    blob: new Blob([id]),
    width,
    height,
    name: `${id}.jpg`,
    source: "device"
  };
  assets.set(id, one);
  return one;
}

function deps(overrides: Partial<PageRenderDeps> = {}): PageRenderDeps {
  return {
    getAsset: id => assets.get(id),
    async decodePhoto(one, plan) {
      log.push(`decode ${one.id}`);
      plans.push({ assetId: one.id, plan });
      // Decoding takes time: whatever may run meanwhile does.
      await tick();
      const failures = decodeFailures.get(one.id);
      if (failures?.length) throw failures.shift();
      const bitmap = new FakeBitmap(
        ignoreResize ? plan.region : plan.size,
        one.id
      );
      bitmaps.push(bitmap);
      log.push(`decoded ${one.id}`);
      return bitmap as unknown as ImageBitmap;
    },
    async loadFonts(item) {
      log.push(`fonts ${item.id}`);
      await tick();
      log.push(`fonts loaded ${item.id}`);
    },
    encodeJpeg: async () => new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
    ...overrides
  };
}

function photo(overrides: Partial<PhotoItem> = {}): PhotoItem {
  return {
    id: "photo",
    type: "photo",
    assetId: "beach",
    x: 80,
    y: 120,
    width: 100,
    height: 75,
    rotation: 0,
    crop: { x: 0, y: 0, width: 4032, height: 3024 },
    ...overrides
  };
}

function text(overrides: Partial<TextItem> = {}): TextItem {
  return {
    id: "text",
    type: "text",
    x: 100,
    y: 200,
    width: 100,
    height: ptToMm(24) * TEXT_LINE_HEIGHT,
    rotation: 0,
    text: "Hello",
    fontFamily: "Roboto",
    fontSize: 24,
    color: "#222222",
    align: "left",
    bold: false,
    italic: false,
    ...overrides
  };
}

function page(
  items: Item[],
  orientation: Page["orientation"] = "portrait"
): Page {
  return { id: "page", orientation, items };
}

async function draw(
  one: Page,
  overrides: Partial<PageRenderDeps> = {},
  options: Parameters<typeof drawPage>[2] = {}
): Promise<RecordingCanvas> {
  const drawn = await drawPage(one, deps(overrides), options);
  drawnPages.push(drawn);
  return drawn.canvas as unknown as RecordingCanvas;
}

function corners(size: Size): Point[] {
  return [
    { x: 0, y: 0 },
    { x: size.width, y: 0 },
    { x: size.width, y: size.height },
    { x: 0, y: size.height }
  ];
}

function expectPoints(
  actual: Point[] | undefined,
  expected: Point[],
  factor = 1
): void {
  expect(actual).toHaveLength(expected.length);
  for (const [index, point] of expected.entries()) {
    expect(actual?.[index]?.x).toBeCloseTo(point.x * factor, 6);
    expect(actual?.[index]?.y).toBeCloseTo(point.y * factor, 6);
  }
}

/** What was put on the page after its ground, without the clips. */
function itemDrawings(canvas: RecordingCanvas): Drawing[] {
  return canvas.drawings.slice(1).filter(({ call }) => call !== "rect");
}

function isClipOf(drawing: Drawing | undefined, size: Size): boolean {
  const expected = corners(size);
  return (
    drawing?.call === "rect" &&
    drawing.points.every(
      (point, index) =>
        Math.abs(point.x - (expected[index]?.x ?? NaN) * PPM) < 1e-6 &&
        Math.abs(point.y - (expected[index]?.y ?? NaN) * PPM) < 1e-6
    )
  );
}

/**
 * Everything drawn but the clips of the page, after checking that each
 * thing drawn on the page came right after one. Konva draws the layer again
 * at the frame after a node was added: by then the node is gone, and all
 * that draw leaves is one more clip, wherever the frame falls.
 */
function clippedDrawings(canvas: RecordingCanvas, size: Size): Drawing[] {
  const { drawings } = canvas;
  for (const [index, drawing] of drawings.entries()) {
    if (index === 0 || drawing.call === "rect") continue;
    const before = drawings[index - 1];
    // A text is several lines under one clip.
    expect(
      isClipOf(before, size) ||
        (drawing.call === "fillText" && before?.call === "fillText")
    ).toBe(true);
  }
  return drawings.filter(drawing => !isClipOf(drawing, size));
}

function expectAbort(error: unknown): void {
  expect(isAbortError(error)).toBe(true);
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("the promise did not reject");
}

beforeEach(() => {
  installRecordingCanvas();
  log = [];
  bitmaps = [];
  assets = new Map();
  plans = [];
  decodeFailures = new Map();
  ignoreResize = false;
  drawnPages = [];
  stagesBefore = Konva.stages.length;
  asset("beach");
});

afterEach(() => {
  for (const drawn of drawnPages) drawn.release();
  vi.restoreAllMocks();
  // Whatever the test, nothing of a page outlives it.
  expect(Konva.stages).toHaveLength(stagesBefore);
});

describe("drawPage: the page", () => {
  it("is 2480 by 3508 pixels at 300 dpi", async () => {
    const drawn = await drawPage(page([]), deps());
    drawnPages.push(drawn);
    expect([drawn.canvas.width, drawn.canvas.height]).toEqual([2480, 3508]);
    expect([drawn.width, drawn.height]).toEqual([2480, 3508]);
    expect([drawn.widthMm, drawn.heightMm]).toEqual([210, 297]);
  });

  it("is 3508 by 2480 pixels in landscape", async () => {
    const drawn = await drawPage(page([], "landscape"), deps());
    drawnPages.push(drawn);
    expect([drawn.canvas.width, drawn.canvas.height]).toEqual([3508, 2480]);
    expect([drawn.width, drawn.height]).toEqual([3508, 2480]);
    expect([drawn.widthMm, drawn.heightMm]).toEqual([297, 210]);
  });

  it("follows the resolution asked for", async () => {
    const canvas = await draw(page([]), {}, { pixelsPerMm: 150 / 25.4 });
    expect([canvas.width, canvas.height]).toEqual([1240, 1754]);
  });

  it("is a white ground and nothing else when it has no item", async () => {
    const canvas = await draw(page([]));
    expect(canvas.drawings).toHaveLength(1);
    const [ground] = canvas.drawings;
    expect(ground?.call).toBe("rect");
    // Every pixel of the bitmap, the fraction of a pixel a page ends on
    // included: nothing stays clear.
    expect(ground?.points[0]).toEqual({ x: 0, y: 0 });
    expect(ground?.points[2]?.x).toBeGreaterThanOrEqual(canvas.width);
    expect(ground?.points[2]?.y).toBeGreaterThanOrEqual(canvas.height);
    expect(ground?.points[2]?.x).toBeLessThan(canvas.width + 1);
    expect(ground?.points[2]?.y).toBeLessThan(canvas.height + 1);
    expect(log).toEqual([]);
  });

  it("covers the whole bitmap of a landscape page too", async () => {
    const canvas = await draw(page([], "landscape"));
    const [ground] = canvas.drawings;
    expect(ground?.points[2]?.x).toBeGreaterThanOrEqual(3508);
    expect(ground?.points[2]?.y).toBeGreaterThanOrEqual(2480);
  });

  it("allocates one canvas, and none to pick from", async () => {
    await draw(page([photo(), text()]));
    const stage = Konva.stages.at(-1);
    expect(stage?.getLayers()).toHaveLength(1);
    const layer = stage?.getLayers()[0];
    expect(layer?.listening()).toBe(false);
    expect(layer?.getHitCanvas().getWidth()).toBe(0);
    expect(layer?.getHitCanvas().getHeight()).toBe(0);
    // The nodes are gone as soon as they are drawn.
    expect(layer?.find("Image")).toHaveLength(0);
    expect(layer?.find("Text")).toHaveLength(0);
    expect(layer?.find("Rect")).toHaveLength(0);
  });

  it("gives the canvas back when released, once", async () => {
    const drawn = await drawPage(page([photo()]), deps());
    expect(Konva.stages).toHaveLength(stagesBefore + 1);
    drawn.release();
    expect([drawn.canvas.width, drawn.canvas.height]).toEqual([0, 0]);
    expect(Konva.stages).toHaveLength(stagesBefore);
    expect(() => drawn.release()).not.toThrow();
  });

  it("gives the stage the element a browser needs, when there is one", async () => {
    const created = vi.fn(() => undefined);
    await draw(page([]), { createContainer: created });
    expect(created).toHaveBeenCalledTimes(1);
  });
});

describe("drawPage: photos", () => {
  it.each([0, 90, 33.3, -120])(
    "puts a cropped photo turned by %s degrees at its pixels",
    async rotation => {
      const item = photo({
        rotation,
        x: 90,
        y: 130,
        width: 80,
        height: 40,
        crop: { x: 500.5, y: 300.25, width: 3000, height: 1500 }
      });
      const canvas = await draw(page([item]));
      const drawings = itemDrawings(canvas);
      expect(drawings).toHaveLength(1);
      const [image] = drawings;
      expect(image?.call).toBe("drawImage");
      expect(image?.source).toBe(bitmaps[0]);

      // The frame of the item, corner for corner, at 300 dpi.
      expectPoints(image?.points, itemCorners(item), PPM);

      // What is shown of the bitmap is the crop of the item, in its pixels.
      const plan = photoDecodePlan(item, { width: 4032, height: 3024 }, PPM);
      const expected = cropInDecoded(item.crop, plan, plan.size);
      expect(image?.sourceRect?.x).toBeCloseTo(expected.x, 9);
      expect(image?.sourceRect?.y).toBeCloseTo(expected.y, 9);
      expect(image?.sourceRect?.width).toBeCloseTo(expected.width, 9);
      expect(image?.sourceRect?.height).toBeCloseTo(expected.height, 9);
    }
  );

  it("asks for what the frame needs of the original, and no more", async () => {
    const whole = photo({ id: "whole" });
    const cropped = photo({
      id: "cropped",
      width: 50,
      height: 75,
      crop: { x: 2016.3, y: 0, width: 2015.7, height: 3024 }
    });
    // Larger on the page than the original has pixels for at 300 dpi.
    const large = photo({ id: "large", width: 400, height: 300 });
    await draw(page([whole, cropped, large]));

    expect(plans).toEqual([
      {
        assetId: "beach",
        plan: {
          region: { x: 0, y: 0, width: 4032, height: 3024 },
          size: { width: 1181, height: 886 }
        }
      },
      {
        assetId: "beach",
        plan: {
          region: { x: 2016, y: 0, width: 2016, height: 3024 },
          size: { width: 591, height: 886 }
        }
      },
      {
        assetId: "beach",
        plan: {
          region: { x: 0, y: 0, width: 4032, height: 3024 },
          size: { width: 4032, height: 3024 }
        }
      }
    ]);
    for (const [index, item] of [whole, cropped, large].entries()) {
      expect(plans[index]?.plan).toEqual(
        photoDecodePlan(item, { width: 4032, height: 3024 }, PPM)
      );
    }
  });

  it("asks for less at a lower resolution", async () => {
    await draw(page([photo()]), {}, { pixelsPerMm: 150 / 25.4 });
    expect(plans[0]?.plan.size).toEqual({ width: 591, height: 443 });
  });

  it("shows the same part of a bitmap that came back at another size", async () => {
    ignoreResize = true;
    const item = photo({
      crop: { x: 1000.4, y: 500.6, width: 2000, height: 1500 }
    });
    const canvas = await draw(page([item]));
    const [image] = itemDrawings(canvas);
    expectPoints(image?.points, itemCorners(item), PPM);
    // The region is 1000 to 3001 and 500 to 2001, at its own size.
    expect([bitmaps[0]?.closes, image?.source]).toEqual([1, bitmaps[0]]);
    expect(image?.sourceRect?.x).toBeCloseTo(0.4, 9);
    expect(image?.sourceRect?.y).toBeCloseTo(0.6, 9);
    expect(image?.sourceRect?.width).toBeCloseTo(2000, 9);
    expect(image?.sourceRect?.height).toBeCloseTo(1500, 9);
  });

  it("decodes one photo at a time, and closes each before the next", async () => {
    asset("forest", 3000, 2000);
    asset("lake", 1200, 1600);
    const canvas = await draw(
      page([
        photo({ id: "a", assetId: "beach" }),
        photo({
          id: "b",
          assetId: "forest",
          crop: { x: 0, y: 0, width: 3000, height: 2000 }
        }),
        photo({
          id: "c",
          assetId: "lake",
          crop: { x: 0, y: 0, width: 1200, height: 1600 }
        }),
        // The same photo twice on a page is decoded twice: nothing is kept.
        photo({ id: "d", assetId: "beach", x: 150 })
      ])
    );
    expect(log).toEqual([
      "decode beach",
      "decoded beach",
      "close beach",
      "decode forest",
      "decoded forest",
      "close forest",
      "decode lake",
      "decoded lake",
      "close lake",
      "decode beach",
      "decoded beach",
      "close beach"
    ]);
    expect(bitmaps.map(bitmap => bitmap.closes)).toEqual([1, 1, 1, 1]);
    expect(itemDrawings(canvas).map(({ source }) => source)).toEqual(bitmaps);
  });

  it("draws a photo that is partly off the page, clipped to the page", async () => {
    const item = photo({ x: 200, y: 290, rotation: 20 });
    const canvas = await draw(page([item]));
    const [ground, image, ...others] = clippedDrawings(
      canvas,
      pageSize("portrait")
    );
    expect(ground?.call).toBe("rect");
    expect(others).toEqual([]);
    // Drawn where it is, beyond the edge: the clip set before it cuts it.
    expect(image?.call).toBe("drawImage");
    expectPoints(image?.points, itemCorners(item), PPM);
    expect(contentClipConfig(pageSize("portrait"))).toEqual({
      clipX: 0,
      clipY: 0,
      clipWidth: 210,
      clipHeight: 297
    });
  });

  it("clips a landscape page to its own size", async () => {
    const item = photo({ x: 290, y: 100 });
    const canvas = await draw(page([item], "landscape"));
    const [, image] = clippedDrawings(canvas, { width: 297, height: 210 });
    expect(image?.call).toBe("drawImage");
    expectPoints(image?.points, itemCorners(item), PPM);
  });

  it("never draws the placeholder of a photo", async () => {
    const canvas = await draw(page([photo(), photo({ id: "second" })]));
    // A ground, then the images: a placeholder would be a rectangle of the
    // frame, filled.
    expect(
      clippedDrawings(canvas, pageSize("portrait")).map(({ call }) => call)
    ).toEqual(["rect", "drawImage", "drawImage"]);
  });
});

describe("drawPage: text", () => {
  /** What the editor draws for an item, in a tree built as it builds its own. */
  function editorDrawings(item: TextItem, size: Size): Drawing[] {
    const stage = new Konva.Stage({
      width: size.width * PPM + 1,
      height: size.height * PPM + 1
    } as Konva.StageConfig);
    try {
      const layer = new Konva.Layer();
      layer.getCanvas().setPixelRatio(1);
      stage.add(layer);
      // The viewport of the editor: here a zoom of 300 dpi on a screen of
      // density 1.
      const root = new Konva.Group({ x: 0, y: 0, scaleX: PPM, scaleY: PPM });
      const content = new Konva.Group({
        ...contentClipConfig(size),
        listening: true
      });
      layer.add(root);
      root.add(content);
      // The editor writes the settled frame back to the item before this.
      const settled = { ...item, ...settledTextFrame(item) };
      content.add(
        new Konva.Text({
          ...textNodeConfig(settled),
          draggable: true,
          visible: true
        })
      );
      layer.draw();
      const canvas =
        layer.getNativeCanvasElement() as unknown as RecordingCanvas;
      return canvas.drawings.filter(({ call }) => call === "fillText");
    } finally {
      stage.destroy();
    }
  }

  const WRAPPED = "aaaa bbbb cccc dddd eeee ffff gggg";
  const EM = ptToMm(24);

  it.each([
    text({ text: WRAPPED }),
    text({ text: WRAPPED, align: "center", bold: true, italic: true }),
    text({
      text: WRAPPED,
      align: "right",
      rotation: 33.3,
      fontFamily: "Caveat",
      fontSize: 36,
      color: "#aa3311"
    }),
    text({
      text: "One\n\nThree, after an empty line",
      rotation: -90,
      fontFamily: "Noto Serif",
      italic: true,
      width: 60
    }),
    // A height the editor never brought up to date: a page it did not show.
    text({ text: WRAPPED, height: 1, rotation: 15, fontSize: 48 }),
    // Too narrow for its font size.
    text({ text: "Wide", width: 5, fontSize: 72 })
  ])("draws text $# as the editor does", async item => {
    const canvas = await draw(page([item]));
    const drawn = itemDrawings(canvas);
    const expected = editorDrawings(item, pageSize("portrait"));
    expect(expected.length).toBeGreaterThan(0);
    expect(drawn).toHaveLength(expected.length);
    for (const [index, line] of expected.entries()) {
      expect(drawn[index]?.call).toBe("fillText");
      // The same lines: the text wraps where it wraps on the screen.
      expect(drawn[index]?.text).toBe(line.text);
      expect(drawn[index]?.font).toBe(line.font);
      expect(drawn[index]?.fillStyle).toBe(line.fillStyle);
      expectPoints(drawn[index]?.points, line.points);
    }
  });

  it("wraps at the width of the block, in the font of the item", async () => {
    // A character is half an em wide here: 23 fit in 100 mm at 24 pt.
    const item = text({
      text: WRAPPED,
      fontFamily: "Noto Serif",
      bold: true,
      italic: true,
      color: "#123456"
    });
    const canvas = await draw(page([item]));
    const lines = itemDrawings(canvas);
    expect(lines.map(line => line.text)).toEqual([
      "aaaa bbbb cccc dddd",
      "eeee ffff gggg"
    ]);
    for (const line of lines) {
      // Laid out in sixteenths of a millimetre: see TEXT_UNITS_PER_MM.
      expect(line.font).toBe(`italic bold normal ${EM * 16}px "Noto Serif"`);
      expect(line.fillStyle).toBe("#123456");
    }
    // One line under the other, 1.2 em apart.
    const [first, second] = lines;
    expect(second?.points[0]?.x).toBeCloseTo(first?.points[0]?.x ?? NaN, 6);
    expect(
      (second?.points[0]?.y ?? NaN) - (first?.points[0]?.y ?? NaN)
    ).toBeCloseTo(EM * TEXT_LINE_HEIGHT * PPM, 6);
  });

  it.each([
    ["left", 0],
    ["center", 0.5],
    ["right", 1]
  ] as const)(
    "aligns the lines to the %s of the block",
    async (align, share) => {
      const item = text({ text: WRAPPED, align });
      const canvas = await draw(page([item]));
      const [first, second] = itemDrawings(canvas);
      const left = item.x - item.width / 2;
      // 19 and 14 characters of half an em.
      expect(first?.points[0]?.x).toBeCloseTo(
        (left + (item.width - 19 * 0.5 * EM) * share) * PPM,
        6
      );
      expect(second?.points[0]?.x).toBeCloseTo(
        (left + (item.width - 14 * 0.5 * EM) * share) * PPM,
        6
      );
    }
  );

  it("keeps the first line where it is when the recorded height is wrong", async () => {
    const settled = text({ text: WRAPPED });
    const top = settled.y - settled.height / 2;
    const reference = itemDrawings(
      await draw(
        page([
          {
            ...settled,
            y: top + EM * TEXT_LINE_HEIGHT,
            height: 2 * EM * TEXT_LINE_HEIGHT
          }
        ])
      )
    );
    // One line recorded for a text of two: the block grows downwards.
    const stale = itemDrawings(await draw(page([settled])));
    expect(stale).toHaveLength(2);
    for (const [index, line] of reference.entries()) {
      expectPoints(stale[index]?.points, line.points);
    }
  });

  it("waits for the fonts of a text before it lays it out", async () => {
    const created = vi.spyOn(Konva, "Text");
    const loaded = vi.fn();
    const item = text({ text: "Привет" });
    await draw(page([item]), {
      async loadFonts(one) {
        expect(one).toBe(item);
        await tick();
        await tick();
        loaded();
      }
    });
    expect(loaded).toHaveBeenCalledTimes(1);
    expect(created).toHaveBeenCalled();
    expect(loaded.mock.invocationCallOrder[0]).toBeLessThan(
      created.mock.invocationCallOrder[0] ?? 0
    );
  });

  it("asks for the fonts of every text, and of nothing else", async () => {
    await draw(
      page([text({ id: "one" }), photo(), text({ id: "two", bold: true })])
    );
    expect(log.filter(entry => entry.startsWith("fonts "))).toEqual([
      "fonts one",
      "fonts loaded one",
      "fonts two",
      "fonts loaded two"
    ]);
  });

  it("draws nothing for a text without a character", async () => {
    const canvas = await draw(page([text({ text: "" })]));
    expect(itemDrawings(canvas)).toEqual([]);
  });
});

describe("drawPage: the whole page", () => {
  it("stacks the items in the order of the array", async () => {
    asset("forest", 3000, 2000);
    const canvas = await draw(
      page([
        photo({ id: "back" }),
        text({ id: "middle", text: "Between" }),
        photo({
          id: "front",
          assetId: "forest",
          crop: { x: 0, y: 0, width: 3000, height: 2000 }
        }),
        text({ id: "top", text: "Over" })
      ])
    );
    const drawn = itemDrawings(canvas);
    expect(drawn.map(({ call, text: line }) => line ?? call)).toEqual([
      "drawImage",
      "Between",
      "drawImage",
      "Over"
    ]);
    expect(drawn[0]?.source).toBe(bitmaps[0]);
    expect(drawn[2]?.source).toBe(bitmaps[1]);
    expect(log).toEqual([
      "decode beach",
      "decoded beach",
      "close beach",
      "fonts middle",
      "fonts loaded middle",
      "decode forest",
      "decoded forest",
      "close forest",
      "fonts top",
      "fonts loaded top"
    ]);
  });

  it("draws the ground, the items under the clip of the page, and nothing else", async () => {
    const canvas = await draw(page([photo(), text({ text: "Caption" })]));
    expect(
      clippedDrawings(canvas, pageSize("portrait")).map(({ call }) => call)
    ).toEqual(["rect", "drawImage", "fillText"]);
    expect(canvas.drawings[0]?.call).toBe("rect");
    expect(isClipOf(canvas.drawings[0], pageSize("portrait"))).toBe(false);
  });

  it("draws no item a second time when a frame comes", async () => {
    const drawn = await drawPage(page([photo(), text()]), deps());
    drawnPages.push(drawn);
    const canvas = drawn.canvas as unknown as RecordingCanvas;
    const before = itemDrawings(canvas).length;
    // Konva draws a layer again at the frame after a node was added to it.
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(itemDrawings(canvas)).toHaveLength(before);
    expect(before).toBe(2);
  });

  it("does not need the stage of the editor, its zoom or its page", async () => {
    // Another stage, zoomed on something else, is left as it is.
    const other = new Konva.Stage({
      width: 300,
      height: 200
    } as Konva.StageConfig);
    const layer = new Konva.Layer();
    other.add(layer);
    layer.add(new Konva.Group({ x: -500, y: 40, scaleX: 7.3, scaleY: 7.3 }));
    try {
      const item = photo({ rotation: 45 });
      const canvas = await draw(page([item]));
      expectPoints(itemDrawings(canvas)[0]?.points, itemCorners(item), PPM);
      expect(other.getLayers()[0]?.getChildren()).toHaveLength(1);
    } finally {
      other.destroy();
    }
  });
});

describe("drawPage: failures", () => {
  it("names the item whose photo is not registered", async () => {
    const error = await rejection(
      drawPage(
        page([photo(), photo({ id: "orphan", assetId: "gone" })]),
        deps()
      )
    );
    expect(error).toBeInstanceOf(PageRenderError);
    expect(error).toMatchObject({
      kind: "photo-missing",
      itemId: "orphan",
      assetId: "gone"
    });
    // The photo before it was drawn and closed.
    expect(bitmaps.map(bitmap => bitmap.closes)).toEqual([1]);
  });

  it("tries the decode of a photo a second time", async () => {
    decodeFailures.set("beach", [new Error("out of memory")]);
    const canvas = await draw(page([photo()]));
    expect(itemDrawings(canvas)).toHaveLength(1);
    expect(log).toEqual([
      "decode beach",
      "decode beach",
      "decoded beach",
      "close beach"
    ]);
  });

  it("names the item whose photo cannot be decoded twice in a row", async () => {
    const cause = new Error("still out of memory");
    decodeFailures.set("beach", [new Error("out of memory"), cause]);
    const error = await rejection(
      drawPage(page([text(), photo({ id: "broken" })]), deps())
    );
    expect(error).toBeInstanceOf(PageRenderError);
    expect(error).toMatchObject({
      kind: "photo-unreadable",
      itemId: "broken",
      assetId: "beach",
      cause
    });
    expect(plans).toHaveLength(2);
  });

  it("does not try again a photo that is not the size recorded", async () => {
    const cause = new PhotoSizeMismatch(
      { width: 4032, height: 3024 },
      { width: 3024, height: 4032 }
    );
    decodeFailures.set("beach", [cause]);
    const error = await rejection(drawPage(page([photo()]), deps()));
    expect(error).toMatchObject({
      kind: "photo-unreadable",
      itemId: "photo",
      assetId: "beach",
      cause
    });
    expect(plans).toHaveLength(1);
  });

  it("takes a bitmap that came back closed for a failed decode", async () => {
    const error = await rejection(
      drawPage(
        page([photo()]),
        deps({
          async decodePhoto(one, plan) {
            plans.push({ assetId: one.id, plan });
            return { width: 0, height: 0, close() {} } as ImageBitmap;
          }
        })
      )
    );
    expect(error).toMatchObject({ kind: "photo-unreadable", itemId: "photo" });
    expect(plans).toHaveLength(2);
  });

  it("fails when nothing shows on the canvas it was given", async () => {
    // A canvas the web view could not allocate takes every call and stays
    // clear.
    Konva.setCanvasBackend({
      name: "unallocated",
      createCanvas: () => {
        const canvas = createRecordingCanvas();
        const context = canvas.getContext() as Record<string, unknown>;
        const blank = new Proxy(context, {
          get: (target, property: string) =>
            property === "getImageData"
              ? () => ({ data: new Uint8ClampedArray(4) })
              : target[property],
          set: (target, property: string, value) => {
            target[property] = value;
            return true;
          }
        });
        return Object.assign(canvas, {
          getContext: () => blank
        }) as unknown as HTMLCanvasElement;
      }
    });
    const error = await rejection(drawPage(page([photo()]), deps()));
    expect(error).toBeInstanceOf(PageRenderError);
    expect(error).toMatchObject({ kind: "canvas" });
    // Before anything was decoded for it.
    expect(log).toEqual([]);
  });

  it("fails when the canvas does not come out at the size of the page", async () => {
    // A web view that caps the size of a canvas.
    Konva.setCanvasBackend({
      name: "capped",
      createCanvas: () => {
        const canvas = createRecordingCanvas();
        return new Proxy(canvas, {
          get: (target, property: keyof RecordingCanvas) =>
            property === "width" || property === "height"
              ? Math.min(target[property], 2048)
              : target[property]
        }) as unknown as HTMLCanvasElement;
      }
    });
    const error = await rejection(drawPage(page([]), deps()));
    expect(error).toMatchObject({ kind: "canvas" });
  });

  it("closes the bitmap of a photo that cannot be drawn", async () => {
    vi.spyOn(Konva.Layer.prototype, "draw").mockImplementation(function (
      this: Konva.Layer
    ) {
      if (this.find("Image").length > 0) throw new Error("cannot draw");
      // What a draw is, when it does not fail.
      this.drawScene();
      return this;
    });
    const error = await rejection(drawPage(page([photo()]), deps()));
    expect(error).toMatchObject({ kind: "canvas", itemId: "photo" });
    expect(bitmaps.map(bitmap => bitmap.closes)).toEqual([1]);
  });
});

describe("drawPage: stopping", () => {
  it("does nothing when it is stopped before it starts", async () => {
    const stop = new AbortController();
    stop.abort();
    expectAbort(
      await rejection(
        drawPage(page([photo()]), deps(), { signal: stop.signal })
      )
    );
    expect(log).toEqual([]);
  });

  it("closes the photo in hand when stopped while it decodes", async () => {
    asset("forest", 3000, 2000);
    const stop = new AbortController();
    const pending = drawPage(
      page([
        photo({ id: "a" }),
        photo({ id: "b", assetId: "forest" }),
        photo({ id: "c" })
      ]),
      deps({
        async decodePhoto(one, plan) {
          log.push(`decode ${one.id}`);
          await tick();
          // Stopped while the second photo is being decoded.
          if (one.id === "forest") stop.abort();
          const bitmap = new FakeBitmap(plan.size, one.id);
          bitmaps.push(bitmap);
          return bitmap as unknown as ImageBitmap;
        }
      }),
      { signal: stop.signal }
    );
    expectAbort(await rejection(pending));
    // The third photo was never asked for, and both bitmaps are closed.
    expect(log).toEqual([
      "decode beach",
      "close beach",
      "decode forest",
      "close forest"
    ]);
    expect(bitmaps.map(bitmap => bitmap.closes)).toEqual([1, 1]);
  });

  it("stops between two items", async () => {
    const stop = new AbortController();
    const pending = drawPage(
      page([text({ id: "one" }), photo(), text({ id: "two" })]),
      deps({
        async loadFonts(item) {
          log.push(`fonts ${item.id}`);
          await tick();
          stop.abort();
        }
      }),
      { signal: stop.signal }
    );
    expectAbort(await rejection(pending));
    expect(log).toEqual(["fonts one"]);
  });

  it("does not take a decode that failed for a stop as an unreadable photo", async () => {
    const stop = new AbortController();
    decodeFailures.set("beach", [new Error("first"), new Error("second")]);
    const pending = drawPage(
      page([photo()]),
      deps({
        async decodePhoto() {
          await tick();
          stop.abort();
          throw new Error("given up");
        }
      }),
      { signal: stop.signal }
    );
    expectAbort(await rejection(pending));
  });
});

describe("renderPageJpeg", () => {
  it("gives the JPEG of the page with its sizes, and frees the canvas", async () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]);
    let encoded: { canvas: HTMLCanvasElement; size: number[] } | undefined;
    const encodeJpeg = vi.fn(async (canvas: HTMLCanvasElement) => {
      // Still whole while it is encoded.
      encoded = { canvas, size: [canvas.width, canvas.height] };
      return jpeg;
    });
    const rendered = await renderPageJpeg(
      page([photo(), text()], "landscape"),
      deps({ encodeJpeg })
    );
    expect(rendered).toEqual({
      jpeg,
      width: 3508,
      height: 2480,
      widthMm: 297,
      heightMm: 210
    });
    expect(rendered.jpeg).toBe(jpeg);
    expect(encodeJpeg).toHaveBeenCalledExactlyOnceWith(
      encoded?.canvas,
      EXPORT_JPEG_QUALITY
    );
    expect(EXPORT_JPEG_QUALITY).toBe(0.92);
    expect(encoded?.size).toEqual([3508, 2480]);
    expect([encoded?.canvas.width, encoded?.canvas.height]).toEqual([0, 0]);
    expect(bitmaps.map(bitmap => bitmap.closes)).toEqual([1]);
  });

  it("encodes at the quality asked for", async () => {
    const encodeJpeg = vi.fn(
      async (_canvas: HTMLCanvasElement, _quality: number) =>
        new Uint8Array([1])
    );
    await renderPageJpeg(page([]), deps({ encodeJpeg }), { quality: 0.8 });
    expect(encodeJpeg.mock.calls[0]?.[1]).toBe(0.8);
  });

  it("fails as an encoding failure, and frees the canvas", async () => {
    const cause = new Error("no blob");
    let canvas: HTMLCanvasElement | undefined;
    const error = await rejection(
      renderPageJpeg(
        page([photo()]),
        deps({
          async encodeJpeg(given) {
            canvas = given;
            throw cause;
          }
        })
      )
    );
    expect(error).toBeInstanceOf(PageRenderError);
    expect(error).toMatchObject({ kind: "encode", cause });
    expect([canvas?.width, canvas?.height]).toEqual([0, 0]);
  });

  it("takes an empty JPEG for an encoding failure", async () => {
    const error = await rejection(
      renderPageJpeg(
        page([]),
        deps({ encodeJpeg: async () => new Uint8Array(0) })
      )
    );
    expect(error).toMatchObject({ kind: "encode" });
  });

  it("passes on the failure of the drawing", async () => {
    const encodeJpeg = vi.fn();
    const error = await rejection(
      renderPageJpeg(page([photo({ assetId: "gone" })]), deps({ encodeJpeg }))
    );
    expect(error).toMatchObject({ kind: "photo-missing", assetId: "gone" });
    expect(encodeJpeg).not.toHaveBeenCalled();
  });

  it("stops after the encoding, and frees the canvas", async () => {
    const stop = new AbortController();
    let canvas: HTMLCanvasElement | undefined;
    const pending = renderPageJpeg(
      page([]),
      deps({
        async encodeJpeg(given) {
          canvas = given;
          stop.abort();
          return new Uint8Array([1]);
        }
      }),
      { signal: stop.signal }
    );
    expectAbort(await rejection(pending));
    expect([canvas?.width, canvas?.height]).toEqual([0, 0]);
  });

  it("renders two hundred pages one after the other, leaving nothing behind", async () => {
    const one = page([photo(), text()]);
    let alive = 0;
    let mostAlive = 0;
    for (let index = 0; index < 200; index++) {
      await renderPageJpeg(
        one,
        deps({
          async encodeJpeg() {
            alive = Konva.stages.length - stagesBefore;
            mostAlive = Math.max(mostAlive, alive);
            return new Uint8Array([1]);
          }
        })
      );
    }
    expect(mostAlive).toBe(1);
    expect(Konva.stages).toHaveLength(stagesBefore);
    expect(bitmaps).toHaveLength(200);
    expect(bitmaps.every(bitmap => bitmap.closes === 1)).toBe(true);
  });
});
