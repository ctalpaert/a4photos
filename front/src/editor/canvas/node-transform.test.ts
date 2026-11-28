import Konva from "konva";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { TEXT_LINE_HEIGHT } from "../constants";
import {
  itemBounds,
  itemCorners,
  normaliseRotation,
  ptToMm,
  rotatePoint
} from "../geometry";
import type { ItemFrame, Point, Rect } from "../types";
import { bakePhotoTransform, bakeTextTransform } from "./node-transform";
import {
  anchorHitRect,
  quarterTurns,
  rotateHandleSide,
  snapTurnedBox
} from "./placement";
import { installFakeCanvas } from "./testing/fake-canvas";
import {
  TEXT_NODE_SCALE,
  TEXT_UNITS_PER_MM,
  textLayoutConfig,
  textNodeHeight
} from "./text-layout";
import { pageRectToStage, stageRectToPage } from "./viewport";

// These tests drive a real Konva Transformer, the way the editor does: the
// item node sits in a group scaled to the zoom of the page, positioned by its
// centre, and every transform step is baked back into a plain frame.

const ZOOM = 2;
const FONT_SIZE_PT = 24;
const LINE = ptToMm(FONT_SIZE_PT) * TEXT_LINE_HEIGHT;

let stage: Konva.Stage | undefined;

beforeAll(installFakeCanvas);

afterEach(() => {
  stage?.destroy();
  stage = undefined;
});

function mount<NodeType extends Konva.Shape>(
  node: NodeType,
  anchor: string
): Konva.Transformer {
  stage = new Konva.Stage({ width: 800, height: 600 } as Konva.StageConfig);
  const layer = new Konva.Layer();
  const root = new Konva.Group({ x: 50, y: 20, scaleX: ZOOM, scaleY: ZOOM });
  stage.add(layer);
  layer.add(root);
  root.add(node);
  const transformer = new Konva.Transformer({ nodes: [node] });
  layer.add(transformer);
  transformer._movingAnchorName = anchor;
  return transformer;
}

/** Frame of a node on the page, in millimetres. */
function frameOf(node: Konva.Node): ItemFrame {
  return {
    x: node.x(),
    y: node.y(),
    width: node.width() * node.scaleX(),
    height: node.height() * node.scaleY(),
    rotation: node.rotation()
  };
}

/** Resizes the transformer box, keeping its top-left corner in place. */
function resizeBox(
  transformer: Konva.Transformer,
  widthFactor: number,
  heightFactor: number
): void {
  const box = transformer._getNodeRect() as Konva.Box;
  transformer._fitNodesInto({
    ...box,
    width: box.width * widthFactor,
    height: box.height * heightFactor
  });
}

function expectPoint(actual: Point, expected: Point): void {
  expect(actual.x).toBeCloseTo(expected.x, 6);
  expect(actual.y).toBeCloseTo(expected.y, 6);
}

