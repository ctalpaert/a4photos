# Phase 3 study: photo-panel-assets

Superseded where it conflicts with implementation-plan.md.

SCOPE: photo panel, tray, asset lifecycle for phase 3. Design only; nothing was modified. All paths are under /Users/ced/Documents/GitHub/a4photos/front.

## 1. Decisions in one screen
- One panel component (`PhotoPanel`) = sources area + tray. Docked in a `q-drawer` when the window is >= 1024 px wide (`$q.screen.gt.sm`), otherwise inside a maximized `q-dialog` opened by the toolbar "Photos" button.
- Import = system picker, multi-select (plugin `limit: 0`). Rule: an import of exactly ONE photo is placed on the page straight away (and closes the dialog); an import of SEVERAL photos only fills the tray.
- Tap (click, Enter, Space) on a thumbnail places the photo at the default cascade position and selects it. This is the universal interaction.
- Drag: one pointer-events implementation with a floating ghost; active only when the panel is docked. Mouse/pen: any direction. Touch: sideways swipe out of the tray (CSS `touch-action: pan-y` keeps vertical scrolling native). No HTML5 drag and drop.
- Three renditions per asset: original Blob (never shown), thumbnail (JPEG blob + object URL, always kept), display bitmap (`ImageBitmap`, long side <= 2048 px, only for the page shown, closed deterministically).
- Tray removal: only for photos not used on any page. Removed photos become tombstones kept while the undo history can still bring an item back; purged lazily.
- A new `library` store coordinates assets + document; the assets store stays a plain resource registry; the document store stays independent of both.

## 2. Panel layout and components
New folder `src/components/photos/`:
- `PhotoPanel.vue` (props: `draggable: boolean`): column; `PhotoSources` (fixed) on top, `PhotoTray` (scrolls, `flex: 1 1 0; overflow-y: auto; padding-bottom: var(--q-safe-area-inset-bottom, 0px)`) below. Root `@click="releasePointerFocus"` (shared helper, see 9).
- `PhotoSources.vue`: renders the entries of `photoSources` (see 4) as full-width buttons: primary entry `unelevated color="primary"`, others `flat`. Now: "Add photos" (device, icon `add_photo_alternate`, `:loading` while phase is "picking") and, when `import.meta.env.DEV`, "Sample photo". A clearly delimited region `<div class="photo-sources__extra"><!-- phase 4: Google Photos account row and button --></div>` sits between them. Under the buttons, while `library.progress?.phase === "reading"`: `q-linear-progress :value="done/total"`, text `photos.import.progress`, flat "Stop" button -> `library.cancelImport()`. After `importFrom` resolves it builds ONE `$q.notify` from the report (see 5).
- `PhotoTray.vue`: hint line (`photos.hint.docked` / `photos.hint.dialog`), empty state (icon + `photos.empty` + `photos.emptyHint`), CSS grid `grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); gap: 6px; padding: 8px` (3 columns in a 320 px drawer and on a 360 px phone, more on tablets).
- `PhotoTile.vue` (props: `photo: TrayPhoto`, `draggable: boolean`): a square `<button class="photo-tile">` (aria-label `photos.tile.place`) containing `<img :src="thumbnailUrl" loading="lazy" decoding="async" draggable="false">` with `object-fit: cover; aspect-ratio: 1`. Top-right corner shows EITHER a usage badge (`q-badge` with the count, title `photos.tile.used`) when `usage > 0`, OR a sibling remove button (24 px icon `close`, 36 px hit area, aria-label `photos.tile.remove`) when unused; with `@media (hover: hover)` the remove button shows on hover/focus only. CSS: `user-select: none; -webkit-user-drag: none; -webkit-touch-callout: none;` and `touch-action: pan-y` when `draggable`.
- `PhotoPanelDialog.vue`: `<q-dialog v-model="editorUi.photoPanelOpen" maximized no-refocus transition-show="slide-up" transition-hide="slide-down">` with a `q-card.column.no-wrap`: `q-toolbar` (title `photos.title`, close button icon `close`, aria-label `photos.close`) + `<PhotoPanel :draggable="false" class="col" />`. Android back button and Escape close it for free (Quasar History plugin, node_modules/quasar/src/plugins/private.history/History.js, active because `@capacitor/app` is installed). Safe areas are padded by Quasar (QDialog.sass:79-95). `no-refocus` so that Enter does not reopen it from the toolbar button.
- `PhotoDragGhost.vue`: mounted once in the layout; `<Teleport to="body">` fixed element, `pointer-events: none; z-index: 7000` (above dialogs 6000, below notify 9500), shows the dragged thumbnail (96 px long side) centred on the pointer, opacity 0.9 over the canvas, 0.5 elsewhere.

