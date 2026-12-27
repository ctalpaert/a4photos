import Konva from "konva";

import type { Point, Rect } from "../../types";
import { measureFakeText } from "./fake-canvas";

/** A 2D transform as the canvas API writes it: a, b, c, d, e, f. */
type Matrix = readonly [number, number, number, number, number, number];

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** What one drawing call put on a canvas. */
export interface Drawing {
  call: "rect" | "fillRect" | "drawImage" | "fillText";
  /**
   * Where it went, in pixels of the canvas, its transform applied: the four
   * corners of a rectangle, clockwise from its origin; the corner an image
   * was drawn from, or the four corners of the rectangle it was fitted to
   * when it was given one; the origin of a text.
   */
  points: Point[];
  /** The canvas that was drawn, for an image. */
  source?: RecordingCanvas;
  /** The part of the image that was drawn, in its pixels, when one was given. */
  sourceRect?: Rect;
  /** A text as it was drawn, with the font and the colour set at that time. */
  text?: string;
  font?: string;
  fillStyle?: string;
}

/** A canvas that draws nothing and remembers where it was asked to draw. */
export interface RecordingCanvas {
  width: number;
  height: number;
  style: Record<string, string>;
  /** Drawing calls since the canvas last got a size, in order. */
  readonly drawings: Drawing[];
  getContext(): unknown;
}

// Canvas transforms are applied to the drawing, not to the canvas: the new
// one goes after the current one.
function multiply(current: Matrix, next: Matrix): Matrix {
  return [
    current[0] * next[0] + current[2] * next[1],
    current[1] * next[0] + current[3] * next[1],
    current[0] * next[2] + current[2] * next[3],
    current[1] * next[2] + current[3] * next[3],
    current[0] * next[4] + current[2] * next[5] + current[4],
    current[1] * next[4] + current[3] * next[5] + current[5]
  ];
}

function transformPoint(matrix: Matrix, x: number, y: number): Point {
  return {
    x: matrix[0] * x + matrix[2] * y + matrix[4],
    y: matrix[1] * x + matrix[3] * y + matrix[5]
  };
}

export function createRecordingCanvas(): RecordingCanvas {
  let matrix = IDENTITY;
  let saved: Matrix[] = [];
  let width = 0;
  let height = 0;
  let drawings: Drawing[] = [];
  let filled = false;
  // What is set on the context: the font, the fill style...
  const state: Record<string | symbol, unknown> = {};

  // As in a browser: a canvas given a size is a new, blank one.
  function reset(): void {
    matrix = IDENTITY;
    saved = [];
    drawings = [];
    filled = false;
  }

  function corners(x: number, y: number, w: number, h: number): Point[] {
    return [
      transformPoint(matrix, x, y),
      transformPoint(matrix, x + w, y),
      transformPoint(matrix, x + w, y + h),
      transformPoint(matrix, x, y + h)
    ];
  }

  const methods: Record<string, unknown> = {
    // Konva reads pixels back when it starts, from canvases it only writes
    // a text on: those stay clear. A canvas something was filled on reads
    // as opaque white, the colour of a page.
    getImageData: () => ({
      data: new Uint8ClampedArray(400).fill(filled ? 255 : 0)
    }),
    // Every character has the same width, so that line breaks can be told.
    measureText: (text: string) => measureFakeText(state.font, text),
    fill() {
      filled = true;
    },
    save: () => saved.push(matrix),
    restore() {
      matrix = saved.pop() ?? matrix;
    },
    scale(x: number, y: number) {
      matrix = multiply(matrix, [x, 0, 0, y, 0, 0]);
    },
    translate(x: number, y: number) {
      matrix = multiply(matrix, [1, 0, 0, 1, x, y]);
    },
    transform(...next: Matrix) {
      matrix = multiply(matrix, next);
    },
    setTransform(...next: Matrix) {
      matrix = next;
    },
    rect(x: number, y: number, w: number, h: number) {
      drawings.push({ call: "rect", points: corners(x, y, w, h) });
    },
    fillRect(x: number, y: number, w: number, h: number) {
      filled = true;
      drawings.push({ call: "fillRect", points: corners(x, y, w, h) });
    },
    // (image, x, y) or (image, sx, sy, sw, sh, x, y, w, h), as Konva calls it.
    drawImage(source: RecordingCanvas, ...area: number[]) {
      const [a = 0, b = 0, c = 0, d = 0, x, y, w, h] = area;
      if (x === undefined || y === undefined) {
        drawings.push({
          call: "drawImage",
          points: [transformPoint(matrix, a, b)],
          source
        });
        return;
      }
      drawings.push({
        call: "drawImage",
        points: corners(x, y, w ?? 0, h ?? 0),
        source,
        sourceRect: { x: a, y: b, width: c, height: d }
      });
    },
    fillText(text: string, x: number, y: number) {
      drawings.push({
        call: "fillText",
        points: [transformPoint(matrix, x, y)],
        text,
        font: String(state.font),
        fillStyle: String(state.fillStyle)
      });
    }
  };

  const context = new Proxy(state, {
    get(target, property) {
      if (typeof property === "string" && property in methods) {
        return methods[property];
      }
      if (property in target) return target[property];
      // Every other call is accepted and does nothing.
      return () => undefined;
    }
  });

  return {
    get width() {
      return width;
    },
    set width(value) {
      width = value;
      reset();
    },
    get height() {
      return height;
    },
    set height(value) {
      height = value;
      reset();
    },
    style: {},
    get drawings() {
      return drawings;
    },
    getContext: () => context
  };
}

/**
 * Lets Konva run in unit tests on canvases that remember what is drawn on
 * them: enough to check where a node ends up in a rendering, to the pixel,
 * where there is no browser canvas to look at.
 */
export function installRecordingCanvas(): void {
  Konva.setCanvasBackend({
    name: "recording",
    createCanvas: () => createRecordingCanvas() as unknown as HTMLCanvasElement
  });
}
