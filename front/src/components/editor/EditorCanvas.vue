<!--
  The A4 page editor surface. It fills its parent element and talks to the
  rest of the app only through the document, asset, editor-ui and view
  stores.

  Everything inside the three root groups is in page millimetres: the groups
  carry the viewport transform. The layers are, bottom to top: page and grid,
  content, then margin guide and overlay (crop UI, selection handles). Only
  the content group is ever exported (see renderPage).
-->
<template>
  <div
    ref="container"
    class="editor-canvas"
    :style="{ background: WORK_AREA_COLOR }"
  >
    <v-stage
      class="editor-canvas__stage"
      :config="stageConfig"
      @mousedown="onPointerDown"
      @touchstart="onPointerDown"
      @click="onClick"
      @tap="onClick"
      @dblclick="onDoubleClick"
      @dbltap="onDoubleTap"
      @dragmove="onDragMove"
      @dragend="onDragEnd"
    >
      <v-layer>
        <v-rect :config="workAreaConfig" />
        <v-group :config="rootConfig">
          <v-rect :config="pageConfig" />
          <v-shape v-if="ui.gridEnabled" :config="gridConfig" />
        </v-group>
      </v-layer>

      <v-layer>
        <v-group :config="rootConfig">
          <v-group ref="content" :config="contentConfig">
            <template v-for="item in page.items" :key="nodeKey(item)">
              <v-image
                v-if="item.type === 'photo'"
                :config="photoConfig(item)"
              />
              <v-text
                v-else-if="fontGeneration > 0"
                :config="textConfig(item)"
              />
            </template>
          </v-group>
        </v-group>
      </v-layer>

      <v-layer>
        <v-group :config="rootConfig">
          <v-rect :config="marginGuideConfig" />
          <CropOverlay
            v-if="cropItem && cropImageFrame && cropRect"
            v-model:rect="cropRect"
            :item="cropItem"
            :image="drawableImage(cropItem.assetId)"
            :image-frame="cropImageFrame"
            :scale="viewport.scale"
            :handle-size="HANDLE_SIZE_PX[pointer]"
            :handle-hit-margin="HANDLE_HIT_MARGIN_PX[pointer]"
            :accent-color="accentColor"
          />
        </v-group>
        <v-transformer
          ref="transformer"
          :config="transformerConfig"
          @transformstart="onTransformStart"
          @transform="onTransform"
          @transformend="onTransformEnd"
        />
      </v-layer>
    </v-stage>

    <TextEditor
      v-if="editingItem"
      ref="textEditor"
      :item="editingItem"
      :viewport="viewport"
      @commit="commitTextEdit"
      @cancel="ui.stopTextEdit()"
    />
  </div>
</template>

<script setup lang="ts">
import Konva from "konva";
import { getCssVar } from "quasar";
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  useTemplateRef,
  watch,
  watchEffect
} from "vue";
import {
  Group as VGroup,
  Image as VImage,
  Layer as VLayer,
  Rect as VRect,
  Shape as VShape,
  Stage as VStage,
  Text as VText,
  Transformer as VTransformer
} from "vue-konva";
import type { VueKonvaRef } from "vue-konva";

import {
  BACKDROP_NODE_NAME,
  CROP_NODE_NAME,
  FALLBACK_ACCENT_COLOR,
  FIT_PADDING_PX,
  GRID_DOT_COLOR,
  GRID_DOT_SIZE_PX,
  HANDLE_HIT_MARGIN_PX,
  HANDLE_SIZE_PX,
  ITEM_NODE_NAME,
  MARGIN_GUIDE_COLOR,
  MAX_FONT_SIZE_PT,
  MAX_SCALE_PX_PER_MM,
  MIN_FONT_SIZE_PT,
  MIN_ITEM_SIDE_MM,
  NUDGE_LARGE_MM,
  NUDGE_MM,
  PAGE_BORDER_COLOR,
  PAGE_COLOR,
  PHOTO_PLACEHOLDER_COLOR,
  REVEAL_MARGIN_PX,
  ROTATE_HANDLE_OFFSET_PX,
  ROTATION_SNAP_TOLERANCE_DEG,
  ROTATION_SNAPS,
  WORK_AREA_COLOR,
  ZOOM_STEP
} from "@/editor/canvas/constants";
import { cropPatch, itemCropRect, sameRect } from "@/editor/canvas/crop-rect";
import { drawGridDots } from "@/editor/canvas/grid";
import { stopItemGestures } from "@/editor/canvas/item-gesture";
import {
  bakePhotoTransform,
  bakeTextTransform
} from "@/editor/canvas/node-transform";
import {
  anchorHitRect,
  constrainDrag,
  isCornerAnchor,
  quarterTurns,
  resizeFromTop,
  rotateHandleSide,
  snapTurnedBox
} from "@/editor/canvas/placement";
import { renderPageCanvas } from "@/editor/canvas/render-page";
import {
  measureTextHeight,
  minTextWidth,
  TEXT_NODE_SCALE,
  TEXT_UNITS_PER_MM,
  textLayoutConfig
} from "@/editor/canvas/text-layout";
import {
  clientToStage,
  pageRectToStage,
  pageToStage,
  resolveViewport,
  revealRect,
  stageRectToPage,
  stageToPage
} from "@/editor/canvas/viewport";
import type {
  EdgeInsets,
  PageAlign,
  ViewFrame
} from "@/editor/canvas/viewport";
import { GRID_STEP_MM, MARGIN_MM } from "@/editor/constants";
import { ensureFontsLoaded } from "@/editor/fonts";
import {
  clampCentreToPage,
  fullImageFrame,
  itemBounds,
  pageSize
} from "@/editor/geometry";
import { scaleCrop } from "@/editor/image-renditions";
import type {
  Item,
  ItemPatch,
  PhotoItem,
  Point,
  Rect,
  Size,
  TextItem
} from "@/editor/types";
import { useAssetStore } from "@/stores/assets";
import { useDocumentStore } from "@/stores/document";
import { useEditorUiStore } from "@/stores/editor-ui";
import type { CanvasBridge } from "@/stores/editor-ui";
import { useViewStore } from "@/stores/view";

