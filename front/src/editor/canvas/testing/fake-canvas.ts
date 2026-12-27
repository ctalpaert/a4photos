import Konva from "konva";

/** Width of every character, as a share of the font size. */
export const FAKE_CHARACTER_WIDTH_EM = 0.5;

/** What measuring a text gives when every character has the same width. */
export function measureFakeText(
  font: unknown,
  text: string
): {
  width: number;
  fontBoundingBoxAscent: number;
  fontBoundingBoxDescent: number;
} {
  const size = Number(/([\d.]+)px/.exec(String(font))?.[1] ?? 10);
  return {
    width: text.length * size * FAKE_CHARACTER_WIDTH_EM,
    fontBoundingBoxAscent: size * 0.8,
    fontBoundingBoxDescent: size * 0.2
  };
}

function createContext(): CanvasRenderingContext2D {
  const state: Record<string | symbol, unknown> = { font: "10px sans-serif" };
  const measureText = (text: string) => measureFakeText(state.font, text);
  const getImageData = () => ({ data: new Uint8ClampedArray(400) });
  return new Proxy(state, {
    get(target, property) {
      if (property in target) return target[property];
      if (property === "measureText") return measureText;
      if (property === "getImageData") return getImageData;
      // Every drawing call is accepted and does nothing.
      return () => undefined;
    }
  }) as unknown as CanvasRenderingContext2D;
}

function createCanvas(): HTMLCanvasElement {
  const context = createContext();
  return {
    width: 0,
    height: 0,
    style: {},
    getContext: () => context
  } as unknown as HTMLCanvasElement;
}

/**
 * Lets Konva run in unit tests, where there is no browser canvas: nodes can
 * be created, laid out and transformed, and nothing is drawn. Text is
 * measured with a fixed character width, so that line breaks are predictable.
 */
export function installFakeCanvas(): void {
  Konva.setCanvasBackend({ name: "fake", createCanvas });
}