`src/pages/index.vue`: `<q-drawer v-if="editorUi.photoPanelDocked" side="left" behavior="desktop" :model-value="true" :width="320" bordered><PhotoPanel draggable /></q-drawer>`, `<PhotoPanelDialog v-else />`, `<PhotoDragGhost />`, and `watchEffect(() => editorUi.setPhotoPanelDocked($q.screen.gt.sm))`. Verified: `behavior="desktop"` forces docked behaviour and disables the drawer's own swipe TouchPan (QDrawer.js:82-86, 361-372), so it cannot steal the thumbnail swipe.

Alternatives rejected:
- QDrawer in its own mobile (overlay) mode below the breakpoint: contradicts the plan ("boite de dialogue plein ecran"), and its swipe-to-close TouchPan would conflict with gestures in the tray.
- Collapsible docked drawer: at >= 1024 px the A4 page is height-limited (1024x768: page 485 px wide in a 704 px work area), so the drawer costs nothing; a toggle is one more button for no gain.
- Aspect-ratio based docking (also dock on a phone in landscape): more precise but a second rule to test; width threshold only, as the plan says. To reconcile with the layout study if it picks another threshold: the single source of truth is `editorUi.photoPanelDocked`.
- QVirtualScroll / virtualisation: rejected. The tray is capped at 100 tiles of trivial DOM; thumbnails are ~30 KB JPEG / ~0.5 MB decoded, lazily decoded by the browser (`loading="lazy"`); QVirtualScroll virtualises rows, not an auto-fill grid.
- QImg for tiles: wrapper, spinner and transition per tile for no benefit; plain `<img>`.
- Long-press context menu for removal: a second, hidden mechanism; the corner control is visible and identical everywhere, and removal is undoable from the toast.

## 3. Renditions and memory policy
New module `src/editor/image-renditions.ts` (pure size maths + thin DOM wrappers):
- At import, ONE full decode per photo, strictly one photo at a time: `full = await createImageBitmap(blob)` (EXIF orientation applied; this is already what `assets.add` does today for the dimensions), then (a) exact `width/height`, (b) thumbnail: draw `full` on a small canvas (white fill first for transparent PNGs, `imageSmoothingQuality = "high"`), `canvas.toBlob(..., "image/jpeg", 0.8)`, (c) only when the photo will be placed at once (`prime`): the display bitmap, derived from the same `full`; then `full.close()`.
- Thumbnail size: short side 320 px (covers an 84-110 CSS px square tile at DPR 3), long side capped at 960 px for panoramas, never upscaled.
- Display bitmap: `createImageBitmap(full, { resizeWidth, resizeHeight, resizeQuality: "high" })` with long side <= `DISPLAY_MAX_LONG_SIDE_PX = 2048` (about 12.6 MB decoded for 4:3, versus 48 MB for 12 MP and ~200 MB for 48-50 MP). Two-step (decode, then resize the already oriented bitmap) on purpose: it does not depend on how a WebView combines EXIF orientation with resize options. When no downscale is needed the full bitmap itself is the display bitmap.
- Konva accepts it as is: `Konva.Image` config `image: CanvasImageSource` (node_modules/konva/lib/shapes/Image.d.ts:6) and `_setImageLoad` only uses optional `addEventListener` (Image.js:40-49). The item crop stays in SOURCE pixels in the document; only the Konva `crop` attribute is scaled: `scaleCrop(item.crop, asset, bitmap)`.
- When to decode: lazily, when an asset is used by a photo item of the page SHOWN (`assets.display(id)`, one decode at a time through a small serial queue). Photos that are only in the tray never have a decoded full or display image.
- When to release: `EditorCanvas` recomputes the needed set whenever the page content changes, drops the others from its `images` map, and after `nextTick` (Konva nodes updated or destroyed) calls `assets.trimDisplay(needed)`, which CLOSES (`ImageBitmap.close()`) every display bitmap not needed, except the most recently used ones within `DISPLAY_SPARE_BYTES = 64 MB` (instant undo of a deletion and page flip-back). Removal of an asset closes its bitmap at once. Belt and braces: `photoConfig` treats a bitmap with `width === 0` (closed) as missing, because drawing a closed bitmap throws inside the Konva draw.
- Originals are decoded again only by a future full-resolution export (phase 6), which can reuse `scaleBitmap` to decode each photo at the size its printed frame needs.

