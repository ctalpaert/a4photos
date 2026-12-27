import Konva from "konva";
import { beforeAll, describe, expect, it } from "vitest";

import { TEXT_LINE_HEIGHT } from "../constants";
import { itemCorners, pageSize, ptToMm } from "../geometry";
import type { PhotoItem, TextItem } from "../types";
import {
  contentClipConfig,
  itemFrameConfig,
  photoNodeConfig,
  settledTextFrame,
  textNodeConfig
} from "./item-nodes";
import { installFakeCanvas } from "./testing/fake-canvas";

// The expected objects are written out: they are what the editor gave its
// nodes before these functions were shared with the export. A change here
// changes what is on the screen and what is printed, together.

const PHOTO: PhotoItem = {
  id: "photo-1",
  type: "photo",
  assetId: "asset-1",
  x: 80,
  y: 120,
  width: 60,
  height: 45,
  rotation: 33.3,
  crop: { x: 100.5, y: 50.25, width: 2000, height: 1500 }
};

const TEXT: TextItem = {
  id: "text-1",
  type: "text",
  x: 105,
  y: 40,
  width: 100,
  height: 10.16,
  rotation: -15,
  text: "Summer in Brittany",
  fontFamily: "Noto Serif",
  fontSize: 24,
  color: "#aa3311",
  align: "center",
  bold: true,
  italic: false
};

/** 24 pt in millimetres. */
const EM = ptToMm(24);

beforeAll(installFakeCanvas);

describe("itemFrameConfig", () => {
  it("places a node by the centre of its item, in millimetres", () => {
    expect(itemFrameConfig(PHOTO)).toEqual({
      id: "photo-1",
      name: "item",
      x: 80,
      y: 120,
      offsetX: 30,
      offsetY: 22.5,
      rotation: 33.3
    });
  });

  it("gives the offset in the units the node is laid out in", () => {
    expect(itemFrameConfig(TEXT, 16)).toEqual({
      id: "text-1",
      name: "item",
      x: 105,
      y: 40,
      offsetX: 800,
      offsetY: 81.28,
      rotation: -15
    });
  });

  it("puts the corners of the node where the item has them", () => {
    const node = new Konva.Rect({
      ...itemFrameConfig(PHOTO),
      width: PHOTO.width,
      height: PHOTO.height
    });
    const transform = node.getAbsoluteTransform();
    const corners = [
      { x: 0, y: 0 },
      { x: PHOTO.width, y: 0 },
      { x: PHOTO.width, y: PHOTO.height },
      { x: 0, y: PHOTO.height }
    ].map(point => transform.point(point));
    for (const [index, corner] of itemCorners(PHOTO).entries()) {
      expect(corners[index]?.x).toBeCloseTo(corner.x, 9);
      expect(corners[index]?.y).toBeCloseTo(corner.y, 9);
    }
    node.destroy();
  });
});

describe("photoNodeConfig", () => {
  it("draws the given part of the given bitmap in the frame of the item", () => {
    const image = { width: 1024, height: 768 } as ImageBitmap;
    const crop = { x: 25.5, y: 12.75, width: 508, height: 381 };
    const config = photoNodeConfig(PHOTO, { image, crop });
    expect(config).toEqual({
      id: "photo-1",
      name: "item",
      x: 80,
      y: 120,
      offsetX: 30,
      offsetY: 22.5,
      rotation: 33.3,
      width: 60,
      height: 45,
      image,
      crop: { x: 25.5, y: 12.75, width: 508, height: 381 }
    });
    expect(config.image).toBe(image);
    expect("fill" in config).toBe(false);
  });

  it("is a grey placeholder without a bitmap", () => {
    const config = photoNodeConfig(PHOTO, null);
    expect(config).toEqual({
      id: "photo-1",
      name: "item",
      x: 80,
      y: 120,
      offsetX: 30,
      offsetY: 22.5,
      rotation: 33.3,
      width: 60,
      height: 45,
      image: undefined,
      crop: { x: 100.5, y: 50.25, width: 2000, height: 1500 },
      fill: "#dde1e6"
    });
    // Konva keeps what it is given: not the object the document holds.
    expect(config.crop).not.toBe(PHOTO.crop);
  });

  it("leaves dragging to the editor", () => {
    expect("draggable" in photoNodeConfig(PHOTO, null)).toBe(false);
  });
});