import CropOverlay from "./canvas/CropOverlay.vue";
import TextEditor from "./canvas/TextEditor.vue";
import { useCanvasImages } from "./canvas/use-canvas-images";
import { useViewGestures } from "./canvas/use-view-gestures";

type PointerEventObject = Konva.KonvaEventObject<MouseEvent | TouchEvent>;

const PHOTO_ANCHORS = ["top-left", "top-right", "bottom-left", "bottom-right"];
const TEXT_ANCHORS = [...PHOTO_ANCHORS, "middle-left", "middle-right"];
const ROTATE_ANCHOR = "rotater";

const ARROW_KEYS: Record<string, Point> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 }
};

/** Elements that take the editing keys for themselves when focused. */
const KEY_OWNERS =
  'input, textarea, select, [contenteditable], [role="menu"], [role="listbox"], [role="dialog"], [data-editor-keys="own"]';

const props = defineProps<{
  /**
   * Where the page goes in the height it leaves free. At the top, it does
   * not move when a bar takes space at the bottom of the canvas.
   */
  pageAlign?: PageAlign;
  /**
   * Heights, in pixels, that controls floating over the canvas cover along
   * its top and its bottom edge while the view is zoomed. A text being typed
   * is kept clear of them.
   */
  coveredEdges?: { top: number; bottom: number };
  /**
   * Height, in pixels, of what floats over the bottom of the canvas for
   * good: the end of a zoomed page can be panned up by as much, out from
   * under it.
   */
  bottomReserve?: number;
}>();

const doc = useDocumentStore();
const assets = useAssetStore();
const ui = useEditorUiStore();
const view = useViewStore();

const containerRef = useTemplateRef<HTMLDivElement>("container");
const contentRef = useTemplateRef<VueKonvaRef<Konva.Group>>("content");
const transformerRef =
  useTemplateRef<VueKonvaRef<Konva.Transformer>>("transformer");
const textEditorRef =
  useTemplateRef<InstanceType<typeof TextEditor>>("textEditor");

const accentColor = getCssVar("primary") ?? FALLBACK_ACCENT_COLOR;
// A touch screen needs larger handles, even when a mouse is also plugged in.
const pointer = window.matchMedia("(any-pointer: coarse)").matches
  ? "coarse"
  : "fine";

const page = computed(() => doc.currentPage);
const pageDimensions = computed(() => pageSize(page.value.orientation));

// --- Viewport -------------------------------------------------------------

const stageSize = ref<Size>({ width: 0, height: 0 });

/** What a view is worked out against: this canvas and the page it shows. */
const frame = computed<ViewFrame>(() => ({
  container: stageSize.value,
  page: pageDimensions.value,
  padding: FIT_PADDING_PX,
  align: props.pageAlign ?? "centre",
  maxScale: MAX_SCALE_PX_PER_MM,
  reserveBottom: props.bottomReserve ?? 0
}));

/**
 * The one place that decides how the page maps to the screen: the whole
 * page, or the zoomed view the view store keeps, as far as this canvas can
 * show it. Everything drawn and every pointer position goes through it.
 */
const viewport = computed(() => resolveViewport(view.pageZoom, frame.value));

// The store bounds the views it is asked for, and zooms for the buttons and
// the keys: it needs the frame. Synchronously, as it drops the zoom of a
// page synchronously when another is shown, and must not then work a view
// of the new page out against the frame of the old one.
watch(frame, view.setFrame, { flush: "sync", immediate: true });

function measureContainer(): void {
  const element = containerRef.value;
  if (!element) return;
  stageSize.value = {
    width: element.clientWidth,
    height: element.clientHeight
  };
}

const resizeObserver = new ResizeObserver(measureContainer);

/**
 * Lets the photo panel, which is outside this component, find the page
 * point under a pointer.
 */
const canvasBridge: CanvasBridge = {
  clientToPage(client) {
    const element = containerRef.value;
    const { width, height } = stageSize.value;
    if (!element || width === 0 || height === 0) return null;
    // The stage covers the container exactly.
    const { left, top } = element.getBoundingClientRect();
    return stageToPage(
      clientToStage(client, { x: left, y: top }),
      viewport.value
    );
  },
  containsClient(client) {
    const rect = containerRef.value?.getBoundingClientRect();
    return (
      rect !== undefined &&
      client.x >= rect.left &&
      client.x < rect.right &&
      client.y >= rect.top &&
      client.y < rect.bottom
    );
  }
};

// --- Fonts and images -----------------------------------------------------

/**
 * 0 until the bundled fonts are usable, then incremented every time another
 * font file arrives (a subset for a script that was not on the page yet).
 * Konva lays text out with the fonts available at that time and never again,
 * so text nodes are created only once fonts are there, and created anew when
 * the fonts change.
 */
const fontGeneration = ref(0);

async function loadFonts(): Promise<void> {
  await ensureFontsLoaded();
  if (fontGeneration.value === 0) fontGeneration.value = 1;
}

function onFontsChanged(): void {
  if (fontGeneration.value > 0) fontGeneration.value += 1;
}

const { images, ensure: ensureImages } = useCanvasImages(page);

