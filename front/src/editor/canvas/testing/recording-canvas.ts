import Konva from "konva";

import type { Point } from "../../types";

/** A 2D transform as the canvas API writes it: a, b, c, d, e, f. */
type Matrix = readonly [number, number, number, number, number, number];

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** What one drawing call put on a canvas. */
export interface Drawing {
  call: "rect" | "fillRect" | "drawImage";
  /**
   * Where it went, in pixels of the canvas, its transform applied: the four
   * corners of a rectangle, clockwise from its origin, or the corner an
   * image was drawn from.
   */
  points: Point[];
  /** The canvas that was drawn, for an image. */
  source?: RecordingCanvas;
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

  // As in a browser: a canvas given a size is a new, blank one.
  function reset(): void {
    matrix = IDENTITY;
    saved = [];
    drawings = [];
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
    // Konva reads pixels back and measures text when it starts; neither
    // matters to where things are drawn.
    getImageData: () => ({ data: new Uint8ClampedArray(400) }),
    measureText: () => ({ width: 0 }),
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
      drawings.push({ call: "fillRect", points: corners(x, y, w, h) });
    },
    drawImage(source: RecordingCanvas, x: number, y: number) {
      drawings.push({
        call: "drawImage",
        points: [transformPoint(matrix, x, y)],
        source
      });
    }
  };

  const context = new Proxy<Record<string | symbol, unknown>>(
    {},
    {
      get(state, property) {
        if (typeof property === "string" && property in methods) {
          return methods[property];
        }
        if (property in state) return state[property];
        // Every other call is accepted and does nothing.
        return () => undefined;
      }
    }
  );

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