describe("textNodeConfig", () => {
  it("lays the text out in sixteenths of a millimetre, scaled back", () => {
    expect(textNodeConfig(TEXT)).toEqual({
      id: "text-1",
      name: "item",
      x: 105,
      y: 40,
      offsetX: 800,
      offsetY: 81.28,
      rotation: -15,
      text: "Summer in Brittany",
      width: 1600,
      fontFamily: "Noto Serif",
      fontSize: EM * 16,
      fontStyle: "bold",
      align: "center",
      lineHeight: 1.2,
      scaleX: 1 / 16,
      scaleY: 1 / 16,
      fill: "#aa3311"
    });
  });

  it("leaves dragging and hiding to the editor", () => {
    const config = textNodeConfig(TEXT);
    expect("draggable" in config).toBe(false);
    expect("visible" in config).toBe(false);
    expect("height" in config).toBe(false);
  });
});

describe("contentClipConfig", () => {
  it("clips to the page, in millimetres", () => {
    expect(contentClipConfig(pageSize("portrait"))).toEqual({
      clipX: 0,
      clipY: 0,
      clipWidth: 210,
      clipHeight: 297
    });
    expect(contentClipConfig(pageSize("landscape"))).toEqual({
      clipX: 0,
      clipY: 0,
      clipWidth: 297,
      clipHeight: 210
    });
  });
});

// With the fake canvas a character is half an em wide: at 24 pt a 100 mm
// block holds 23 characters per line.
describe("settledTextFrame", () => {
  const LINE = EM * TEXT_LINE_HEIGHT;

  it("leaves a block that has the height of its text where it is", () => {
    const item = { ...TEXT, rotation: 0, height: LINE };
    const frame = settledTextFrame(item);
    expect(frame.width).toBe(100);
    expect(frame.height).toBeCloseTo(LINE, 9);
    expect(frame.x).toBeCloseTo(105, 9);
    expect(frame.y).toBeCloseTo(40, 9);
  });

  it("gives a block the height of its wrapped lines, from its top edge", () => {
    const item: TextItem = {
      ...TEXT,
      rotation: 0,
      height: LINE,
      text: "aaaa bbbb cccc dddd eeee ffff gggg"
    };
    const frame = settledTextFrame(item);
    expect(frame.height).toBeCloseTo(2 * LINE, 9);
    expect(frame.x).toBeCloseTo(105, 9);
    // The top edge has not moved: the centre is half a line lower.
    expect(frame.y - frame.height / 2).toBeCloseTo(40 - LINE / 2, 9);
  });

  it("keeps the top edge of a turned block", () => {
    const item: TextItem = {
      ...TEXT,
      rotation: 90,
      height: LINE,
      text: "aaaa bbbb cccc dddd eeee ffff gggg"
    };
    const frame = settledTextFrame(item);
    // Turned a quarter clockwise, the block grows to the left on the page.
    expect(frame.x).toBeCloseTo(105 - LINE / 2, 9);
    expect(frame.y).toBeCloseTo(40, 9);
  });

  it("widens a block too narrow for one character of its size", () => {
    const item: TextItem = { ...TEXT, rotation: 0, fontSize: 72, width: 5 };
    const frame = settledTextFrame(item);
    expect(frame.width).toBeCloseTo(ptToMm(72), 9);
    expect(frame.height).toBeGreaterThan(0);
  });

  it("gives exactly what the editor writes back to the document", () => {
    expect(Object.keys(settledTextFrame(TEXT)).sort()).toEqual([
      "height",
      "width",
      "x",
      "y"
    ]);
  });
});