/** The bitmap an asset is drawn from, when there is one that can be drawn. */
function drawableImage(assetId: string): ImageBitmap | undefined {
  const bitmap = images.get(assetId);
  // A closed bitmap has no size, and drawing it throws inside the Konva draw.
  return bitmap && bitmap.width > 0 ? bitmap : undefined;
}

// The height of a text block is an outcome of its layout: it is measured and
// written back as a derived value, which is never an undo step of its own.
// So is the width of a block that something left too narrow for its font
// size: such a block would have no line, and could not be clicked any more.
watchEffect(() => {
  if (fontGeneration.value === 0) return;
  for (const item of page.value.items) {
    if (item.type !== "text") continue;
    const width = Math.max(item.width, minTextWidth(item.fontSize));
    const height = measureTextHeight({ ...item, width });
    if (width > item.width || Math.abs(height - item.height) > 1e-6) {
      doc.updateItem(
        item.id,
        { width, ...resizeFromTop(item, height) },
        { derived: true }
      );
    }
  }
});

// --- Node configurations --------------------------------------------------

const stageConfig = computed<Konva.StageConfig>(() => ({
  // Konva cannot draw on a canvas without a size.
  width: Math.max(stageSize.value.width, 1),
  height: Math.max(stageSize.value.height, 1)
}));

const rootConfig = computed<Konva.GroupConfig>(() => ({
  x: viewport.value.x,
  y: viewport.value.y,
  scaleX: viewport.value.scale,
  scaleY: viewport.value.scale
}));

// A shape under the whole stage: every touch lands on a shape, which is what
// makes Konva cancel the mouse events browsers replay after a touch.
const workAreaConfig = computed<Konva.RectConfig>(() => ({
  name: BACKDROP_NODE_NAME,
  ...stageConfig.value,
  fill: WORK_AREA_COLOR
}));

const pageConfig = computed<Konva.RectConfig>(() => ({
  name: BACKDROP_NODE_NAME,
  ...pageDimensions.value,
  fill: PAGE_COLOR,
  stroke: PAGE_BORDER_COLOR,
  strokeWidth: 1,
  strokeScaleEnabled: false,
  shadowColor: "#000000",
  shadowOpacity: 0.16,
  // Shadow lengths are scaled with the page: these stay constant on screen.
  shadowBlur: 12 / viewport.value.scale,
  shadowOffsetY: 2 / viewport.value.scale,
  shadowForStrokeEnabled: false
}));

const gridConfig = computed<Konva.ShapeConfig>(() => ({
  ...pageDimensions.value,
  dotSize: GRID_DOT_SIZE_PX / viewport.value.scale,
  sceneFunc: drawGridDots,
  fill: GRID_DOT_COLOR,
  listening: false
}));

const contentConfig = computed<Konva.GroupConfig>(() => ({
  clipX: 0,
  clipY: 0,
  clipWidth: pageDimensions.value.width,
  clipHeight: pageDimensions.value.height,
  // While cropping, a click anywhere outside the image confirms the crop: the
  // items must not take it.
  listening: ui.cropItemId === null
}));

const marginGuideConfig = computed<Konva.RectConfig>(() => ({
  x: MARGIN_MM,
  y: MARGIN_MM,
  width: pageDimensions.value.width - 2 * MARGIN_MM,
  height: pageDimensions.value.height - 2 * MARGIN_MM,
  stroke: MARGIN_GUIDE_COLOR,
  strokeWidth: 1,
  strokeScaleEnabled: false,
  dash: [4, 4],
  listening: false
}));

function nodeKey(item: Item): string {
  return item.type === "text" ? `${item.id}:${fontGeneration.value}` : item.id;
}

/**
 * Attributes shared by the nodes of all items: the frame, by its centre. The
 * offset is a length inside the node, in the units the node is laid out in.
 */
function frameConfig(item: Item, unitsPerMm = 1): Konva.NodeConfig {
  return {
    id: item.id,
    name: ITEM_NODE_NAME,
    x: item.x,
    y: item.y,
    offsetX: (item.width / 2) * unitsPerMm,
    offsetY: (item.height / 2) * unitsPerMm,
    rotation: item.rotation,
    draggable: true
  };
}

function photoConfig(item: PhotoItem): Konva.ImageConfig {
  const image = drawableImage(item.assetId);
  const asset = assets.get(item.assetId);
  return {
    ...frameConfig(item),
    width: item.width,
    height: item.height,
    image,
    // The crop of an item is in pixels of the source image, which the bitmap
    // drawn is a reduction of.
    crop:
      image && asset ? scaleCrop(item.crop, asset, image) : { ...item.crop },
    ...(image ? {} : { fill: PHOTO_PLACEHOLDER_COLOR })
  };
}

function textConfig(item: TextItem): Konva.TextConfig {
  return {
    ...frameConfig(item, TEXT_UNITS_PER_MM),
    ...textLayoutConfig(item),
    fill: item.color,
    visible: item.id !== ui.editingTextId
  };
}

// --- Selection and transformer --------------------------------------------

function findItem(id: string): Item | undefined {
  return page.value.items.find(item => item.id === id);
}

function itemIdOf(node: Konva.Node): string | null {
  return node.hasName(ITEM_NODE_NAME) ? node.id() : null;
}

/**
 * The item whose node the transformer holds, or null when it shows nothing.
 * The key is there to be watched: it changes when the node is created anew.
 */
const transformTarget = computed(() => {
  const item = doc.selectedItem;
  if (!item || ui.cropItemId !== null || ui.editingTextId !== null) return null;
  return { id: item.id, key: nodeKey(item) };
});

