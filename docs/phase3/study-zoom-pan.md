# Phase 3 study: zoom-pan

Superseded where it conflicts with implementation-plan.md.

## 1. Decisions in one screen
- The view is declarative state in the editor-ui store: `pageZoom: PageZoom | null` (null = whole page). `PageZoom = { scale (px/mm), centre (page mm shown at the centre of the canvas) }`. EditorCanvas keeps ONE computed `viewport = resolveViewport(ui.pageZoom, frame)`; everything downstream (root groups, boundBox, TextEditor, CropOverlay, rotate handle side, renderPage) is untouched.
- Gestures are read from native DOM events on the `.editor-canvas` container, in the capture phase, i.e. before Konva's own listeners on `.konvajs-content` (Stage.js:388-397, bubble phase, passive:false). Konva flags stay at their defaults (`hitOnDragEnabled=false`, `capturePointerEventsEnabled=false`).
- Touch: 1 finger on an item/handle = Konva as today; 1 finger on empty area = pan (a no-op at fit, because bounds pin the page); 2 fingers = pinch zoom + pan anchored at the midpoint. No inertia, no rubber band, hard limits.
- Second finger during an item gesture: within 300 ms of the first finger (or before the item moved) the item gesture is cancelled and reverted (0 undo step) and the pinch starts; later than that the second finger is ignored and the gesture ends normally (1 step). Never anything else.
- Mouse/trackpad: wheel = pan, Ctrl/Cmd+wheel (and Chrome trackpad pinch, which arrives as wheel+ctrlKey) = zoom at the pointer, left-drag on empty area = pan, Ctrl +/-/0 keys. A small ZoomControl floats bottom-right of the work area.
- Min zoom = fit. Max = 16 px/mm (about 10x fit on a phone, 6x on a 15" Chromebook), absolute so it does not change when the keyboard or a drawer resizes the canvas.

## 2. Why this state shape
`centre + scale`, clamped only when resolved, makes every layout change free: resize, rotation, drawer, keyboard all recompute the viewport from the same intent, keep the visible centre, and round-trip exactly when the layout comes back (the store is not rewritten on resize). At `scale <= fit` the resolver returns `fitViewport(...)` itself, so fit and zoomed views are continuous (including `pageAlign: 'top'`: an axis in which the page fits is pinned exactly where fit puts it).
Rejected: raw `{scale,x,y}` in stage pixels (needs imperative fix-ups on every resize); zoom relative to fit (content shrinks while typing when the keyboard opens); state local to EditorCanvas (cannot be unit-tested: vitest runs in `node` without a DOM, and the component header says it talks to the app only through the stores).

## 3. Event wiring (new composable `use-view-gestures.ts`, DOM only, thin)
Listeners on the container, added in onMounted, removed in onBeforeUnmount:
- `touchstart/touchmove/touchend/touchcancel` `{capture:true, passive:false}`
- `wheel` `{capture:true, passive:false}`
- `mousedown` (bubble: runs after Konva, so `Konva.isDragReady()` is already true if a node took the press), then `mousemove/mouseup` on window (capture) while a mouse pan is armed.
Touches whose target is not inside `.konvajs-content` (the text-editing textarea) are neither tracked nor blocked. The composable keeps its own `Map<identifier, Point>` of touches that started on the stage (pruned against `event.touches` on every touchstart), converts client to stage coordinates with the container's bounding rect, and feeds the pure reducer of `view-gesture.ts`.
Blocking = `preventDefault()` + `stopPropagation()`. Blocked: the touchstart of every additional finger (Konva never sees it, so no second drag element, no selection change, no handle grab: Node.js:2350-2372 would otherwise arm a drag per finger and DragAndDrop.js:64-126 would drag both nodes), and every touchmove while panning/pinching (saves Konva's per-touch hit tests, Stage.js:583-661, and keeps DD/Transformer window listeners silent). touchend/touchcancel are never blocked, so Konva's pointer bookkeeping is cleaned up.
"Grabbed" test, generic and public API: `Konva.isDragReady() || transformer.isTransforming()` (Global.js:162, Transformer.js:1428). It is true for items, crop window/handles and transformer anchors; false for backdrops and, in crop mode, for items (content group is not listening).
Rejected: Konva's official multi-touch recipe (stage `touchmove` + `Konva.hitOnDragEnabled = true` + `stage.stopDrag()`): Konva suppresses its move events during a drag or a transform (Stage.js:423-431, 604-607), the flag turns hit-graph drawing back on for every drag frame (Layer.js:394-410), it scales the Stage (here the viewport is on three root groups and the transformer lives in stage pixels), and it has no answer for undo. Pointer Events only: Konva's drag and transformer are driven by touch/mouse events, so ordering and blocking would straddle two event families. Quasar `v-touch-pan`: no pinch.

## 4. Touch state machine (pure reducer, unit-tested)
States: `idle | press | item | pan | pinch | spent`.
- idle + finger down -> `press {id,start,time}` (event passes to Konva: select, arm drag, commit text, as today).
- press + move < slop -> press. At slop (max axis, same metric as Konva, DragAndDrop.js:100-103): grabbed -> `item`; else -> `pan` (origin = current viewport, start = current point).
- press + 2nd finger -> `pinch` (cancelItem: only armed drags and the selection to restore).
- item + 2nd finger: `now - time < PINCH_TAKEOVER_MS` -> cancel + revert -> `pinch`; else finger blocked and ignored, state unchanged.
- pan + 2nd finger -> `pinch` re-based on the current viewport.
- pinch + 3rd finger -> blocked, ignored.
- pinch, one of its fingers lifts -> `pan` with the other one, re-based (no jump); the last finger lifts -> idle.
- pan/item finger lifts with ignored fingers still down -> `spent` until all are up -> idle.
- press finger lifts -> idle (a tap, Konva fires tap/dbltap).
Slop: `DRAG_DISTANCE_PX = { fine: 3, coarse: 8 }`, also set as `dragDistance` on item nodes and crop nodes (per-node attribute, Node.js:1944-1951). With Konva's 3 px default a sloppy tap or a resting finger moves a photo; 8 px is Android's touch slop and makes "two fingers landing on a photo" almost always reach `press -> pinch` with nothing to revert.

## 5. Cancelling an item gesture with exactly 0 undo step
New `doc.discardTransient()` restores the pages of the last committed snapshot (keeps the current page index). In EditorCanvas:
```ts
function cancelItemGesture(): void {
  cancelling = true;
  transformerRef.value?.getNode().stopTransform();      // fires transformend
  for (const node of stage.find((n: Konva.Node) => n.draggable())) node.stopDrag(); // fires dragend, also for armed drags
  cancelling = false;
  doc.discardTransient();
  cropDraft.value = press.cropDraft;
  doc.select(press.selectedId);
}
```
`onTransformEnd` and `onDragEnd` return early while `cancelling` (no tidy, no commit): `stopTransform()` -> `_removeEvents` -> `transformend` (Transformer.js:1437-1441, 1065-1094) and `stopDrag()` -> `dragend` even for a node that never moved (Node.js:2328-2336). The flag must be used, not "discard first": `tidyTransformed` on a reverted item can itself create a step. Nodes go back because vue-konva re-applies every prop that differs from the last one applied (vue-konva-core.js:27-49), and each drag/transform step wrote the document. `press` is a snapshot `{ selectedId, cropDraft }` taken by the composable's `onPress` hook in the capture phase, before `onPointerDown` selects. The phase-2 guards in `onPointerDown`/`onDragMove`/`onDragEnd` stay as they are (they still cover mouse + touch together).
Rejected: always take over (a stray palm reverts a long resize); always commit (a photo silently displaced by a pinch, plus a step nobody asked for); always ignore (pinch fails whenever the first finger lands on a photo, which is most of a zoomed page).

## 6. Taps and double-taps
- `tapSuppressed`: set when the gesture enters pan or pinch (touch) or a mouse pan moves; cleared on the next fresh press. `onClick` and `onDoubleClick` return at once when it is set: otherwise the fingers of a pinch lifting on the backdrop would deselect, or confirm a crop.
- `recentlyEnded()`: true for `Konva.dblClickWindow` (400 ms) after a pan/pinch; `onDoubleClick` ignores double-taps then (Konva records the lift of a pinch finger as a first tap, Stage.js:695-704).
- Double-tap on empty area (touch only, `event.type === 'dbltap'`, target is stage/backdrop, not in crop mode): fit -> zoom to `min(max, 2 x fit)` anchored at the tap; zoomed -> fit. Instant, no animation. Items keep their double-tap (crop, text edit). Mouse double-click on empty area does nothing.

## 7. Mouse, trackpad, keyboard
- wheel: always `preventDefault` + `stopPropagation`; ignored while `Konva.isDragging()`, a transform, or a touch gesture is active. `ctrlKey || metaKey` -> `zoomAt(viewport, pointer, clampScale(scale * wheelZoomFactor(...)))`; else `panBy(viewport, wheelPanDelta(...))` (Shift+wheel = horizontal). Factor = `exp(-clamp(deltaY px, +-30) * 0.01)`: 1.35x per mouse notch, a few % per trackpad pinch event.
- left-button drag on empty area: pan (cursor `grabbing`), suppresses the click. Rejected for now: middle-button and Space+drag pan (wheel covers it; `Konva.dragButtons` includes the middle button).
- keys in `keyCommand`, before the crop branch: Ctrl/Cmd + `=`/`+` -> `ui.zoomBy(ZOOM_STEP)`, `-` -> `ui.zoomBy(1/ZOOM_STEP)`, `0` -> `ui.zoomToFit()`.
Rejected: plain wheel = zoom (a two-finger scroll is indistinguishable from a wheel; editors scroll with the wheel).

## 8. ZoomControl.vue
Floats at the bottom-right of `.editor-page__canvas` in `(index).vue` (same pattern as TextFormatBar, reads the ui store). `>= sm`: `q-btn-group` [-] [label "150%", click = fit] [+]. `< sm` (phone): nothing at fit; when zoomed, one round `fit_screen` button. Percent = scale / fit scale (100% = whole page). When the floating format bar is on the bottom edge, limit its `max-width` by the control's width.
Rejected: zoom buttons in the toolbar (the approved mockup is already full; zoom is a view state, not a document action); "100% = real size" (a CSS px is 1/160 in on Android, so the PDF convention of 96 px/in would be about 60% of real size).
Also: `addToPage()` in EditorToolbar (and the tray's tap-to-add) calls `ui.zoomToFit()` first, so a new item (60% of the page, at its centre) is never created off screen. A drop at a pointer position does not; it uses the new exposed `clientToPage()`.

## 9. Limits and bounds
`zoomLimits(frame) = { min: fit scale, max: max(MAX_SCALE_PX_PER_MM, min) }`. `clampViewport`, per axis: page extent <= container - 2*padding -> pinned (centred; top when `align === 'top'` on y); else offset clamped to `[container - padding - extent, padding]`: the page always covers the padded area, it cannot be lost. Canvas memory does not grow with zoom: layer canvases stay container-sized.
Reset to fit (store watchers): page change, orientation change.

## 10. Resize, rotation, drawer, keyboard
ResizeObserver -> `stageSize` -> `viewport` recomputed; the canvas republishes `ui.setZoomRange(limits)`. Nothing else. While a text is edited in a zoomed view, a `watch([editingItem, stageSize], ..., {flush:'post'})` applies `revealRect` so the block stays visible when the keyboard shrinks the canvas. `.editor-canvas` gets `overflow: clip` (was hidden: a focused textarea partly outside could scroll the container) and `overscroll-behavior: none`. The first finger on the canvas still commits a text edit, as in phase 2.

## 11. What follows the zoom without change
Transformer: lives in stage pixels and listens to `absoluteTransformChange` of its node (Transformer.js:375-388), so anchors keep `HANDLE_SIZE_PX` and `anchorHitRect` margins. Crop handles (`radius = px / scale`), grid dots (`dotSize = px / scale`), margin dashes and page border (`strokeScaleEnabled:false`), page shadow, TextEditor (`pageToStage` + `scale`), `boundBox` and `rotateHandleSide`: all already read `viewport`.

## 12. Performance
Per frame: one Vue update, 3 root groups `setAttrs`, each layer `batchDraw` once per animation frame (Layer.js:277-291). Baseline ships without caching. Measure on the Pixel with 6 photos of 12 MP (chrome://inspect, Performance). Contingencies, in this order, each isolated behind the composable's `onGestureStart/onGestureEnd` hooks:
1. `stage.listening(false)` during pan/pinch (no hit-graph draw, Node.js:969-974), back to true at the end.
2. Gesture-time bitmap of the content group: `content.cache({ x:0, y:0, width, height, pixelRatio: min(scale * Konva.pixelRatio, 2048 / long side) })` at start, `content.clearCache()` at end (Node.js:322-415). One drawImage per frame instead of N full-resolution photos; soft while pinching in, sharp on release. `renderPageCanvas` must then start with `if (content.isCached()) content.clearCache()` (toCanvas keeps cache resolution, Node.js:1771).
3. `Konva.pixelRatio = Math.min(devicePixelRatio, 2)` in a boot file (Global.js:96, before any stage).
The lasting fix for memory and for item drags as well is a display-resolution proxy per asset; it belongs to the asset/tray work, not to this study.

## 13. renderPage
Already independent: `renderPageCanvas` crops `[viewport.x, viewport.y, page * scale]` and uses `pixelRatio / scale`; `_toKonvaCanvas` accepts negative x/y and does no culling (Node.js:1726-1759). Hardening: extract `renderRegion(page, viewport, pixelRatio)` and pass `width = (outputWidth + 0.5) * scale / pixelRatio` (same for height), because `SceneCanvas` floors `width * pixelRatio` and an arbitrary zoom scale can lose the last pixel column. `renderPage` keeps reading `viewport.value` after its `nextTick()`.

## 14. Exact changes to EditorCanvas.vue
1. `frame` computed (`container: stageSize, page: pageDimensions, padding: FIT_PADDING_PX, align: props.pageAlign ?? 'centre', maxScale: MAX_SCALE_PX_PER_MM`); `viewport = computed(() => resolveViewport(ui.pageZoom, frame.value))`; `watch(() => zoomLimits(frame.value), ui.setZoomRange, { immediate: true })`.
2. `frameConfig`: add `dragDistance: DRAG_DISTANCE_PX[pointer]`; pass the same to CropOverlay as a new prop for its window and handles.
3. `const view = useViewGestures({ container, viewport, frame, setViewport: v => ui.setPageZoom(viewportToZoom(clampViewport(v, frame.value), stageSize.value)), isGrabbed, isBusy, onPress, cancelItemGesture })`.
4. `onTransformEnd`, `onDragEnd`: `if (cancelling) { transformGesture.value = null; return; }` first.
5. `onClick`: `if (view.tapSuppressed() || isTransforming()) return;`. `onDoubleClick`: same plus `view.recentlyEnded()`, and the empty-area dbltap branch calling `view.toggleZoomAt(point)`.
6. `keyCommand`: zoom keys first.
7. Reveal watch for text editing; CSS `overflow: clip; overscroll-behavior: none`.
8. `defineExpose({ renderPage, clientToPage })`.
9. Remove the comment "It always fits the page today".

## 15. Order of work
1. viewport.ts functions + tests. 2. `discardTransient`, ui zoom state + tests. 3. EditorCanvas on `resolveViewport` (nothing visible changes at fit), key shortcuts, `renderRegion`. 4. ZoomControl + i18n: zoom usable with the mouse. 5. view-gesture.ts reducer + tests. 6. Composable: wheel, mouse pan, then touch (Chrome device emulation: Shift+drag pinches), cancel hooks, tap rules. 7. Text-edit reveal. 8. Pixel session (checklist + performance, decide contingencies). 9. Chromebook session.

## STORE API
// ---- src/editor/canvas/viewport.ts (pure) ----
export interface PageZoom { scale: number; centre: Point }      // px per mm; page point (mm) at the centre of the container
export interface ZoomLimits { min: number; max: number }        // min = fit scale
export interface ViewFrame { container: Size; page: Size; padding: number; align: PageAlign; maxScale: number }
export const FIT_TOLERANCE = 1e-3;

export function zoomLimits(frame: ViewFrame): ZoomLimits;                       // { min: fitViewport(...).scale, max: Math.max(frame.maxScale, min) }
export function clampScale(scale: number, limits: ZoomLimits): number;
export function isFitScale(scale: number, limits: ZoomLimits): boolean;         // scale <= min * (1 + FIT_TOLERANCE)
export function clampViewport(viewport: Viewport, frame: ViewFrame): Viewport;  // per axis: fits -> pinned (centred, or padding when align top on y); else offset in [container - padding - extent, padding]
export function zoomAt(viewport: Viewport, anchor: Point, scale: number): Viewport; // x' = anchor.x - (anchor.x - x) * scale / viewport.scale
export function panBy(viewport: Viewport, delta: Point): Viewport;
export function pinchViewport(origin: Viewport, startA: Point, startB: Point, a: Point, b: Point, limits: ZoomLimits): Viewport;
  // scale = clampScale(origin.scale * |ab| / |startA startB|) (ratio 1 when the start distance < 1 px);
  // the page point under the start midpoint is under the current midpoint. Always computed from the gesture origin: no drift.
export function viewportToZoom(viewport: Viewport, container: Size): PageZoom;  // centre = stageToPage(container centre, viewport)
export function resolveViewport(zoom: PageZoom | null, frame: ViewFrame): Viewport;
  // null or isFitScale -> fitViewport(container, page, padding, align); else clampViewport({ scale: clampScale, x: w/2 - centre.x*scale, y: h/2 - centre.y*scale })
export function revealRect(viewport: Viewport, rect: Rect /* stage px */, container: Size, margin: number): Viewport; // smallest pan; a rect larger than the room is aligned on its top-left; same object when nothing moves
export function wheelZoomFactor(deltaY: number, deltaMode: number): number;     // exp(-clamp(px, -WHEEL_MAX_STEP_PX, WHEEL_MAX_STEP_PX) * WHEEL_ZOOM_RATE); line mode x16, page mode x100
export function wheelPanDelta(wheel: { deltaX: number; deltaY: number; deltaMode: number; shiftKey: boolean }, container: Size): Point; // (-dx, -dy); Shift with deltaX === 0 pans across

// ---- src/editor/canvas/render-page.ts ----
export function renderRegion(page: Size, viewport: Viewport, pixelRatio: number): { x: number; y: number; width: number; height: number; pixelRatio: number; outputWidth: number; outputHeight: number };

// ---- src/editor/canvas/view-gesture.ts (pure) ----
export type TouchGesture =
  | { kind: "idle" }
  | { kind: "press"; id: number; start: Point; time: number }
  | { kind: "item"; id: number; time: number }
  | { kind: "pan"; id: number; start: Point; origin: Viewport }
  | { kind: "pinch"; a: number; b: number; startA: Point; startB: Point; origin: Viewport }
  | { kind: "spent" };
export interface GestureStep {
  state: TouchGesture;
  block: boolean;            // keep the event from Konva and prevent its default
  cancelItem: boolean;       // stop and revert the item gesture in progress
  viewport: Viewport | null; // requested viewport, before bounds
  ended: boolean;            // a pan or pinch is over
}
export function touchDown(state: TouchGesture, touches: ReadonlyMap<number, Point>, id: number, now: number, viewport: Viewport, takeoverMs: number): GestureStep;
export function touchMove(state: TouchGesture, touches: ReadonlyMap<number, Point>, grabbed: boolean, slop: number, viewport: Viewport, limits: ZoomLimits): GestureStep;
export function touchUp(state: TouchGesture, touches: ReadonlyMap<number, Point> /* after removal */, id: number, viewport: Viewport): GestureStep;

// ---- src/components/editor/canvas/use-view-gestures.ts ----
export interface ViewGestureHost {
  container: Readonly<ShallowRef<HTMLElement | null>>;
  viewport: ComputedRef<Viewport>;
  frame: ComputedRef<ViewFrame>;
  setViewport(viewport: Viewport): void;   // the host clamps and writes ui.setPageZoom
  isGrabbed(): boolean;                    // Konva.isDragReady() || transformer.isTransforming()
  isBusy(): boolean;                       // Konva.isDragging() || transformer.isTransforming()
  onPress(): void;                         // snapshot { selectedId, cropDraft } before Konva sees the press
  cancelItemGesture(): void;
  onGestureStart?(): void;                 // performance contingencies
  onGestureEnd?(): void;
}
export function useViewGestures(host: ViewGestureHost): {
  tapSuppressed(): boolean;
  recentlyEnded(): boolean;
  toStagePoint(clientX: number, clientY: number): Point;
  toggleZoomAt(point: Point): void;        // fit <-> DOUBLE_TAP_ZOOM x fit, anchored at the point
};

// ---- src/stores/document.ts ----
/** Drops what a gesture changed since the last undo step; the page shown and the history are kept. */
function discardTransient(): void;
  // if (snapshot().pages === committed.pages) return; pages.value = JSON.parse(committed.pages); if (!selectedItem.value) selectedId.value = null;
  // NOT restore(committed): that would also put back the page index of the last step.

// ---- src/stores/editor-ui.ts ----
const pageZoom: ShallowRef<PageZoom | null>;        // null = whole page
const zoomRange: ShallowRef<ZoomLimits | null>;     // published by the canvas
const zoomScale: ComputedRef<number | null>;        // clampScale(pageZoom.scale) or range.min
const zoomedIn: ComputedRef<boolean>;               // pageZoom !== null && !isFitScale
const zoomPercent: ComputedRef<number | null>;      // Math.round(zoomScale / range.min * 100)
const canZoomIn: ComputedRef<boolean>;              // zoomScale < range.max * (1 - FIT_TOLERANCE)
const canZoomOut: ComputedRef<boolean>;             // = zoomedIn
function setZoomRange(range: ZoomLimits): void;     // canvas only; does not rewrite pageZoom (layout changes round-trip)
function setPageZoom(zoom: PageZoom | null): void;  // gestures; a scale at or under fit is stored as null, above max is clamped
function zoomToFit(): void;
function zoomBy(factor: number): void;              // buttons and keys: about pageZoom.centre, or the page centre when fitted; no-op without a range
// watchers (sync): currentPageIndex and currentPage.orientation -> pageZoom = null

// ---- EditorCanvas.vue ----
defineExpose({ renderPage, clientToPage });         // clientToPage(clientX: number, clientY: number): Point  (for a drop from the photo tray)

## TESTS
viewport.test.ts / zoomLimits: min equals fitViewport scale for portrait, landscape and a container without a size; max is maxScale, or min when fit already exceeds it
viewport.test.ts / clampViewport: at the fit scale it returns exactly fitViewport for align centre and for align top; an axis that fits is pinned whatever offset is asked; an overflowing axis is clamped at both ends to padding; top alignment is continuous at the scale where the page starts to overflow in height
viewport.test.ts / zoomAt: the page point under the anchor is unchanged (stageToPage before and after); scale 1:1 returns the same viewport; zooming in then back out round-trips
viewport.test.ts / panBy: adds the delta, keeps the scale
viewport.test.ts / pinchViewport: fingers twice as far apart double the scale; the page point under the start midpoint is under the current midpoint; a pure translation of both fingers pans without scaling; scale is clamped to the limits and still anchored at the midpoint; coincident start points do not divide by zero
viewport.test.ts / viewportToZoom and resolveViewport: round-trip for a viewport inside the bounds; null and any scale at or under fit give fitViewport; a scale above max is clamped; shrinking then restoring the container gives back the same viewport (keyboard round-trip); after a container resize the page point at the centre is the same when no bound is hit
viewport.test.ts / revealRect: a visible rect returns the same object; a rect cut on each of the four sides is moved by the smallest amount; a rect larger than the room is aligned on its top-left
viewport.test.ts / wheelZoomFactor and wheelPanDelta: negative deltaY zooms in, positive out; one notch of 100 px is capped (factor <= exp(0.3)); line and page modes are scaled; Shift with only deltaY pans across
view-gesture.test.ts: idle + down -> press, not blocked
view-gesture.test.ts: press + move under the slop stays press; over the slop -> item when grabbed, pan (blocked) when not
view-gesture.test.ts: press + second finger -> pinch, blocked, cancelItem true
view-gesture.test.ts: item + second finger before PINCH_TAKEOVER_MS -> pinch with cancelItem; after it -> state unchanged, blocked, cancelItem false
view-gesture.test.ts: pan + second finger -> pinch whose origin is the current viewport (no jump); pinch + third finger changes nothing and is blocked
view-gesture.test.ts: pinch, one finger up -> pan with the other, re-based, ended false; last finger up -> idle, ended true
view-gesture.test.ts: item finger up while an ignored finger is down -> spent; spent ignores downs and moves; all up -> idle
view-gesture.test.ts: a pinch that never changes distance returns the origin viewport translated by the midpoint move only
document.test.ts / discardTransient: transient updateItem then discard restores the item and adds no undo step (canUndo unchanged, redo stack untouched); a following commit() records nothing; no-op when nothing is pending; keeps currentPageIndex after goToPage; clears the selection only when the selected item no longer exists; a derived update made during the gesture is dropped with it
editor-ui.test.ts / zoom: fitted by default (pageZoom null, percent 100 once a range is set); zoomBy without a range is a no-op; zoomBy from fit zooms about the page centre; zoomBy is clamped at max and canZoomIn turns false; zooming out to fit stores null; setPageZoom with a scale under fit stores null; setZoomRange does not rewrite pageZoom; goToPage and setOrientation reset to fit; undo that changes the page resets to fit
render-page.test.ts / renderRegion: for the fit viewport and for awkward zoomed ones (scale 7.3, negative offsets) Math.floor(width * pixelRatio) equals Math.round(page.width * ratio), same for height; x and y equal the viewport offsets; the output size never depends on the viewport
Manual, desktop browser (not automatable in the node test environment): the 295 existing tests still pass and the page looks identical at fit before any gesture; Ctrl+wheel anchors at the pointer; wheel pans only when zoomed; drag on empty area pans and does not deselect; resize and drag handles keep their size at 400%; crop and text edit work zoomed; export via renderPage is pixel-identical at fit and at 400% zoomed on a corner

## RISKS
Listener ordering is read from Konva 10.11.0 sources (Stage.js:388-397 content listeners in the bubble phase; DragAndDrop.js:28-41 and Transformer.js:800-804 window listeners). The version is pinned exactly in package.json; any Konva upgrade must re-check that a capture listener on an ancestor still runs first and that drags still start from touchstart/mousedown only (Node.js:2352).
Konva is starved of touchmove during a pan or pinch and never sees the touchstart of extra fingers. Its pointer bookkeeping (_pointerStates) is cleaned on touchend, which is always let through, but this relies on behaviour that is not a documented contract. Native pointermove events still reach Konva and are harmless (no app listener).
Performance and memory with several 12 to 48 MP sources are unknown on real hardware: every frame redraws three layers and each photo from its full-resolution image. A decoded 12 MP image is about 48 MB; a 48 MP one can exceed the GPU texture limit of some devices. Contingencies are specified (listening off, gesture-time bitmap, pixel ratio cap) but the lasting fix is a display-resolution proxy per asset, which is outside this study.
The 300 ms takeover window is a judgement: too short and a sloppy two-finger landing drags a photo for one frame before being ignored; too long and a stray palm reverts a real drag. It is one constant, to tune on the device.
Raising dragDistance to 8 px on coarse pointers changes the feel of every item drag (the item catches up 8 px when the drag starts).
How the soft keyboard changes the layout in the Capacitor 8 edge-to-edge web view is not known (container resize, visual viewport only, or the whole view panned). The reveal step only reacts to a container resize; if the keyboard only shrinks the visual viewport, the reveal must also subtract the part hidden under window.visualViewport.
While typing a long text in a zoomed view, the caret can leave the visible area: overflow: clip stops the browser from scrolling the canvas and nothing follows the caret in this phase.
barEdgeAwayFrom in (index).vue chooses the edge of the floating format bar from page coordinates; in a zoomed view the text can be under the bar. Fix when it shows: decide from the item's position on screen (the canvas would publish the visible page rect in the ui store).
Stage resize is expensive (Stage.js:328-341 reallocates every layer canvas and draws synchronously). A drawer that animates the page container width (not verified in Quasar's sources here) would trigger it on every frame of the animation; if it stutters, debounce measureContainer with a trailing delay.
Android gesture navigation: a one-finger pan starting at the screen edge may be taken by the system back gesture and arrive as touchcancel. It is handled like a lift, but the pan will feel interrupted near the edges.
No edge auto-pan: an item dragged to the border of a zoomed view does not scroll the page; the user must zoom out. Accepted for this phase.
Trackpad pinch inside an Android app on ChromeOS is not documented (the Android input-compatibility page only mentions two-finger scrolling: https://developer.android.com/develop/ui/views/touch-and-input/input-compatibility-on-large-screens). The design handles wheel+ctrlKey and synthesized two-finger touches; if neither arrives, the zoom buttons and Ctrl +/- remain.