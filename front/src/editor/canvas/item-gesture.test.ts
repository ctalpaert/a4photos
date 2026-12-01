import Konva from "konva";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { stopItemGestures } from "./item-gesture";
import { installFakeCanvas } from "./testing/fake-canvas";

// These tests drive real Konva nodes, laid out as the editor lays its own:
// items in a group scaled to the zoom of the page, a transformer on one of
// them, and the handles of the crop UI in a group of another layer.

interface Tree {
  stage: Konva.Stage;
  item: Konva.Rect;
  other: Konva.Rect;
  cropHandle: Konva.Circle;
  backdrop: Konva.Rect;
  transformer: Konva.Transformer;
}

let stage: Konva.Stage | undefined;

beforeAll(installFakeCanvas);

afterEach(() => {
  stage?.destroy();
  stage = undefined;
});

function mount(): Tree {
  const created = new Konva.Stage({
    width: 800,
    height: 600
  } as Konva.StageConfig);
  stage = created;
  const content = new Konva.Layer();
  const overlay = new Konva.Layer();
  const root = new Konva.Group({ x: 50, y: 20, scaleX: 2, scaleY: 2 });
  const cropGroup = new Konva.Group({ x: 50, y: 20, scaleX: 2, scaleY: 2 });
  const backdrop = new Konva.Rect({ width: 210, height: 297 });
  const item = new Konva.Rect({
    x: 40,
    y: 30,
    width: 20,
    height: 10,
    draggable: true
  });
  const other = new Konva.Rect({
    x: 100,
    y: 90,
    width: 20,
    height: 10,
    draggable: true
  });
  const cropHandle = new Konva.Circle({ x: 10, y: 10, draggable: true });
  const transformer = new Konva.Transformer({ nodes: [item] });
  created.add(content, overlay);
  content.add(root);
  root.add(backdrop, item, other);
  overlay.add(cropGroup, transformer);
  cropGroup.add(cropHandle);
  return { stage: created, item, other, cropHandle, backdrop, transformer };
}

/**
 * A finger or a mouse button comes down on the node, at a point of the
 * stage: Konva notes where the pointer is, then tells the node.
 */
function press(
  node: Konva.Node,
  type: "mousedown" | "touchstart",
  point = { x: 0, y: 0 }
): void {
  const touch = { identifier: 1, clientX: point.x, clientY: point.y };
  const native =
    type === "mousedown"
      ? { type, button: 0, clientX: point.x, clientY: point.y }
      : { type, touches: [touch], changedTouches: [touch] };
  node.getStage()?.setPointersPositions(native);
  node.fire(type, { evt: native }, true);
}

/** Counts the ends of gestures that reach the stage, as the editor hears them. */
function listen(tree: Tree): { dragEnds: Konva.Node[]; transformEnds: number } {
  const heard = { dragEnds: [] as Konva.Node[], transformEnds: 0 };
  tree.stage.on("dragend", event => heard.dragEnds.push(event.target));
  tree.transformer.on("transformend", () => {
    heard.transformEnds += 1;
  });
  return heard;
}

describe("stopItemGestures", () => {
  it("ends a drag in progress, tells so at once and moves nothing", () => {
    const tree = mount();
    const heard = listen(tree);
    tree.item.startDrag();
    // Where the last step of the drag left the node.
    tree.item.position({ x: 75, y: 55 });
    expect(Konva.isDragging()).toBe(true);

    stopItemGestures(tree.stage, tree.transformer);

    // The transformer goes through the drag of the node it holds, and
    // through its end.
    expect(heard.dragEnds).toEqual([tree.item, tree.transformer]);
    expect(Konva.isDragging()).toBe(false);
    expect(Konva.isDragReady()).toBe(false);
    expect(tree.item.position()).toEqual({ x: 75, y: 55 });
  });

  it.each(["mousedown", "touchstart"] as const)(
    "ends the drag a %s only readied, and tells so as for a real one",
    type => {
      const tree = mount();
      const heard = listen(tree);
      press(tree.item, type);
      // The item is held, and has not moved yet.
      expect(Konva.isDragReady()).toBe(true);
      expect(Konva.isDragging()).toBe(false);

      stopItemGestures(tree.stage, tree.transformer);

      expect(heard.dragEnds).toEqual([tree.item]);
      expect(Konva.isDragReady()).toBe(false);
      expect(tree.item.position()).toEqual({ x: 40, y: 30 });
    }
  );

  it("ends the drags of every node, at any depth of the stage", () => {
    const tree = mount();
    const heard = listen(tree);
    tree.other.startDrag();
    tree.cropHandle.startDrag();

    stopItemGestures(tree.stage, undefined);

    expect(new Set(heard.dragEnds)).toEqual(
      new Set([tree.other, tree.cropHandle])
    );
    expect(Konva.isDragReady()).toBe(false);
  });

  it.each(["mousedown", "touchstart"] as const)(
    "ends the transform a %s on a handle started, and tells so at once",
    type => {
      const tree = mount();
      const heard = listen(tree);
      const handle = tree.transformer.findOne(".bottom-right");
      if (!handle) throw new Error("the transformer has no such handle");
      press(handle, type, handle.getAbsolutePosition());
      // The transform starts on the press, and the handle, a draggable node
      // of its own, is held like an item.
      expect(tree.transformer.isTransforming()).toBe(true);
      expect(Konva.isDragReady()).toBe(true);
      const frame = { ...tree.item.position(), ...tree.item.size() };

      stopItemGestures(tree.stage, tree.transformer);

      expect(heard.transformEnds).toBe(1);
      expect(tree.transformer.isTransforming()).toBe(false);
      expect(Konva.isDragReady()).toBe(false);
      // The end of the handle's own drag is kept from the stage.
      expect(heard.dragEnds).toEqual([]);
      expect({ ...tree.item.position(), ...tree.item.size() }).toEqual(frame);
    }
  );

  it("does and tells nothing when no pointer holds anything", () => {
    const tree = mount();
    const heard = listen(tree);
    press(tree.backdrop, "touchstart");
    expect(Konva.isDragReady()).toBe(false);

    stopItemGestures(tree.stage, tree.transformer);

    expect(heard).toEqual({ dragEnds: [], transformEnds: 0 });
  });
});

// The editor gives its nodes no drag distance of their own: the view gestures
// set the one of Konva by the kind of pointer that comes down.
describe("drag distance of the nodes", () => {
  const before = Konva.dragDistance;

  afterEach(() => {
    Konva.dragDistance = before;
  });

  it("follows the distance set for all of Konva", () => {
    const { item, cropHandle } = mount();
    Konva.dragDistance = 8;
    expect([item.dragDistance(), cropHandle.dragDistance()]).toEqual([8, 8]);
    Konva.dragDistance = 3;
    expect([item.dragDistance(), cropHandle.dragDistance()]).toEqual([3, 3]);
  });
});