Alternatives rejected:
- Keep the current full-size `HTMLImageElement` per asset and only drop the map entry per page: release is left to the GC and to Chromium's decode cache; a typical 3x3 photo page is 9 x 48 MB decoded, above what a phone WebView keeps, so every redraw during a drag may re-decode; 48 MP images exceed mobile GPU texture limits.
- Encode the proxy to JPEG and show it through an `<img>` element: an extra encode, quality loss, non-deterministic release.
- One-step `createImageBitmap(blob, {resizeWidth,...})` after parsing the JPEG/PNG/WebP headers for the size: needs header and EXIF parsers; optimisation for later if the transient full bitmap proves too heavy.
- Thumbnails in a Web Worker / OffscreenCanvas: decoding is already asynchronous; the CSP only allows workers in dev (index.html `worker-src` under `ctx.dev`).
- Native thumbnails (ImageDecoder sample size): new Java, no web/dev path, and thumbnails must be regenerable from Blobs when a project is opened (phase 5).
- Using the original blob URL in the tiles: the browser would decode 12 MP per tile.

Optional safety, uses existing native code only (owner question 5): on Android, when the picker reports `width * height > 20 MP` (PickedFile.width/height, filled natively in FilePickerPlugin.java:303-307), route the photo through the existing `ImageConvert.toJpeg({ minLongSide: 3508 })`, which decodes downsampled (ImageConvertPlugin.java:93-100), instead of reading the 48-50 MP original into the WebView.

## 4. Sources (phase 4 ready)
`src/services/photo-sources.ts`:
```ts
export interface PhotoCandidate {
  name: string;
  /** Byte size when the source knows it before loading (for nothing but logs). */
  sourceId?: string; // stable id at the source (Google media item id in phase 4)
  /** Reads, downloads or converts the photo; called once, one candidate at a time. */
  load(signal: AbortSignal): Promise<Blob>;
}
export interface PhotoSource {
  id: AssetSource; // "device" | "google" | "sample"
  /** Lets the user choose photos; null when the user backs out. */
  pick(): Promise<PhotoCandidate[] | null>;
}
export interface PhotoSourceEntry { source: PhotoSource; icon: string; labelKey: string; primary: boolean; devOnly?: boolean }
export const photoSources: PhotoSourceEntry[]; // device (primary), sample (devOnly)
```
Phase 4 adds one entry (and, if it needs an account row, one component in `.photo-sources__extra`); switching which source is primary is one boolean. Nothing in phase 3 imports google-auth, photos-picker or picker-flow.

`src/services/device-photos.ts`: add `pickDevicePhotos(options: { multiple: boolean }): Promise<PickedDevicePhoto[] | null>` where `PickedDevicePhoto = { name: string; mimeType: string; pixels?: number; load(): Promise<DevicePhoto> }`; it calls `FilePicker.pickImages({ limit: multiple ? 0 : 1 })` on native and `pickFiles({ types: ["image/*"], limit })` on web; reading and HEIC conversion move into `load()` so that they run one by one inside the import queue. `pickDevicePhoto()` stays as a wrapper (used by /prototype). Verified in the plugin: only 0 or 1 is honoured (FilePickerPlugin.java:195-203: `limit == 0` -> `PickMultipleVisualMedia()`, else single); the default maximum of `PickMultipleVisualMedia` is `MediaStore.getPickImagesMaxLimit()` (decompiled from androidx.activity 1.11.0, `getMaxItems`), i.e. the app cannot ask for "at most 20"; cancel rejects with "pickFiles canceled." (line 43), which the existing `/cancel/i` test catches; web: `input.multiple = limit === 0` (dist/esm/web.js:68).
`src/services/sample-photo.ts`: `createSamplePhoto()` moved out of EditorToolbar.vue unchanged; `samplePhotoSource` wraps it.

## 5. Import flow (`library.importFrom(source)`)
1. Re-entrancy guard (`busy`). `progress = { phase: "picking", done: 0, total: 0 }`. `library.purge()`.
2. `candidates = await source.pick()`; null -> `{ cancelled: true }`, no message. A throw -> progress cleared, rethrown; the component notifies `photos.errors.picker`.
3. Tray limit: only the first `MAX_TRAY_PHOTOS (100) - photos.length` candidates are processed; the rest counts as `skipped`.
4. `progress = { phase: "reading", done: 0, total: n }`. For each candidate, serially: stop if cancelled; `blob = await candidate.load(signal)`; duplicate test (same `source` + `sourceId`, or same `name` + `blob.size`) -> `duplicates++`, the existing asset is restored if it was dismissed; else `assets.add(blob, { name, source: source.id, sourceId }, { prime: n === 1 })` -> `added++`. Any throw -> `failed++` and the loop goes on. `done++`, then one animation frame is awaited so the bar and the new thumbnail paint.
5. `progress = null`. If exactly one candidate was picked and it gave an asset (new or duplicate): `placedItemId = place(asset.id)`.
6. Returns `ImportReport`. Message built by `PhotoSources.vue`: nothing when a single photo was placed; otherwise the parts `photos.import.added`, `.duplicates`, `.failed`, `.skipped` joined with " · "; type positive, warning when `failed + skipped > 0`, negative when nothing was added.
The import state lives in the store, so it survives the dialog closing and a docked/dialog switch (rotation); the toolbar "Photos" button shows `:loading="library.busy"`.