describe("bakePhotoTransform", () => {
  function photoNode(rotation: number): Konva.Rect {
    return new Konva.Rect({
      x: 100,
      y: 80,
      width: 40,
      height: 20,
      offsetX: 20,
      offsetY: 10,
      rotation
    });
  }

  it.each([0, 30, 90, 200])(
    "turns the scale into a size, around the same corner, at %d degrees",
    rotation => {
      const node = photoNode(rotation);
      const before = frameOf(node);
      const transformer = mount(node, "bottom-right");
      let baked: ItemFrame | undefined;
      transformer.on("transform", () => {
        baked = bakePhotoTransform(node);
      });

      resizeBox(transformer, 1.5, 1.5);

      expect(baked).toBeDefined();
      const frame = baked as ItemFrame;
      expect(frame.width).toBeCloseTo(60, 6);
      expect(frame.height).toBeCloseTo(30, 6);
      expect(normaliseRotation(frame.rotation)).toBeCloseTo(rotation, 6);
      // The corner opposite to the dragged anchor did not move on the page.
      expectPoint(itemCorners(frame)[0], itemCorners(before)[0]);

      // The node itself is a plain frame again, centred on its position.
      expect(node.scaleX()).toBe(1);
      expect(node.scaleY()).toBe(1);
      expect(frameOf(node)).toEqual(frame);
      expect(node.offsetX()).toBeCloseTo(30, 6);
      expect(node.offsetY()).toBeCloseTo(15, 6);

      // And the transformer sees the baked node where it put the box.
      const box = transformer._getNodeRect() as Konva.Box;
      expect(box.width).toBeCloseTo(60 * ZOOM, 6);
      expect(box.height).toBeCloseTo(30 * ZOOM, 6);
    }
  );

  // The editor snaps a resize in the transformer's boundBoxFunc: this checks
  // the box Konva hands over against what snapTurnedBox takes it for.
  it.each<[number, Rect]>([
    [0, { x: 80, y: 70, width: 50, height: 25 }],
    [90, { x: 85, y: 60, width: 25, height: 50 }],
    [180, { x: 70, y: 65, width: 50, height: 25 }],
    [270, { x: 90, y: 50, width: 25, height: 50 }]
  ])(
    "lands the dragged corner on the grid at %d degrees",
    (rotation, expected) => {
      const viewport = { scale: ZOOM, x: 50, y: 20 };
      const node = photoNode(rotation);
      const before = frameOf(node);
      const transformer = mount(node, "bottom-right");
      transformer.boundBoxFunc((_oldBox, newBox) => ({
        ...pageRectToStage(
          snapTurnedBox(
            stageRectToPage(newBox, viewport),
            "bottom-right",
            quarterTurns(rotation) ?? 0
          ),
          viewport
        ),
        rotation: newBox.rotation
      }));
      let baked: ItemFrame | undefined;
      transformer.on("transform", () => {
        baked = bakePhotoTransform(node);
      });

      // 48 x 24 mm: the moved vertical edge of the page is 2 mm from a line.
      resizeBox(transformer, 1.2, 1.2);

      const frame = baked as ItemFrame;
      const bounds = itemBounds(frame);
      expect(bounds.x).toBeCloseTo(expected.x, 6);
      expect(bounds.y).toBeCloseTo(expected.y, 6);
      expect(bounds.width).toBeCloseTo(expected.width, 6);
      expect(bounds.height).toBeCloseTo(expected.height, 6);
      expect(frame.width / frame.height).toBeCloseTo(2, 6);
      expectPoint(itemCorners(frame)[0], itemCorners(before)[0]);
    }
  );

  it("keeps the ratio exact when the two scales differ by rounding", () => {
    const node = photoNode(0);
    node.setAttrs({ scaleX: 1.3, scaleY: 1.3000000001 });
    const frame = bakePhotoTransform(node);
    expect(frame.width / frame.height).toBe(2);
  });
});

