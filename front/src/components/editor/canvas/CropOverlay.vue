<!--
  Crop UI of one photo, drawn in the overlay layer in page millimetres: the
  whole source image at its true place, dimmed outside the crop rectangle,
  and the rectangle with its handles. Nothing here changes the document: the
  rectangle is handed back to the parent, which applies or drops it.
-->
<template>
  <v-group :config="groupConfig">
    <v-image :config="imageConfig" />
    <v-rect v-for="(band, index) in dimBands" :key="index" :config="band" />
    <v-rect
      :config="windowConfig"
      @dragmove="onWindowDrag"
      @mouseenter="showCursor($event, 'move')"
      @mouseleave="hideCursor"
      @dragstart="holdCursor"
      @dragend="releaseCursor($event, 'move')"
    />
    <v-line
      v-for="(line, index) in thirdLines"
      :key="`third-${index}`"
      :config="line"
    />
    <v-shape
      v-for="handle in handles"
      :key="handle.name"
      :config="handle.config"
      @dragmove="onHandleDrag(handle.name, $event)"
      @mouseenter="showCursor($event, handle.cursor)"
      @mouseleave="hideCursor"
      @dragstart="holdCursor"
      @dragend="releaseCursor($event, handle.cursor)"
    />
  </v-group>
</template>

<script setup lang="ts">
import type Konva from "konva";
import { computed, onBeforeUnmount } from "vue";
import {
  Group as VGroup,
  Image as VImage,
  Line as VLine,
  Rect as VRect,
  Shape as VShape
} from "vue-konva";

import {
  CROP_DIM_COLOR,
  CROP_NODE_NAME,
  PHOTO_PLACEHOLDER_COLOR
} from "@/editor/canvas/constants";
import {
  CROP_HANDLES,
  cropDimBands,
  cropHandleCursor,
  cropHandlePoint,
  moveCropRect,
  resizeCropRect
} from "@/editor/canvas/crop-rect";
import type { CropHandle } from "@/editor/canvas/crop-rect";
import { MIN_CROP_SIDE_MM } from "@/editor/constants";
import type { PhotoItem, Rect } from "@/editor/types";

const props = defineProps<{
  item: PhotoItem;
  image: CanvasImageSource | undefined;
  /** Whole source image, in the item's local frame (geometry.fullImageFrame). */
  imageFrame: Rect;
  /** Screen pixels per millimetre: handles keep their size on screen. */
  scale: number;
  /** Diameter of a handle and reach of a grab around it, in screen pixels. */
  handleSize: number;
  handleHitMargin: number;
  accentColor: string;
}>();

/** Crop rectangle, in the same local frame as the image frame. */
const rect = defineModel<Rect>("rect", { required: true });

// The group carries the centre and the rotation of the item: its children
// live in the item's local unrotated frame, like the crop helpers.
const groupConfig = computed<Konva.GroupConfig>(() => ({
  name: CROP_NODE_NAME,
  x: props.item.x,
  y: props.item.y,
  rotation: props.item.rotation
}));

const imageConfig = computed<Konva.ImageConfig>(() => ({
  ...props.imageFrame,
  image: props.image,
  ...(props.image ? {} : { fill: PHOTO_PLACEHOLDER_COLOR })
}));

const dimBands = computed<Konva.RectConfig[]>(() =>
  cropDimBands(props.imageFrame, rect.value).map(band => ({
    ...band,
    fill: CROP_DIM_COLOR
  }))
);

const windowConfig = computed<Konva.RectConfig>(() => ({
  ...rect.value,
  // An invisible fill makes the inside of the rectangle grabbable.
  fill: "transparent",
  stroke: "#ffffff",
  strokeWidth: 2,
  strokeScaleEnabled: false,
  draggable: true
}));

function drawHandleHit(context: Konva.Context, shape: Konva.Shape): void {
  context.beginPath();
  context.arc(0, 0, Number(shape.getAttr("hitRadius")), 0, Math.PI * 2, false);
  context.closePath();
  context.fillStrokeShape(shape);
}

/** Screen pixels: the white stroke of a mark and the dark edge around it. */
const MARK_WIDTH_PX = 4;
const MARK_EDGE_PX = 1.5;
const MARK_EDGE_COLOR = "rgba(0, 0, 0, 0.55)";

// The two faint lines each way that cut the frame in thirds, as in a camera
// viewfinder: they say "framing", where the selection has none.
const thirdLines = computed<Konva.LineConfig[]>(() => {
  const { x, y, width, height } = rect.value;
  return [1, 2]
    .flatMap(step => [
      [x + (width * step) / 3, y, x + (width * step) / 3, y + height],
      [x, y + (height * step) / 3, x + width, y + (height * step) / 3]
    ])
    .map(points => ({
      points,
      stroke: "rgba(255, 255, 255, 0.45)",
      strokeWidth: 1,
      strokeScaleEnabled: false,
      listening: false
    }));
});