Alternatives rejected: always "tray only" (one more tap for the commonest case, and a regression from phase 2 where the button places the photo); "place each" (N photos piled at 60 % of the page; a real auto-layout is a feature of its own); parallel processing (peak memory = one full decode per photo in flight); a per-import cap enforced by the picker (the plugin cannot); content hashing for duplicates (`crypto.subtle` is missing on the non-secure LAN dev server, see src/editor/id.ts, and hashing 5 MB per photo is wasted work).

## 6. Placing: tap, drag, drop mapping
- `library.place(assetId, at?)`: `editorUi.endPendingEdits()` (what `addToPage` does today in the toolbar: blur a focused input/textarea, `stopCrop()`), then `documentStore.addPhoto(asset.id, asset.width, asset.height, at ? { centre: at, snapToGrid: editorUi.gridEnabled } : undefined)`, then `editorUi.closePhotoPanel()`. Returns the item id. The item is selected by `addItem` as today.
- Drag controller `src/composables/use-photo-drag.ts` (+ pure `shouldStartDrag(pointerType, dx, dy)` in `src/editor/photo-drag.ts`): `pointerdown` (primary button) on a tile records the start and calls `setPointerCapture`; `pointermove` starts the drag once the distance exceeds 6 px (mouse/pen) or 12 px with `|dx| >= |dy|` (touch); from then on the ghost follows and `overCanvas` is refreshed from `editorUi.pageFromClient`; `pointerup` drops; `pointercancel` (the browser took the touch for a vertical scroll), `lostpointercapture` and Escape cancel. The click that follows a drag is swallowed (flag reset at the next pointerdown). During a drag: `document.documentElement.style.cursor = "grabbing"` and body class `non-selectable`.
- Drop (`library.placeAtClient(assetId, client)`): point outside the canvas element (toolbar, tray, outside the window) -> cancelled, nothing added. Point on the page -> the photo centre is the drop point (grid snap if the grid is on, through the existing `constrainDrag`). Point on the grey work area around the page -> same as a tap (default cascade position).
- Client to page: `EditorCanvas` exposes `clientToPage(client: Point): Point | null` = `stageToPage({ x: client.x - rect.left, y: client.y - rect.top }, viewport.value)` with `rect = containerRef.getBoundingClientRect()` (the stage is `position: absolute; inset: 0` in that container), and `containsClient(client)`. It registers both in the editor-ui store on mount (`setCanvasBridge`) and clears them on unmount, because the panel lives in the layout and the canvas in the routed page. It goes through the single viewport transform, so it stays correct when pinch zoom/pan replaces `fitViewport`.

Alternatives rejected:
- HTML5 drag and drop: does not fire for touch in the Android WebView, mouse behaviour inside the ARC WebView unverified, ghost not controllable; it would be a second code path next to the touch one.
- Quasar `v-touch-pan.horizontal.mouse.mouseAllDir` (TouchPan.js): one directive for both, but with a mouse it detects a pan on the first 1 px move (TouchPan.js:363-368) and swallows the click that follows (comment at 303-312), so a slightly shaky click would no longer place the photo.
- Long-press then drag on touch: needs non-passive touchmove cancelling and competes with scrolling and with the system long-press; the sideways swipe needs none of it, the page being on the right of the tray.
- Konva `stage.setPointersPositions(evt)` + `getPointerPosition()` (Stage.js:851-892) for the mapping: it needs the stage node and a DOM event and overwrites the pointer registry Konva uses for its own drags; a pure function on the container rectangle is testable.
- Drop outside the page clamped to the page edge (half the photo clipped off right after adding) or cancelled (the intent to add was clear).
- provide/inject for the canvas bridge: not reachable from stores, so not unit-testable with the library store.

## 7. Small-screen flow
Toolbar "Photos" -> `editorUi.openPhotoPanel()` -> dialog. Then either: tap a thumbnail -> `place` -> dialog closes -> photo on the page, selected, transformer shown; or "Add photos" -> system picker -> one photo: placed, dialog closes; several: progress bar, thumbnails appear one by one, the dialog stays open, the user taps one. Close cross, Escape and the Android back button close without placing. While the dialog is open the canvas shortcuts are off (`[role="dialog"]` is already in `KEY_OWNERS`, EditorCanvas.vue:203). If the window becomes wide enough while the dialog is open, `setPhotoPanelDocked(true)` closes it.
Contract with the toolbar study: the toolbar loses "Add photo" and "Sample photo" and gains a "Photos" button (icon `photo_library`, label `editor.toolbar.photos`, primary on phones), rendered only when `!editorUi.photoPanelDocked`.