describe("bakeTextTransform", () => {
  // With the fake canvas, 23 characters of 24 pt text fit in 100 mm.
  const TEXT = "aaaa bbbb cccc dddd eeee ffff";

  function textNode(rotation: number): Konva.Text {
    const node = new Konva.Text({
      ...textLayoutConfig({
        text: TEXT,
        width: 100,
        fontFamily: "Roboto",
        fontSize: FONT_SIZE_PT,
        bold: false,
        italic: false,
        align: "left"
      }),
      x: 100,
      y: 80,
      rotation
    });
    node.setAttrs({
      offsetX: 50 * TEXT_UNITS_PER_MM,
      offsetY: node.height() / 2
    });
    return node;
  }

  it("starts from a block of two lines, laid out in text units", () => {
    const node = textNode(0);
    expect(textNodeHeight(node)).toBeCloseTo(2 * LINE, 9);
    expect(node.fontSize()).toBe(ptToMm(FONT_SIZE_PT) * TEXT_UNITS_PER_MM);
    expect(frameOf(node).width).toBe(100);
  });

  it.each([0, 45, 270])(
    "scales the font with a corner anchor at %d degrees",
    rotation => {
      const node = textNode(rotation);
      const before = frameOf(node);
      const transformer = mount(node, "bottom-right");
      let baked: (ItemFrame & { fontSize: number }) | undefined;
      transformer.on("transform", () => {
        baked = bakeTextTransform(node, FONT_SIZE_PT, true);
      });

      resizeBox(transformer, 2, 2);

      const frame = baked as ItemFrame & { fontSize: number };
      expect(frame.fontSize).toBeCloseTo(48, 6);
      expect(frame.width).toBeCloseTo(200, 6);
      // Same line breaks at twice the size.
      expect(frame.height).toBeCloseTo(4 * LINE, 6);
      expectPoint(itemCorners(frame)[0], itemCorners(before)[0]);

      // The node is back at its rest scale, centred on its position.
      expect(node.scaleX()).toBe(TEXT_NODE_SCALE);
      expect(node.scaleY()).toBe(TEXT_NODE_SCALE);
      expect(node.fontSize()).toBeCloseTo(ptToMm(48) * TEXT_UNITS_PER_MM, 6);
      expect(textNodeHeight(node)).toBeCloseTo(frame.height, 9);
      expect(node.offsetX()).toBeCloseTo(100 * TEXT_UNITS_PER_MM, 6);
      expect(node.offsetY()).toBeCloseTo(node.height() / 2, 6);
      expectPoint(node.position(), frame);

      // And the transformer sees the baked node where it put the box.
      const box = transformer._getNodeRect() as Konva.Box;
      expect(box.width).toBeCloseTo(200 * ZOOM, 6);
      expect(box.height).toBeCloseTo(frame.height * ZOOM, 6);
    }
  );

  it.each([0, 45, 270])(
    "changes only the wrapping width with the right anchor at %d degrees",
    rotation => {
      const node = textNode(rotation);
      const before = frameOf(node);
      const transformer = mount(node, "middle-right");
      let baked: (ItemFrame & { fontSize: number }) | undefined;
      transformer.on("transform", () => {
        baked = bakeTextTransform(node, FONT_SIZE_PT, false);
      });

      resizeBox(transformer, 0.5, 1);

      const frame = baked as ItemFrame & { fontSize: number };
      expect(frame.fontSize).toBe(FONT_SIZE_PT);
      expect(frame.width).toBeCloseTo(50, 6);
      // Narrower: the text now takes three lines, and grows downwards.
      expect(frame.height).toBeCloseTo(3 * LINE, 6);
      expectPoint(itemCorners(frame)[0], itemCorners(before)[0]);
      expect(node.scaleX()).toBe(TEXT_NODE_SCALE);
      expect(node.fontSize()).toBe(ptToMm(FONT_SIZE_PT) * TEXT_UNITS_PER_MM);
      expect(textNodeHeight(node)).toBeCloseTo(frame.height, 9);
      expectPoint(node.position(), frame);
    }
  );

  it("keeps the right edge in place with the left anchor", () => {
    const rotation = 30;
    const node = textNode(rotation);
    const before = frameOf(node);
    const transformer = mount(node, "middle-left");
    let baked: (ItemFrame & { fontSize: number }) | undefined;
    transformer.on("transform", () => {
      baked = bakeTextTransform(node, FONT_SIZE_PT, false);
    });

    // The left edge moves halfway towards the right edge, along the block.
    const box = transformer._getNodeRect() as Konva.Box;
    const shift = rotatePoint({ x: box.width / 2, y: 0 }, rotation);
    transformer._fitNodesInto({
      ...box,
      x: box.x + shift.x,
      y: box.y + shift.y,
      width: box.width / 2
    });

    const frame = baked as ItemFrame & { fontSize: number };
    expect(frame.width).toBeCloseTo(50, 6);
    expect(frame.height).toBeCloseTo(3 * LINE, 6);
    // Top-right corner of the block.
    expectPoint(itemCorners(frame)[1], itemCorners(before)[1]);
  });
});

