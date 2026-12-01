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
    <v-rect :config="windowConfig" @dragmove="onWindowDrag" />
    <v-circle
      v-for="handle in handles"
      :key="handle.name"
      :config="handle.config"
      @dragmove="onHandleDrag(handle.name, $event)"
    />
  </v-group>
</template>

<script setup lang="ts">
import type Konva from "konva";
import { computed } from "vue";
import {
  Circle as VCircle,
  Group as VGroup,
  Image as VImage,
  Rect as VRect
} from "vue-konva";

import {
  CROP_DIM_COLOR,
  CROP_NODE_NAME,
  PHOTO_PLACEHOLDER_COLOR
} from "@/editor/canvas/constants";
import {
  CROP_HANDLES,
  cropDimBands,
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

const handles = computed(() =>
  CROP_HANDLES.map(name => ({
    name,
    config: {
      ...cropHandlePoint(rect.value, name),
      radius: props.handleSize / 2 / props.scale,
      // Larger than the visible disc, so that a finger can grab the handle.
      hitRadius: (props.handleSize / 2 + props.handleHitMargin) / props.scale,
      hitFunc: drawHandleHit,
      fill: "#ffffff",
      stroke: props.accentColor,
      strokeWidth: 1.5,
      strokeScaleEnabled: false,
      draggable: true
    } satisfies Konva.CircleConfig
  }))
);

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