function attachTransformer(): void {
  const transformer = transformerRef.value?.getNode();
  const content = contentRef.value?.getNode();
  if (!transformer || !content) return;
  const id = transformTarget.value?.id;
  const node = id
    ? content.findOne((candidate: Konva.Node) => candidate.id() === id)
    : undefined;
  if (transformer.nodes()[0] === node) return;
  // A transform in progress ends with the node it was made on: handed
  // another node, the transformer would go on resizing that one.
  transformer.stopTransform();
  transformer.nodes(node ? [node] : []);
}

// The node of an item that was just added, or of a text whose fonts just
// arrived, joins its parent when its vue-konva component is mounted, which
// is after the post-render watchers of this component: hence the extra tick.
watch(
  [transformTarget, transformerRef, contentRef],
  () => void nextTick(attachTransformer),
  { flush: "post", immediate: true }
);

/**
 * The transform in progress: the item it is made on, and whether a handle
 * has moved yet (a handle can be pressed and released where it is).
 */
const transformGesture = shallowRef<{ id: string; moved: boolean } | null>(
  null
);

function isTransforming(): boolean {
  return transformerRef.value?.getNode().isTransforming() ?? false;
}

function drawAnchorHit(context: Konva.Context, anchor: Konva.Shape): void {
  const [name = ""] = anchor.name().split(" ");
  const area = anchorHitRect(
    name,
    anchor.width(),
    HANDLE_HIT_MARGIN_PX[pointer]
  );
  context.beginPath();
  context.rect(area.x, area.y, area.width, area.height);
  context.closePath();
  context.fillStrokeShape(anchor);
}

function styleAnchor(anchor: Konva.Rect): void {
  // A hit stroke would widen the grab area inwards too, over the item.
  anchor.hitStrokeWidth(0);
  if (anchor.hitFunc() !== drawAnchorHit) anchor.hitFunc(drawAnchorHit);

  // Around a single line of small text the side anchors would sit on top of
  // the corner anchors: they step aside, out of the box.
  const transformer = transformerRef.value?.getNode();
  const outwards = anchor.hasName("middle-left")
    ? 1
    : anchor.hasName("middle-right")
      ? -1
      : 0;
  if (!transformer || outwards === 0) return;
  const size = anchor.height();
  if (transformer.height() + 2 * transformer.padding() < 3 * size) {
    anchor.offsetX(anchor.offsetX() + outwards * size);
  }
}

/**
 * Called by the transformer with the frame it is about to give the node, in
 * stage pixels. Returning the old box refuses the step.
 */
function boundBox(oldBox: Konva.Box, newBox: Konva.Box): Konva.Box {
  const gesture = transformGesture.value;
  const item = gesture ? findItem(gesture.id) : undefined;
  const anchor = transformerRef.value?.getNode().getActiveAnchor() ?? null;
  if (!item || anchor === null || anchor === ROTATE_ANCHOR) return newBox;

  const { scale } = viewport.value;
  const scalesText = item.type === "text" && isCornerAnchor(anchor);
  const minWidth =
    item.type === "text" ? minTextWidth(item.fontSize) : MIN_ITEM_SIDE_MM;
  if (newBox.width < minWidth * scale) return oldBox;
  if (item.type === "photo" && newBox.height < MIN_ITEM_SIDE_MM * scale) {
    return oldBox;
  }
  if (scalesText) {
    const fontSize = (item.fontSize * newBox.width) / oldBox.width;
    if (fontSize < MIN_FONT_SIZE_PT || fontSize > MAX_FONT_SIZE_PT) {
      return oldBox;
    }
  }

  // The grid is for edges parallel to it: an item turned by quarter turns
  // snaps like one that is not turned, any other angle is left free.
  const turns = quarterTurns(item.rotation);
  if (!ui.gridEnabled || turns === null) return newBox;
  const snapped = snapTurnedBox(
    stageRectToPage(newBox, viewport.value),
    anchor,
    turns
  );
  return {
    ...pageRectToStage(snapped, viewport.value),
    rotation: newBox.rotation
  };
}

/** Space the transformer keeps between the frame of an item and its handles. */
function transformerPadding(item: Item): number {
  // Keeps the handles off the first and last letters of a text.
  return item.type === "text" ? HANDLE_SIZE_PX[pointer] / 2 : 0;
}

/**
 * Side of the selected item the rotation handle is on, as an angle around
 * its frame: the top, unless the handle would be off the canvas there.
 */
const rotateHandleAngle = ref(0);

watchEffect(() => {
  const item = doc.selectedItem;
  // Not while a handle is held: turning an item must not make the handle
  // under the pointer jump to another side.
  if (!item || transformGesture.value !== null) return;
  const { scale } = viewport.value;
  rotateHandleAngle.value = rotateHandleSide(
    {
      ...pageToStage(item, viewport.value),
      width: item.width * scale,
      height: item.height * scale,
      rotation: item.rotation
    },
    ROTATE_HANDLE_OFFSET_PX[pointer] + transformerPadding(item),
    stageSize.value,
    HANDLE_SIZE_PX[pointer] / 2
  );
});

const transformerConfig = computed<Konva.TransformerConfig>(() => {
  const item = doc.selectedItem;
  return {
    enabledAnchors: item?.type === "text" ? TEXT_ANCHORS : PHOTO_ANCHORS,
    padding: item ? transformerPadding(item) : 0,
    keepRatio: true,
    flipEnabled: false,
    rotationSnaps: ROTATION_SNAPS,
    rotationSnapTolerance: ROTATION_SNAP_TOLERANCE_DEG,
    rotateAnchorOffset: ROTATE_HANDLE_OFFSET_PX[pointer],
    rotateAnchorAngle: rotateHandleAngle.value,
    anchorSize: HANDLE_SIZE_PX[pointer],
    anchorCornerRadius: HANDLE_SIZE_PX[pointer] / 2,
    anchorFill: "#ffffff",
    anchorStroke: accentColor,
    borderStroke: accentColor,
    anchorStyleFunc: styleAnchor,
    boundBoxFunc: boundBox
  };
});