## 8. Tray removal and undo history (precise rule)
- usage(asset) = number of photo items referencing it over ALL pages of the live document.
- A tray tile exists for every asset that is not dismissed, or whose usage > 0.
- `library.remove(id)`: refused (returns false) when usage > 0 (the UI shows the badge instead of the cross, so this is only a guard). Otherwise the asset is dismissed: hidden from the tray, its display bitmap closed. Toast `photos.removed` with action `photos.undo` -> `library.restore(id)`.
- Purge: a dismissed asset is really removed (`assets.remove`: thumbnail URL revoked, blob released) when `documentStore.referencesAsset(id)` is false, i.e. neither the pages nor any undo/redo snapshot mention it. Checked for all tombstones on every `remove()`, at the start of every import, and (phase 5) on save/open. A photo that was never placed is therefore freed immediately.
- Undo/redo that brings back an item of a dismissed asset: usage > 0 again, a watcher clears the dismissed flag, the tile is back. No item can ever point at a missing asset.
- Deleting an item from the page never removes the photo from the tray.
Alternatives rejected: cascade removal (remove from the tray and from every page after a confirm dialog): a destructive multi-page action behind a small button, needs the Dialog plugin and a multi-page store action; can be added later. Eager reference counting with a history revision counter: more store surface for a few MB of compressed blobs. Removing at once and letting undo restore an item without asset: grey boxes, and `renderPage` throws on a missing image. Making tray removal a step of the document history: assets are deliberately outside the history.

## 9. Small shared pieces
- `src/editor/focus.ts`: `releasePointerFocus(event: MouseEvent)` moved from EditorToolbar.vue, used by the toolbar and the panel (a tile clicked with a pointer must not keep the focus, or Enter would place the photo again instead of confirming a crop).
- Constants (src/editor/constants.ts): `THUMBNAIL_SHORT_SIDE_PX = 320`, `THUMBNAIL_MAX_LONG_SIDE_PX = 960`, `THUMBNAIL_JPEG_QUALITY = 0.8`, `DISPLAY_MAX_LONG_SIDE_PX = 2048`, `DISPLAY_SPARE_BYTES = 64 * 2 ** 20`, `MAX_TRAY_PHOTOS = 100`, `PHOTO_DRAG_THRESHOLD_PX = { fine: 6, coarse: 12 }`, `PHOTO_PANEL_WIDTH_PX = 320`.

## 10. i18n keys (en-US / fr)
- editor.toolbar.photos: "Photos" / "Photos" (remove editor.toolbar.addPhoto and editor.toolbar.samplePhoto)
- photos.title: "Photos" / "Photos"; photos.close: "Close" / "Fermer"
- photos.sources.device: "Add photos" / "Ajouter des photos"; photos.sources.sample: "Sample photo" / "Photo de test"
- photos.hint.docked: "Tap a photo, or drag it onto the page." / "Touchez une photo ou faites-la glisser sur la page."
- photos.hint.dialog: "Tap a photo to put it on the page." / "Touchez une photo pour la poser sur la page."
- photos.empty: "No photos yet" / "Aucune photo pour l'instant"; photos.emptyHint: "Add photos to compose your page." / "Ajoutez des photos pour composer votre page."
- photos.tile.place: "Put {name} on the page" / "Poser {name} sur la page"; photos.tile.remove: "Remove {name}" / "Retirer {name}"; photos.tile.used: "Used once | Used {count} times" / "Utilisee 1 fois | Utilisee {count} fois" (with proper accents in the file)
- photos.import.progress: "Adding photos... {done} / {total}" / "Ajout des photos... {done} / {total}"; photos.import.stop: "Stop" / "Arreter"
- photos.import.added: "1 photo added | {count} photos added" / "1 photo ajoutee | {count} photos ajoutees"
- photos.import.duplicates: "1 was already there | {count} were already there" / "1 deja presente | {count} deja presentes"
- photos.import.failed: "1 photo could not be read | {count} photos could not be read" / "1 photo illisible | {count} photos illisibles"
- photos.import.skipped: "The tray is full ({max} photos): 1 photo was left out | The tray is full ({max} photos): {count} photos were left out" / French equivalent
- photos.removed: "Photo removed" / "Photo retiree"; photos.undo: "Undo" / "Annuler"
- photos.errors.picker: "The photo picker could not be opened." / "Impossible d'ouvrir le selecteur de photos."
- editor.errors.addPhoto is kept for a placement that fails.
These are the first messages of the app with named tokens and plurals: see the i18n risk.