// The editor moves the rotation handle with the transformer's
// rotateAnchorAngle, to the side rotateHandleSide picks, and gives the
// anchors the hit area of anchorHitRect: these check both against the handles
// Konva really lays out.
describe("transformer handles", () => {
  const STAGE = { width: 800, height: 600 };
  const HANDLE_SIZE = 16;
  const OFFSET = 40;

  /** A 40 x 20 mm photo; the page starts at (50, 20) and is shown at 2x. */
  function photoAt(x: number, y: number, rotation: number): Konva.Rect {
    return new Konva.Rect({
      x,
      y,
      width: 40,
      height: 20,
      offsetX: 20,
      offsetY: 10,
      rotation
    });
  }

  function stageFrame(node: Konva.Node): ItemFrame {
    const frame = frameOf(node);
    return {
      x: 50 + frame.x * ZOOM,
      y: 20 + frame.y * ZOOM,
      width: frame.width * ZOOM,
      height: frame.height * ZOOM,
      rotation: frame.rotation
    };
  }

  function anchorOf(transformer: Konva.Transformer, name: string): Konva.Rect {
    const anchor = transformer.findOne<Konva.Rect>(`.${name}`);
    if (!anchor) throw new Error(`the transformer has no ${name} anchor`);
    return anchor;
  }

  it.each<[string, number, number, number, number, number]>([
    ["above an item with room there", 100, 150, 0, 0, 0],
    ["below an item at the top of the stage", 100, 15, 0, 0, 180],
    ["below it with the padding of a text", 100, 25, 0, 8, 180],
    ["on the far side of an item turned upside down", 100, 270, 180, 0, 180],
    ["beside an item that fills the height", 100, 145, 0, 0, 90]
  ])(
    "keeps the rotation handle on the stage: %s",
    (_case, x, y, rotation, padding, expectedSide) => {
      // As high as the stage, the last item has no room for the handle on
      // its top and bottom sides.
      const node = photoAt(x, y, rotation);
      if (expectedSide === 90) node.setAttrs({ height: 290, offsetY: 145 });
      const transformer = mount(node, "rotater");
      transformer.setAttrs({
        padding,
        anchorSize: HANDLE_SIZE,
        rotateAnchorOffset: OFFSET
      });

      const side = rotateHandleSide(
        stageFrame(node),
        OFFSET + padding,
        STAGE,
        HANDLE_SIZE / 2
      );
      expect(side).toBe(expectedSide);
      transformer.rotateAnchorAngle(side);
      transformer.forceUpdate();

      // The whole disc of the handle Konva placed is inside the stage.
      const centre = anchorOf(transformer, "rotater").getAbsolutePosition();
      expect(centre.x).toBeGreaterThanOrEqual(HANDLE_SIZE / 2);
      expect(centre.x).toBeLessThanOrEqual(STAGE.width - HANDLE_SIZE / 2);
      expect(centre.y).toBeGreaterThanOrEqual(HANDLE_SIZE / 2);
      expect(centre.y).toBeLessThanOrEqual(STAGE.height - HANDLE_SIZE / 2);
    }
  );

  // The editor tidies and records a transform when it ends, for the item it
  // started on, and only if a handle has moved: this is what it relies on.
  it("starts and ends a transform on its node, with no step while no handle moves", () => {
    const node = photoAt(100, 100, 0);
    node.id("photo");
    const transformer = mount(node, "bottom-right");
    const events: string[] = [];
    for (const name of ["transformstart", "transform", "transformend"]) {
      transformer.on(name, event => {
        events.push(`${name} ${event.target.id()}`);
      });
    }

    // The press of a pointer on the anchor, as the stage reports it.
    const pointer = {
      ...anchorOf(transformer, "bottom-right").getAbsolutePosition(),
      id: 0
    };
    Object.assign(stage ?? {}, {
      _pointerPositions: [pointer],
      _changedPointerPositions: [pointer]
    });
    anchorOf(transformer, "bottom-right").fire("mousedown", {
      evt: { button: 0, type: "mousedown" },
      pointerId: pointer.id
    });
    expect(transformer.isTransforming()).toBe(true);
    expect(events).toEqual(["transformstart photo"]);

    // Ended from the outside, as when the selection moves on meanwhile.
    transformer.stopTransform();
    expect(transformer.isTransforming()).toBe(false);
    expect(events).toEqual(["transformstart photo", "transformend photo"]);
  });

  /** The press of a pointer on a node, as the stage reports it. */
  function press(
    target: Konva.Node,
    id: number,
    type: "mousedown" | "touchstart"
  ): void {
    const pointer = { ...target.getAbsolutePosition(), id };
    Object.assign(stage ?? {}, {
      _pointerPositions: [pointer],
      _changedPointerPositions: [pointer]
    });
    target.fire(
      type,
      {
        evt: { type, ...(type === "mousedown" ? { button: 0 } : {}) },
        pointerId: id
      },
      true
    );
  }

  /** Records the drag events that reach the stage, as the editor hears them. */
  function logDrags(transformer: Konva.Transformer): string[] {
    const events: string[] = [];
    for (const name of ["dragstart", "dragmove", "dragend"]) {
      stage?.on(name, event => {
        const during = transformer.isTransforming() ? " during transform" : "";
        const target = event.target.id() || event.target.getClassName();
        events.push(`${name} ${target}${during}`);
      });
    }
    return events;
  }

  /** The nodes that a move of the pointer that pressed them would drag. */
  function pressedNodes(): Konva.Node[] {
    return Array.from(Konva.DD._dragElements.values(), element => element.node);
  }

  // While a handle is held, the editor stops the drag of an item another
  // finger lands on. Konva then reports the end of a drag that never began:
  // the editor must not take it for a gesture to record, in the middle of
  // the transform.
  it("reports a drag end for a node that was pressed and never moved", () => {
    const node = photoAt(100, 100, 0);
    node.setAttrs({ id: "photo", draggable: true });
    const other = photoAt(200, 150, 0);
    other.setAttrs({ id: "other", draggable: true });
    const transformer = mount(node, "bottom-right");
    node.getParent()?.add(other);
    const events = logDrags(transformer);

    press(anchorOf(transformer, "bottom-right"), 0, "touchstart");
    expect(transformer.isTransforming()).toBe(true);

    for (const pressed of [other, node]) {
      press(pressed, 1, "touchstart");
      expect(pressed.isDragging()).toBe(false);
      pressed.stopDrag();
    }

    expect(events).toEqual([
      "dragend other during transform",
      "dragend photo during transform"
    ]);
    expect(transformer.isTransforming()).toBe(true);
    // No item is left that a later move of that finger could drag.
    expect(pressedNodes()).toEqual([anchorOf(transformer, "bottom-right")]);
  });

  // An item being dragged when another finger takes its handle: the editor
  // stops the drag when the transform starts, which is already in progress
  // by the time the drag end is reported. The transformer follows the drag
  // of its node, and ends its own with it.
  it("ends a drag in progress from the start of a transform", () => {
    const node = photoAt(100, 100, 0);
    node.setAttrs({ id: "photo", draggable: true });
    const transformer = mount(node, "bottom-right");
    const events = logDrags(transformer);
    transformer.on("transformstart", event => {
      events.push("transformstart");
      event.target.stopDrag();
    });

    press(node, 0, "touchstart");
    node.startDrag();
    expect(node.isDragging()).toBe(true);
    press(anchorOf(transformer, "bottom-right"), 1, "touchstart");

    expect(events).toEqual([
      "dragstart photo",
      "transformstart",
      "dragend photo during transform",
      "dragend Transformer during transform"
    ]);
    expect(node.isDragging()).toBe(false);
    expect(transformer.isTransforming()).toBe(true);
    expect(pressedNodes()).toEqual([anchorOf(transformer, "bottom-right")]);
  });

  it("would lose the handle above an item at the top of the stage", () => {
    const node = photoAt(100, 15, 0);
    const transformer = mount(node, "rotater");
    transformer.setAttrs({
      anchorSize: HANDLE_SIZE,
      rotateAnchorOffset: OFFSET
    });
    transformer.forceUpdate();

    // Top edge at 30 px: the handle is centred 10 px above the stage.
    expectPoint(anchorOf(transformer, "rotater").getAbsolutePosition(), {
      x: 250,
      y: -10
    });
  });

  it.each([0, 8])(
    "grabs a corner handle from outside the item only (padding %d)",
    padding => {
      const margin = 14;
      // 39 x 30 px on screen: smaller than two handles with their margins.
      const node = photoAt(100, 100, 0);
      node.setAttrs({ width: 19.5, height: 15, offsetX: 9.75, offsetY: 7.5 });
      const transformer = mount(node, "bottom-right");
      transformer.setAttrs({ padding, anchorSize: HANDLE_SIZE });
      transformer.forceUpdate();
      const item = itemBounds(stageFrame(node));

      const reach = [
        "top-left",
        "top-right",
        "bottom-right",
        "bottom-left"
      ].map(name => {
        const anchor = anchorOf(transformer, name);
        const hit = anchorHitRect(name, anchor.width(), margin);
        const toStage = anchor.getAbsoluteTransform();
        const from = toStage.point({ x: hit.x, y: hit.y });
        const to = toStage.point({
          x: hit.x + hit.width,
          y: hit.y + hit.height
        });
        // How far the hit area covers the item from this corner.
        return {
          x: name.includes("left")
            ? to.x - item.x
            : item.x + item.width - from.x,
          y: name.includes("top")
            ? to.y - item.y
            : item.y + item.height - from.y,
          // And how far it reaches away from the item.
          away: name.includes("left")
            ? item.x - from.x
            : to.x - item.x - item.width
        };
      });

      for (const corner of reach) {
        // Half a handle at most, none at all once the padding moves it out.
        expect(corner.x).toBeCloseTo(HANDLE_SIZE / 2 - padding, 6);
        expect(corner.y).toBeCloseTo(HANDLE_SIZE / 2 - padding, 6);
        expect(corner.away).toBeCloseTo(HANDLE_SIZE / 2 + padding + margin, 6);
      }
      // A strip in the middle of the item is left to drag it by.
      expect(item.width - 2 * (HANDLE_SIZE / 2 - padding)).toBeGreaterThan(0);
      expect(item.height - 2 * (HANDLE_SIZE / 2 - padding)).toBeGreaterThan(0);
    }
  );
});