function onTransformStart(event: Konva.KonvaEventObject<Event>): void {
  const id = itemIdOf(event.target);
  transformGesture.value = id ? { id, moved: false } : null;
  // One gesture at a time. A finger that was dragging an item, or resting on
  // one, when another took the handle stops here: drag events are not
  // handled during a transform (see onDragEnd), so the node would leave the
  // document behind. What the drag did so far is a step of its own.
  for (const node of contentRef.value?.getNode().getChildren() ?? []) {
    node.stopDrag();
  }
  doc.commit();
}

// Runs on every step of a resize or rotation. The node is brought back to a
// plain frame (no scale) and the document follows, without an undo step.
function onTransform(event: Konva.KonvaEventObject<Event>): void {
  const node = event.target;
  const gesture = transformGesture.value;
  // The item of the node, not the selected one: the selection may have moved
  // on while the handle was held.
  const item = gesture ? findItem(gesture.id) : undefined;
  const anchor = transformerRef.value?.getNode().getActiveAnchor() ?? null;
  if (!gesture || !item || node.id() !== item.id) return;
  gesture.moved = true;

  if (anchor === ROTATE_ANCHOR) {
    // The transformer turns the node around its centre: the centre and the
    // size are put back as they were, so that rounding cannot move them.
    const scale = item.type === "text" ? TEXT_NODE_SCALE : 1;
    node.setAttrs({ x: item.x, y: item.y, scaleX: scale, scaleY: scale });
    doc.updateItem(item.id, { rotation: node.rotation() }, { transient: true });
  } else if (item.type === "photo") {
    doc.updateItem(item.id, bakePhotoTransform(node), { transient: true });
  } else if (node instanceof Konva.Text) {
    doc.updateItem(
      item.id,
      bakeTextTransform(node, item.fontSize, isCornerAnchor(anchor)),
      { transient: true }
    );
  }
}

// One transform is one undo step. The values the pointer left are tidied
// first: a snapped angle is exact, a font size has one decimal, and the
// centre is back on the page.
function onTransformEnd(): void {
  const gesture = transformGesture.value;
  transformGesture.value = null;
  // What a cancelled transform did is about to be dropped as a whole:
  // tidying it would be a change of its own, and a step.
  if (cancelling) return;
  // A handle pressed and released where it was changed nothing: tidying then
  // would turn values that were never rounded (a typed font size) into an
  // undo step that nobody asked for.
  const item = gesture?.moved ? findItem(gesture.id) : undefined;
  if (item) tidyTransformed(item);
  // Also when the item is gone or no longer selected: what the gesture did
  // so far must not stay behind as a change without a step.
  doc.commit();
}

function tidyTransformed(item: Item): void {
  const patch: ItemPatch = { rotation: Math.round(item.rotation * 100) / 100 };
  let centre: Point = item;
  if (item.type === "text") {
    patch.fontSize = Math.round(item.fontSize * 10) / 10;
    const placed = resizeFromTop(
      item,
      measureTextHeight({ ...item, fontSize: patch.fontSize })
    );
    patch.height = placed.height;
    centre = placed;
  }
  Object.assign(patch, clampCentreToPage(centre, page.value.orientation));
  doc.updateItem(item.id, patch, { transient: true });
}

// --- Dragging -------------------------------------------------------------

// Drag events of every node bubble up to the stage; only items are handled
// here (the crop UI handles its own).
function onDragMove(event: Konva.KonvaEventObject<DragEvent>): void {
  // No item is dragged while a handle is held: see onDragEnd.
  if (isTransforming()) return;
  const node = event.target;
  const id = itemIdOf(node);
  const item = id ? findItem(id) : undefined;
  if (!item) return;
  const centre = constrainDrag(
    { ...item, x: node.x(), y: node.y() },
    page.value.orientation,
    ui.gridEnabled
  );
  // Konva moved the node to the pointer; it goes where the item may be.
  node.position(centre);
  doc.updateItem(item.id, centre, { transient: true });
}

function onDragEnd(event: Konva.KonvaEventObject<DragEvent>): void {
  // While a handle is held, the only drags that end are the ones stopped on
  // purpose (onPointerDown, onTransformStart), and Konva reports the end of
  // a drag even for a node that was pressed and never moved. A step recorded
  // now would cut the transform in progress in two. A cancelled drag is not
  // a step either: what it did is dropped right after.
  if (cancelling || isTransforming()) return;
  if (itemIdOf(event.target)) doc.commit();
}

// --- Crop mode ------------------------------------------------------------

const cropItem = computed<PhotoItem | null>(() => {
  const item = doc.selectedItem;
  return item?.type === "photo" && item.id === ui.cropItemId ? item : null;
});

const cropAsset = computed(() =>
  cropItem.value ? assets.get(cropItem.value.assetId) : undefined
);

const cropImageFrame = computed(() =>
  cropItem.value && cropAsset.value
    ? fullImageFrame(cropItem.value, cropAsset.value)
    : null
);

/** Identifies the frame of an item a crop rectangle is drawn on. */
function cropSignature(item: PhotoItem): string {
  return [item.id, item.width, item.height, ...Object.values(item.crop)].join();
}

interface CropDraft {
  signature: string;
  rect: Rect;
}

/**
 * The rectangle drawn so far, in the local frame of the item, with the
 * signature of that frame. Should the item change under it (undo from the
 * toolbar), the rectangle no longer means anything and is ignored.
 */
