import { beforeAll, describe, expect, it } from "vitest";

import { DEFAULT_FONT_SIZE_PT, TEXT_LINE_HEIGHT } from "../constants";
import { ptToMm } from "../geometry";
import Konva from "konva";

import {
  MAX_FONT_SIZE_PT,
  MIN_FONT_SIZE_PT,
  MIN_ITEM_SIDE_MM
} from "./constants";
import { installFakeCanvas } from "./testing/fake-canvas";
import {
  fontSizePatch,
  konvaFontStyle,
  measureTextHeight,
  minTextWidth,
  TEXT_NODE_SCALE,
  TEXT_UNITS_PER_MM,
  textLayoutConfig
} from "./text-layout";
import type { TextLayout } from "./text-layout";

// With the fake canvas a character is half an em wide: at 24 pt (8.47 mm) a
// 100 mm block holds 23 characters per line.
function layout(overrides: Partial<TextLayout> = {}): TextLayout {
  return {
    text: "Text",
    width: 100,
    fontFamily: "Roboto",
    fontSize: DEFAULT_FONT_SIZE_PT,
    bold: false,
    italic: false,
    align: "left",
    ...overrides
  };
}

const LINE = ptToMm(DEFAULT_FONT_SIZE_PT) * TEXT_LINE_HEIGHT;

beforeAll(installFakeCanvas);

describe("konvaFontStyle", () => {
  it("combines bold and italic the way Konva expects", () => {
    expect(konvaFontStyle({ bold: false, italic: false })).toBe("normal");
    expect(konvaFontStyle({ bold: true, italic: false })).toBe("bold");
    expect(konvaFontStyle({ bold: false, italic: true })).toBe("italic");
    expect(konvaFontStyle({ bold: true, italic: true })).toBe("italic bold");
  });
});

describe("textLayoutConfig", () => {
  it("expresses lengths in text units, scaled back to millimetres", () => {
    const config = textLayoutConfig(layout({ fontSize: 72 }));
    expect(config.fontSize).toBeCloseTo(25.4 * TEXT_UNITS_PER_MM, 9);
    expect(config.width).toBe(100 * TEXT_UNITS_PER_MM);
    expect(config.scaleX).toBe(TEXT_NODE_SCALE);
    expect(config.scaleY).toBe(TEXT_NODE_SCALE);
  });

  it("never gives the canvas a font size a browser would raise", () => {
    // 24 px is the largest minimum font size a Chromium user can set.
    const config = textLayoutConfig(layout({ fontSize: MIN_FONT_SIZE_PT }));
    expect(config.fontSize).toBeGreaterThanOrEqual(24);
  });

  it("passes the layout fields and leaves the height to Konva", () => {
    const config = textLayoutConfig(
      layout({ text: "Hello", fontFamily: "Noto Serif", align: "center" })
    );
    expect(config).toMatchObject({
      text: "Hello",
      fontFamily: "Noto Serif",
      fontStyle: "normal",
      align: "center",
      lineHeight: TEXT_LINE_HEIGHT
    });
    expect(config).not.toHaveProperty("height");
  });
});

describe("measureTextHeight", () => {
  it("gives a new text block exactly the height the document starts with", () => {
    // Same expression as the document store: no height is written back.
    expect(measureTextHeight(layout())).toBe(LINE);
  });

  it("counts the lines the text wraps to", () => {
    const text = "aaaa bbbb cccc dddd eeee ffff";
    expect(measureTextHeight(layout({ text }))).toBeCloseTo(2 * LINE, 9);
    expect(measureTextHeight(layout({ text, width: 50 }))).toBeCloseTo(
      3 * LINE,
      9
    );
  });

  it("counts explicit line breaks, empty lines included", () => {
    expect(measureTextHeight(layout({ text: "a\n\nb" }))).toBeCloseTo(
      3 * LINE,
      9
    );
  });

  it("follows the font size", () => {
    expect(measureTextHeight(layout({ fontSize: 48 }))).toBeCloseTo(
      2 * LINE,
      9
    );
  });

  it("is at least one line when not even a character fits", () => {
    expect(measureTextHeight(layout({ width: 1 }))).toBeCloseTo(LINE, 9);
    expect(measureTextHeight(layout({ text: "" }))).toBeCloseTo(LINE, 9);
  });
});

/** Height of the Konva node of a text, as the canvas creates it. */
function nodeHeight(item: TextLayout): number {
  const node = new Konva.Text(textLayoutConfig(item));
  const height = node.height();
  node.destroy();
  return height;
}

describe("minTextWidth", () => {
  it("is one em, and never less than the smallest side of an item", () => {
    expect(minTextWidth(72)).toBeCloseTo(25.4, 9);
    expect(minTextWidth(MIN_FONT_SIZE_PT)).toBe(MIN_ITEM_SIDE_MM);
  });

  it("always leaves room for a line, at every font size", () => {
    for (let size = MIN_FONT_SIZE_PT; size <= MAX_FONT_SIZE_PT; size++) {
      const item = layout({ text: "Hi", fontSize: size });
      expect(
        nodeHeight({ ...item, width: minTextWidth(size) })
      ).toBeGreaterThan(0);
    }
  });
});

describe("fontSizePatch", () => {
  it("only changes the size of a block that is wide enough", () => {
    expect(fontSizePatch({ width: 100 }, 36)).toEqual({
      fontSize: 36,
      width: 100
    });
  });

  it("widens a block too narrow for the new size, so that it keeps a line", () => {
    // The block of the review: 10 mm wide, two lines at 56 pt and none at 57.
    const narrow = layout({ text: "Hi", width: 10 });
    expect(nodeHeight({ ...narrow, fontSize: 56 })).toBeGreaterThan(0);
    expect(nodeHeight({ ...narrow, fontSize: 72 })).toBe(0);

    const patch = fontSizePatch(narrow, 72);
    expect(patch.width).toBeCloseTo(25.4, 9);
    expect(nodeHeight({ ...narrow, ...patch })).toBeGreaterThan(0);
  });

  it("keeps the size in range", () => {
    expect(fontSizePatch({ width: 100 }, 1).fontSize).toBe(MIN_FONT_SIZE_PT);
    expect(fontSizePatch({ width: 100 }, 999).fontSize).toBe(MAX_FONT_SIZE_PT);
  });

  it("keeps one decimal, like a size left by the resize handles", () => {
    expect(fontSizePatch({ width: 100 }, 12.345).fontSize).toBe(12.3);
    expect(fontSizePatch({ width: 100 }, 12.35).fontSize).toBe(12.4);
    expect(fontSizePatch({ width: 100 }, 24).fontSize).toBe(24);
  });
});