## 11. Preparing phase 5 without implementing it
- `Asset` gains `name`, `source`, `sourceId` (the plan's `googleId` generalised): with `id`, `width`, `height` and `blob.type` this is the future `project.json` asset record; the tray order is the insertion order of the assets store.
- Recommended save set (to confirm in phase 5): tray photos (not dismissed) plus every asset referenced by the pages; tombstones and history are not saved.
- `assets.add(..., { id })` accepts a given id so that an opened archive keeps its ids; thumbnails are regenerated from the blobs by the same serial pipeline; `assets.clear()` and `library.reset()` exist for "new/open project"; `documentStore.loadProject` already clears the history, after which `library.purge()` frees everything unreferenced.
- Blobs are stored as they are (IndexedDB can store them for the auto-save).

## 12. Order of work
1. `image-renditions.ts` + constants + tests (pure).
2. Assets store (thumbnail, meta, `display`, `trimDisplay`) + tests; `EditorCanvas` images map to `ImageBitmap`, crop scaling, trim; `CropOverlay` prop type. Check the phase-2 editor unchanged with the existing toolbar button (regression gate).
3. Document store: `addPhoto` options, `referencesAsset` + tests.
4. Editor-ui: panel state, canvas bridge, `endPendingEdits`; `EditorCanvas` exposes and registers `clientToPage` / `containsClient`.
5. `device-photos.ts` multi-pick, `sample-photo.ts`, `photo-sources.ts`; library store + tests.
6. Components (tile, tray, sources, panel) + i18n; docked drawer in the layout; tap to place.
7. Dialog mode + toolbar "Photos" button; remove "Add photo"/"Sample photo" from the toolbar.
8. Pointer drag + ghost + drop.
9. Production build check of interpolated/plural messages; device checks; PLAN.md state update.

## STORE API
// src/editor/types.ts
export type AssetSource = "device" | "google" | "sample";
export interface Asset { id: string; blob: Blob; width: number; height: number; name: string; source: AssetSource; sourceId?: string }

// src/editor/image-renditions.ts
export function renditionSize(source: Size, maxLongSide: number): Size;            // never upscales, sides rounded, >= 1
export function thumbnailSize(source: Size): Size;                                  // short side 320, long side <= 960
export function scaleCrop(crop: Rect, source: Size, rendition: Size): Rect;         // source-pixel crop -> rendition pixels (x and y factors separately)
export function bitmapBytes(size: Size): number;                                    // width * height * 4
export function decodeFull(blob: Blob): Promise<ImageBitmap>;                       // createImageBitmap(blob)
export function encodeThumbnail(full: ImageBitmap, size: Size): Promise<Blob>;      // canvas, white fill, toBlob("image/jpeg", 0.8)
export function scaleBitmap(full: ImageBitmap, size: Size): Promise<ImageBitmap>;   // returns `full` itself when the size is unchanged

// src/stores/assets.ts (useAssetStore) - resource registry, no tray semantics
assets: ComputedRef<Asset[]>                                                        // insertion order
add(blob: Blob, meta?: { name?: string; source?: AssetSource; sourceId?: string }, options?: { prime?: boolean; id?: string }): Promise<Asset>
get(id: string): Asset | undefined
thumbnailUrl(id: string): string | undefined
display(id: string): Promise<ImageBitmap>                                           // long side <= DISPLAY_MAX_LONG_SIDE_PX; one decode at a time; pending promise shared; a failure is not cached
trimDisplay(keep: ReadonlySet<string>, spareBytes?: number): void                   // closes display bitmaps not in keep, least recently used first, beyond spareBytes (default DISPLAY_SPARE_BYTES)
releaseDisplay(id: string): void                                                    // closes one display bitmap now
remove(id: string): void                                                            // closes the bitmap, revokes the thumbnail URL, forgets the asset
clear(): void
// removed: url(id), image(id)

// src/stores/document.ts (useDocumentStore) - additions
addPhoto(assetId: string, pixelWidth: number, pixelHeight: number, options?: { centre?: Point; snapToGrid?: boolean }): string
//   without centre: unchanged (freeCentre cascade). With centre: constrainDrag({ ...size, ...centre, rotation: 0 }, orientation, snapToGrid === true).
referencesAsset(assetId: string): boolean
//   true when `"assetId":"<id>"` occurs in the live pages, the committed snapshot, or any past/future snapshot.

// src/stores/editor-ui.ts (useEditorUiStore) - additions
export interface CanvasBridge { clientToPage(client: Point): Point | null; containsClient(client: Point): boolean }
photoPanelDocked: Ref<boolean>
photoPanelOpen: Ref<boolean>                                                         // dialog state; meaningless while docked
setPhotoPanelDocked(docked: boolean): void                                           // also closes the dialog when becoming docked
openPhotoPanel(): void
closePhotoPanel(): void
setCanvasBridge(bridge: CanvasBridge | null): void                                   // stored with markRaw
pageFromClient(client: Point): Point | null                                          // null without canvas or when the point is not over the canvas element
endPendingEdits(): void                                                              // blurs a focused input/textarea (guarded for non-DOM tests), then stopCrop()

// src/stores/library.ts (useLibraryStore) - new, coordinates assets + document + editor-ui
export interface TrayPhoto { asset: Asset; thumbnailUrl: string; usage: number }
export interface ImportProgress { phase: "picking" | "reading"; done: number; total: number }
export interface ImportReport { cancelled: boolean; added: number; duplicates: number; failed: number; skipped: number; placedItemId: string | null }
photos: ComputedRef<TrayPhoto[]>                                                     // not dismissed, or used; import order
usage: ComputedRef<ReadonlyMap<string, number>>                                      // photo items per asset over all pages
progress: Ref<ImportProgress | null>
busy: ComputedRef<boolean>
importFrom(source: PhotoSource): Promise<ImportReport>                               // rethrows a picker failure other than a cancel
cancelImport(): void                                                                 // stops after the photo in progress; photos already added stay
place(assetId: string, at?: Point): string | null                                    // item id; null for an unknown asset; closes the dialog
placeAtClient(assetId: string, client: Point): string | null                         // null when not over the canvas; page point -> centre; work area -> default position
remove(assetId: string): boolean                                                     // false when used; else dismiss + purge()
restore(assetId: string): void                                                       // undo of a removal that was not purged
purge(): void                                                                        // assets.remove for every dismissed asset the document no longer references
reset(): void                                                                        // phase 5: new/open project

// src/services/photo-sources.ts
export interface PhotoCandidate { name: string; sourceId?: string; load(signal: AbortSignal): Promise<Blob> }
export interface PhotoSource { id: AssetSource; pick(): Promise<PhotoCandidate[] | null> }
export interface PhotoSourceEntry { source: PhotoSource; icon: string; labelKey: string; primary: boolean; devOnly?: boolean }
export const devicePhotoSource: PhotoSource; export const samplePhotoSource: PhotoSource; export const photoSources: PhotoSourceEntry[];

// src/services/device-photos.ts
export interface PickedDevicePhoto { name: string; mimeType: string; pixels?: number; load(): Promise<DevicePhoto> }
export function pickDevicePhotos(options: { multiple: boolean }): Promise<PickedDevicePhoto[] | null>
export function pickDevicePhoto(): Promise<DevicePhoto | null>                       // kept, wrapper

// src/components/editor/EditorCanvas.vue
defineExpose({ renderPage, clientToPage, containsClient })
function clientToPage(client: Point): Point | null   // page millimetres under a viewport (clientX/clientY) point; may lie outside the page; null before layout
function containsClient(client: Point): boolean      // the point is over the canvas element

// src/editor/canvas/viewport.ts, src/editor/geometry.ts
export function clientToStage(client: Point, stageOrigin: Point): Point
export function isOnPage(point: Point, page: Size): boolean

// src/editor/photo-drag.ts, src/composables/use-photo-drag.ts
export function shouldStartDrag(pointerType: string, dx: number, dy: number): boolean
export interface PhotoDragState { assetId: string; thumbnailUrl: string; x: number; y: number; overCanvas: boolean }
export const photoDrag: Readonly<ShallowRef<PhotoDragState | null>>                  // read by PhotoDragGhost
export function usePhotoDrag(options: { enabled: () => boolean; onDrop(assetId: string, client: Point): void }): { onPointerDown(event: PointerEvent, photo: TrayPhoto): void; consumeClick(): boolean }

## TESTS
image-renditions.test.ts: renditionSize keeps small images, caps the long side at 2048 for landscape, portrait and panorama, never returns a side below 1
image-renditions.test.ts: thumbnailSize gives a 320 px short side, caps the long side at 960, does not upscale
image-renditions.test.ts: scaleCrop is the identity for a same-size rendition, proportional otherwise, and uses separate x and y factors
assets.test.ts: add stores name, source, sourceId, pixel size and a thumbnail URL; closes the full bitmap exactly once
assets.test.ts: add rejects an undecodable blob or a failed thumbnail encode, stores nothing and leaks no object URL or bitmap
assets.test.ts: add with prime keeps a display bitmap without a second decode; with a given id uses that id
assets.test.ts: display decodes once, shares the pending promise, retries after a failure, rejects for an unknown asset, runs one decode at a time
assets.test.ts: trimDisplay never closes a kept bitmap, closes the others least recently used first beyond the spare budget, and a later display decodes again
assets.test.ts: remove closes the display bitmap and revokes the thumbnail URL; clear does it for all; assets keeps insertion order
document.test.ts: addPhoto without options is unchanged (cascade); with a centre puts the centre there, clamps it to the page, snaps the edges when snapToGrid is true; is one undo step and selects the item
document.test.ts: referencesAsset is true for a live item on any page, for an item that only exists in the past (after deletion) or in the future (after undoing its addition), false after loadProject, false for an unknown id and for an id that is only a prefix of another
editor-ui.test.ts: pageFromClient is null without a bridge and when the point is outside the canvas, and returns the bridge value otherwise
editor-ui.test.ts: open/close of the photo panel; becoming docked closes the dialog; endPendingEdits stops a crop
library.test.ts: usage counts items over all pages and follows delete, undo and redo; photos keeps import order
library.test.ts: place adds and selects a photo item, ends a crop in progress, closes the dialog, returns null for an unknown asset
library.test.ts: placeAtClient returns null and adds nothing outside the canvas, centres on a page point (with grid snap when the grid is on), uses the default position on the work area
library.test.ts: remove refuses a used photo; purges at once a photo that was never placed; hides but keeps a photo still referenced by the history; undo brings the item and the tile back; restore brings a tombstone back; purge after loadProject frees it
library.test.ts: importFrom with a cancelled pick reports cancelled and leaves no progress; a picker failure clears progress and rethrows
library.test.ts: importFrom of one photo primes and places it; of several places none and keeps their order; progress goes picking, reading 0/n to n/n, then null
library.test.ts: one failing candidate is counted and the others are kept; duplicates by sourceId and by name plus size are not added again; a single duplicate places the existing asset; a dismissed duplicate is restored
library.test.ts: the tray limit skips the surplus; cancelImport stops after the photo in progress; a second importFrom while busy returns at once
photo-sources.test.ts (device-photos mocked): multiple pick asks for limit 0, cancel gives null, load converts a non web-decodable type on Android and reads the others
photo-drag.test.ts: shouldStartDrag thresholds for mouse, pen and touch, and touch requires a mostly horizontal move
geometry.test.ts: isOnPage on corners, edges and outside; viewport.test.ts: clientToStage followed by stageToPage round-trips with pageToStage

## RISKS
i18n in production builds: these are the first messages with named tokens and plurals. quasar.config.ts keeps the plugin default runtimeOnly: true, and the plugin README says ts resources are pre-compiled when they are a simple `export default` object: en-US/index.ts is, fr/index.ts exports a typed constant. In dev everything works; a production build may show raw '{count}' in French. To check on the first build; fix is `export default { ... } satisfies typeof enUS` or runtimeOnly: false.
Display proxy (2048 px) regression risk in the validated phase-2 canvas: the Konva crop attribute must be scaled (scaleCrop) and CropOverlay must accept an ImageBitmap; covered by unit tests on scaleCrop and by the step-2 regression gate, but crop and resize must be re-tested by hand.
A closed ImageBitmap drawn by Konva throws inside the layer draw: the order 'drop from the images map, nextTick, then trimDisplay' and the width === 0 guard must both be in place.
renderPage now renders from display bitmaps: an export made from it would be at proxy resolution. Phase 6 must decode originals at the size each printed frame needs (scaleBitmap is the hook). To write in the phase 6 notes.
createImageBitmap is assumed to decode the full image transiently (about 48 MB for 12 MP, about 200 MB for 48-50 MP) before any resize: not verifiable from the sources here. On a low-memory device a very large photo may fail to import; it is then counted as 'could not be read'. The optional >20 MP native downsample removes this.
The system picker phase cannot show app progress: cloud photos are fetched inside the picker, and the plugin then reads bounds, name and size of every photo on the main thread before resolving (FilePicker.java:171-181, called from FilePickerPlugin.java:290-318). With many cloud-only photos on a slow network the app may freeze for a while or hit an ANR; only a device test tells. Fallback would be an own native pick method (phase 4).
The Android default multi-select maximum is MediaStore.getPickImagesMaxLimit() and cannot be lowered through the plugin; the app-side tray limit (100) is the only cap.
No persistence before phase 5: Android may kill the app while the system picker is in front on a low-memory phone, and the whole composition is lost. Phase 3 makes long sessions (many photos, several pages) more likely.
Blob storage of up to 100 originals (several hundred MB) relies on Chromium moving large blobs to disk; behaviour inside the WebView and the ARC container is unverified.
Touch drag relies on the browser not turning a gesture that started sideways into a scroll under touch-action: pan-y, and on pointercancel for vertical pans; if a WebView behaves differently the fallback is tap-only (set draggable false for coarse pointers), with no other code change.
Duplicate detection by name and byte size can, rarely, treat two different photos as one (the second is then not added).
Pinch zoom (other study) and the 2048 px proxy: a full-page photo looks soft beyond about 2x zoom on a phone; acceptable for placement, to keep in mind when the maximum zoom is chosen.
The drawer threshold (1024 px) and the toolbar 'Photos' button are shared with the layout and toolbar studies; the contract is editorUi.photoPanelDocked and editorUi.openPhotoPanel().