const cropDraft = ref<CropDraft | null>(null);

function draftRect(item: PhotoItem): Rect | null {
  const draft = cropDraft.value;
  return draft?.signature === cropSignature(item) ? draft.rect : null;
}

/** Crop rectangle shown: the one drawn, or else the frame of the item. */
const cropRect = computed<Rect | null>({
  get() {
    const item = cropItem.value;
    return item ? (draftRect(item) ?? itemCropRect(item)) : null;
  },
  set(rect) {
    const item = cropItem.value;
    cropDraft.value =
      item && rect ? { signature: cropSignature(item), rect } : null;
  }
});

// Leaving crop mode applies the rectangle, however the mode ends: Enter, a
// click outside the image, the toolbar button, or anything that moves the
// selection. Synchronous: the item that was being cropped is known only now.
watch(
  () => ui.cropItemId,
  (_current, previous) => {
    const item = previous ? findItem(previous) : undefined;
    const rect = item?.type === "photo" ? draftRect(item) : null;
    cropDraft.value = null;
    if (item?.type !== "photo" || !rect) return;
    const asset = assets.get(item.assetId);
    // A rectangle dragged back to where it started must not create an undo
    // step out of rounding.
    if (!asset || sameRect(rect, itemCropRect(item))) return;
    doc.updateItem(
      item.id,
      cropPatch(item, asset, rect, page.value.orientation)
    );
  },
  { flush: "sync" }
);

function cancelCrop(): void {
  // Without a drawn rectangle there is nothing to apply.
  cropDraft.value = null;
  ui.stopCrop();
}

// --- Text editing ---------------------------------------------------------

const editingItem = computed<TextItem | null>(() => {
  const item = doc.selectedItem;
  return item?.type === "text" && item.id === ui.editingTextId ? item : null;
});

function commitTextEdit(text: string): void {
  const item = editingItem.value;
  ui.stopTextEdit();
  if (!item) return;
  if (text.trim() === "") {
    doc.removeItem(item.id);
  } else if (text !== item.text) {
    const height = measureTextHeight({ ...item, text });
    doc.updateItem(item.id, { text, ...resizeFromTop(item, height) });
  }
}

/**
 * Room kept around a text being typed in a zoomed view: a margin, and along
 * the top and the bottom what floats over the canvas there, which would
 * cover the text brought next to the edge.
 */
const revealMargins = computed<EdgeInsets>(() => ({
  top: REVEAL_MARGIN_PX + (props.coveredEdges?.top ?? 0),
  right: REVEAL_MARGIN_PX,
  bottom: REVEAL_MARGIN_PX + (props.coveredEdges?.bottom ?? 0),
  left: REVEAL_MARGIN_PX
}));

// A text typed in a zoomed view must stay in sight when the canvas changes
// size under it: the keyboard takes the lower half of the canvas as it opens.
// The view moves by what shows the block again. The whole page needs
// nothing: it is fitted to the canvas, whatever its size. The margins are
// watched too: the format bar is measured, and may change edge, only after
// the editing has started.
watch(
  [editingItem, stageSize, revealMargins],
  () => {
    const item = editingItem.value;
    if (!item || !view.zoomedIn) return;
    const shown = viewport.value;
    const revealed = revealRect(
      shown,
      pageRectToStage(itemBounds(item), shown),
      stageSize.value,
      revealMargins.value
    );
    if (revealed !== shown) view.setViewport(revealed);
  },
  { flush: "post" }
);

// --- View gestures --------------------------------------------------------

/**
 * What the first finger of a gesture found when it came down, noted before
 * the canvas selects with it: a second finger that makes a pinch of the
 * gesture puts it back.
 */
let pressed: { selectedId: string | null; cropDraft: CropDraft | null } | null =
  null;

/**
 * True while the gestures on items are being stopped to be dropped: Konva
 * reports their end at once, and nothing must be made of it.
 */
let cancelling = false;

function notePress(): void {
  // The moves made with the arrow keys so far are a step of their own: a
  // gesture that is dropped must not take them with it.
  endNudge();
  pressed = { selectedId: doc.selectedId, cropDraft: cropDraft.value };
}

/**
 * Two fingers mean the page. What the first one started on the canvas
 * before the second came down (a selection, a drag, a resize, a crop
 * rectangle) is put back as if it had not been there, without an undo step.
 */
function cancelItemGesture(): void {
  const stage = contentRef.value?.getNode().getStage();
  if (!stage) return;
  cancelling = true;
  try {
    stopItemGestures(stage, transformerRef.value?.getNode());
  } finally {
    cancelling = false;
  }
  // The nodes follow the document back: every step of a drag or of a
  // transform leaves its node where it writes the item, and only attributes
  // that change in the document are given to a node again.
  doc.discardTransient();
  if (!pressed) return;
  cropDraft.value = pressed.cropDraft;
  doc.select(pressed.selectedId);
}

const gestures = useViewGestures({
  container: containerRef,
  viewport,
  frame,
  setViewport: view.setViewport,
  // A readied drag as well: a finger that has not moved yet already holds
  // the item or the handle it came down on.
  isGrabbed: () => Konva.isDragReady() || isTransforming(),
  isBusy: () => Konva.isDragging() || isTransforming(),
  onPress: notePress,
  cancelItemGesture
});

// --- Pointer --------------------------------------------------------------

/**
 * Takes the focus away from the HTML control that has it. Konva cancels the
 * touches that land on the canvas, so the browser never does it for a touch:
 * a field of the format bar would keep the value typed in it and the
 * keyboard, and go on taking the editing keys for itself.
 */
function releaseFocus(): void {
  const active = document.activeElement;
  if (active instanceof HTMLElement && active !== document.body) active.blur();
}