/**
 * Draws a crop mark, the sign of cropping in every photo tool: an angle
 * bracket in a corner, a bar in the middle of a side. They lie along the
 * frame, so they cannot be taken for the round handles that resize the
 * photo itself. White on a dark edge: readable on any photo.
 */
function drawMark(context: Konva.Context, shape: Konva.Shape): void {
  const armX = Number(shape.getAttr("armX"));
  const armY = Number(shape.getAttr("armY"));
  const pixel = Number(shape.getAttr("pixel"));
  context.beginPath();
  if (armX !== 0 && armY !== 0) {
    // A corner: one arm along each side, towards the inside of the frame.
    context.moveTo(armX, 0);
    context.lineTo(0, 0);
    context.lineTo(0, armY);
  } else {
    // A side: a bar centred on the handle.
    context.moveTo(-armX / 2, -armY / 2);
    context.lineTo(armX / 2, armY / 2);
  }
  context.setAttr("lineCap", "round");
  context.setAttr("lineJoin", "round");
  context.setAttr("lineWidth", (MARK_WIDTH_PX + 2 * MARK_EDGE_PX) * pixel);
  context.setAttr("strokeStyle", MARK_EDGE_COLOR);
  context.stroke();
  context.setAttr("lineWidth", MARK_WIDTH_PX * pixel);
  context.setAttr("strokeStyle", "#ffffff");
  context.stroke();
}

const handles = computed(() => {
  // One screen pixel in millimetres: the marks keep their size on screen.
  const pixel = 1 / props.scale;
  const arm = props.handleSize * 1.5 * pixel;
  // On a small frame the marks shorten, so that those of two corners never
  // meet, and the bars of the sides go when there is no room left for them.
  const armX = Math.min(arm, rect.value.width / 3);
  const armY = Math.min(arm, rect.value.height / 3);
  return CROP_HANDLES.flatMap(name => {
    const horizontal = name.includes("left") || name.includes("right");
    const vertical = name.includes("top") || name.includes("bottom");
    const corner = horizontal && vertical;
    if (!corner) {
      const side = horizontal ? rect.value.height : rect.value.width;
      if (side < arm * 6) return [];
    }
    return [
      {
        name,
        cursor: cropHandleCursor(name, props.item.rotation),
        config: {
          ...cropHandlePoint(rect.value, name),
          // Corner arms point inwards; the bar of a side runs along it.
          armX: corner
            ? name.includes("left")
              ? armX
              : -armX
            : horizontal
              ? 0
              : armX,
          armY: corner
            ? name.includes("top")
              ? armY
              : -armY
            : horizontal
              ? armY
              : 0,
          pixel,
          sceneFunc: drawMark,
          // Larger than the mark, so that a finger can grab the handle.
          hitRadius:
            (props.handleSize / 2 + props.handleHitMargin) / props.scale,
          hitFunc: drawHandleHit,
          draggable: true
        } satisfies Konva.ShapeConfig
      }
    ];
  });
});

// --- Pointer ----------------------------------------------------------------
// A mouse shows what a press would do before it is made: move the frame, or
// pull a side or a corner in the direction the arrow gives.

let cursorHost: HTMLElement | null = null;
let dragging = false;

function setCursor(
  event: Konva.KonvaEventObject<MouseEvent | DragEvent>,
  cursor: string
): void {
  cursorHost = event.target.getStage()?.container() ?? null;
  if (cursorHost) cursorHost.style.cursor = cursor;
}

function showCursor(
  event: Konva.KonvaEventObject<MouseEvent>,
  cursor: string
): void {
  // A handle held at a limit lets the pointer go on over its neighbours.
  if (!dragging) setCursor(event, cursor);
}

function hideCursor(): void {
  if (!dragging && cursorHost) cursorHost.style.cursor = "";
}

function holdCursor(): void {
  dragging = true;
}

function releaseCursor(
  event: Konva.KonvaEventObject<DragEvent>,
  cursor: string
): void {
  dragging = false;
  const stage = event.target.getStage();
  const point = stage?.getPointerPosition();
  const under = stage && point ? stage.getIntersection(point) : null;
  if (under === event.target) setCursor(event, cursor);
  else if (cursorHost) cursorHost.style.cursor = "";
}

onBeforeUnmount(() => {
  if (cursorHost) cursorHost.style.cursor = "";
});

// Konva has already moved the dragged node to the pointer. It is put back
// where the constrained rectangle wants it: the configuration alone would
// not do it when the rectangle does not change (handle held at a limit).
function onHandleDrag(
  handle: CropHandle,
  event: Konva.KonvaEventObject<DragEvent>
): void {
  const next = resizeCropRect(
    rect.value,
    handle,
    event.target.position(),
    props.imageFrame,
    MIN_CROP_SIDE_MM
  );
  rect.value = next;
  event.target.position(cropHandlePoint(next, handle));
}

function onWindowDrag(event: Konva.KonvaEventObject<DragEvent>): void {
  const next = moveCropRect(
    rect.value,
    event.target.position(),
    props.imageFrame
  );
  rect.value = next;
  event.target.position({ x: next.x, y: next.y });
}
</script>