function onPointerDown(event: PointerEventObject): void {
  // A finger on the empty area may be the first of a pinch, or pan the view.
  // Neither ends the text being typed, and ending it here could not be put
  // back when the gesture turns out to be one: the keyboard closes, the
  // canvas grows under the fingers, a block left empty is deleted. Konva
  // cancels the touch, so the field keeps the focus; the tap, if the press
  // ends as one, is what ends the text (see onClick).
  if (
    event.evt.type === "touchstart" &&
    ui.editingTextId !== null &&
    isBackdrop(event.target)
  ) {
    return;
  }
  // Before anything changes the selection: the text typed so far would be
  // dropped, and a value typed in the format bar, which is applied when its
  // field loses the focus, would go to the item selected next.
  textEditorRef.value?.commit();
  releaseFocus();
  endNudge();
  if (isTransforming()) {
    // Another finger while a handle is held: it must neither move the
    // selection under the transformer nor drag another item meanwhile.
    // Stopping the drag fires its end: onDragEnd ignores it.
    if (itemIdOf(event.target)) event.target.stopDrag();
    return;
  }
  if (ui.cropItemId !== null) return;
  // On press, not on click, so that an item can be dragged straight away.
  const id = itemIdOf(event.target);
  if (id) doc.select(id);
}

/** Whether the node is the empty part of the canvas, page or work area. */
function isBackdrop(node: Konva.Node): boolean {
  return node === node.getStage() || node.hasName(BACKDROP_NODE_NAME);
}

/**
 * When a tap or a click outside the image last confirmed a crop. The crop
 * is over by the time a second tap is reported as a double tap: nothing
 * else tells that the first one was not a tap on the page.
 */
let cropConfirmedAt = Number.NEGATIVE_INFINITY;

function onClick(event: PointerEventObject): void {
  // The press that ends here moved the page: lifting the fingers of a pinch
  // on the empty area must neither deselect nor confirm a crop.
  if (gestures.tapSuppressed() || isTransforming()) return;
  const { target } = event;
  if (ui.cropItemId !== null) {
    if (!target.findAncestor(`.${CROP_NODE_NAME}`)) {
      ui.stopCrop();
      cropConfirmedAt = performance.now();
    }
  } else if (isBackdrop(target)) {
    // Still being typed after a press: that of a finger, which left it to
    // the tap (see onPointerDown). As on any press outside the text, what
    // was typed is kept before the selection goes.
    if (ui.editingTextId !== null) {
      textEditorRef.value?.commit();
      releaseFocus();
    }
    doc.select(null);
  }
}

/**
 * Whether a double click or a double tap means nothing. Konva counts the
 * lift of a finger that pinched as a first tap: a tap right after it is not
 * the second half of a double tap.
 */
function doublePressIgnored(): boolean {
  return (
    gestures.tapSuppressed() || gestures.recentlyEnded() || isTransforming()
  );
}

/** Opens the item under a double press: a photo to crop, a text to type. */
function openItem(target: Konva.Node): boolean {
  const id = itemIdOf(target);
  const item = id ? findItem(id) : undefined;
  if (item?.type === "photo") ui.startCrop(item.id);
  else if (item?.type === "text") ui.startTextEdit(item.id);
  return item !== undefined;
}

function onDoubleClick(event: PointerEventObject): void {
  if (!doublePressIgnored()) openItem(event.target);
}

/**
 * Where on the stage the finger that made a tap was lifted. Not the pointer
 * position of the stage: Konva takes it from the fingers still down, wherever
 * they are, before the one that was lifted, and a thumb resting on a bar
 * while the other hand taps would be taken for the tap.
 */
function tapPoint(event: PointerEventObject): Point | null {
  const { evt } = event;
  const touch = "changedTouches" in evt ? evt.changedTouches.item(0) : null;
  if (touch) return gestures.toStagePoint(touch.clientX, touch.clientY);
  return event.target.getStage()?.getPointerPosition() ?? null;
}

function onDoubleTap(event: PointerEventObject): void {
  if (doublePressIgnored() || openItem(event.target)) return;
  // Fingers only: a mouse has its wheel and the keys. Not while cropping,
  // where a tap outside the image is the way to confirm: two of them
  // confirm, and do not zoom as well.
  const confirmedCrop =
    performance.now() - cropConfirmedAt < Konva.dblClickWindow;
  const point = tapPoint(event);
  if (point && !confirmedCrop && isBackdrop(event.target)) {
    gestures.toggleZoomAt(point);
  }
}

// --- Keyboard -------------------------------------------------------------

function ownsKeys(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(KEY_OWNERS) !== null;
}

/**
 * True while arrow keys have moved the selected item without an undo step
 * yet. A key held down repeats some thirty times a second: one step per
 * repeat would fill the whole history in a few seconds.
 */
let nudging = false;

function nudge(item: Item, direction: Point, large: boolean): void {
  const step = large
    ? NUDGE_LARGE_MM
    : ui.gridEnabled
      ? GRID_STEP_MM
      : NUDGE_MM;
  nudging = true;
  doc.updateItem(
    item.id,
    clampCentreToPage(
      { x: item.x + direction.x * step, y: item.y + direction.y * step },
      page.value.orientation
    ),
    { transient: true }
  );
}

/** Makes one undo step of the moves made with the arrow keys so far. */
function endNudge(): void {
  if (!nudging) return;
  nudging = false;
  doc.commit();
}

function showPage(index: number): void {
  // What is being edited belongs to the page shown: see settleEdits.
  ui.settleEdits();
  doc.goToPage(index);
}

/**
 * The command of a key that changes what is shown, the zoom or the page, or
 * null when the key is not one.
 */
function viewKeyCommand(event: KeyboardEvent): (() => void) | null {
  if (event.ctrlKey || event.metaKey) {
    if (event.key === "=" || event.key === "+") {
      return () => view.zoomBy(ZOOM_STEP);
    }
    if (event.key === "-") return () => view.zoomBy(1 / ZOOM_STEP);
    // Also by its place on the keyboard: where digits are typed with Shift
    // (a French keyboard), the key alone gives another character.
    if (event.key === "0" || event.code === "Digit0") return view.zoomToFit;
    return null;
  }
  // A crop is ended with its own keys, not by leaving its page.
  if (ui.cropItemId !== null) return null;
  if (event.key === "PageUp") return () => showPage(doc.currentPageIndex - 1);
  if (event.key === "PageDown") return () => showPage(doc.currentPageIndex + 1);
  return null;
}

/** The editing command of a key, or null when the key is not one. */
function keyCommand(event: KeyboardEvent): (() => void) | null {
  const viewCommand = viewKeyCommand(event);
  if (viewCommand) {
    // Not under an item that follows a pointer: it would jump with the view,
    // or be left half moved on the page that is no longer shown.
    return () => {
      if (!Konva.isDragging()) viewCommand();
    };
  }

  if (ui.cropItemId !== null) {
    if (event.key === "Enter") return ui.stopCrop;
    if (event.key === "Escape") return cancelCrop;
    return null;
  }

  if (event.ctrlKey || event.metaKey) {
    const key = event.key.toLowerCase();
    if (key === "z" && !event.shiftKey) return doc.undo;
    if (key === "y" || key === "z") return doc.redo;
    return null;
  }

  const item = doc.selectedItem;
  if (!item) return null;
  const direction = ARROW_KEYS[event.key];
  if (direction) return () => nudge(item, direction, event.shiftKey);
  if (event.key === "Delete" || event.key === "Backspace") {
    return () => doc.removeItem(item.id);
  }
  if (event.key === "Escape") return () => doc.select(null);
  return null;
}

function onKeyDown(event: KeyboardEvent): void {
  if (ui.editingTextId !== null || ownsKeys(event.target)) return;
  // The photo dialog covers the whole page, and a button clicked in it gives
  // the focus up (see releasePointerFocus): the focus alone would not tell
  // that the keys are the dialog's. Escape must close it, not deselect an
  // item nobody sees, and Delete must not remove that item.
  if (ui.photoDialogOpen) return;
  const command = keyCommand(event);
  if (!command) return;
  // The key is spent: a toolbar button that still has the focus must not
  // also act on it (Enter would toggle the crop button again).
  event.preventDefault();
  event.stopPropagation();
  // While a handle is held the key does nothing: deleting or deselecting the
  // item, or undoing, would pull it from under the transform in progress.
  if (isTransforming()) return;
  // Any other command comes after the moves made so far, as a step of its own.
  if (!ARROW_KEYS[event.key]) endNudge();
  command();
}

function onKeyUp(event: KeyboardEvent): void {
  if (ARROW_KEYS[event.key]) endNudge();
}

// --- Export ---------------------------------------------------------------

/**
 * Renders the current page, white background and content only, at the given
 * number of pixels per millimetre.
 */
async function renderPage(pixelRatio: number): Promise<HTMLCanvasElement> {
  await loadFonts();
  const assetIds = new Set(
    page.value.items.flatMap(item =>
      item.type === "photo" ? [item.assetId] : []
    )
  );
  // Every image is tried before giving up, so that one failure does not
  // leave the others unloaded for the next attempt.
  await ensureImages(assetIds);
  const missing = [...assetIds].filter(assetId => !drawableImage(assetId));
  if (missing.length > 0) {
    // The page would be rendered with a grey box in place of each photo.
    throw new Error(`photos could not be decoded: ${missing.join(", ")}`);
  }
  // Fonts and images reach their Konva nodes on the next render.
  await nextTick();
  const content = contentRef.value?.getNode();
  if (!content) throw new Error("the editor canvas is not mounted");
  return renderPageCanvas(
    content,
    pageDimensions.value,
    viewport.value,
    pixelRatio
  );
}

// --- Lifecycle ------------------------------------------------------------

onMounted(() => {
  measureContainer();
  if (containerRef.value) resizeObserver.observe(containerRef.value);
  ui.setCanvasBridge(canvasBridge);
  void loadFonts();
  document.fonts.addEventListener("loadingdone", onFontsChanged);
  // Capture phase: see onKeyDown.
  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("keyup", onKeyUp, true);
  // The release of a key held when the window loses the focus is never seen.
  window.addEventListener("blur", endNudge);
});

onBeforeUnmount(() => {
  resizeObserver.disconnect();
  ui.setCanvasBridge(null);
  document.fonts.removeEventListener("loadingdone", onFontsChanged);
  window.removeEventListener("keydown", onKeyDown, true);
  window.removeEventListener("keyup", onKeyUp, true);
  window.removeEventListener("blur", endNudge);
  endNudge();
});

defineExpose({ renderPage });
</script>

<style scoped>
.editor-canvas {
  position: relative;
  flex: 1 1 auto;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  /* Not hidden: a hidden box can still be scrolled, and the browser scrolls
     it to show a focused field that a zoomed view leaves partly outside. */
  overflow: clip;
  /* Gestures on the page belong to the editor, not to the browser. */
  touch-action: none;
  overscroll-behavior: none;
  user-select: none;
  -webkit-tap-highlight-color: transparent;
}

/* Out of the flow, so that the canvas size never feeds back into the layout
   that it is measured from. */
.editor-canvas__stage {
  position: absolute;
  inset: 0;
}
</style>
