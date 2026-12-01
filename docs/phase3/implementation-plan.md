# Phase 3: merged implementation plan

Output of the design critique that merged the three studies in this folder. Reference for implementation; the product plan is ../PLAN.md.

## CONFLICTS RESOLVED
- PANEL STATE, two owners and two vocabularies (layout: panelOpen/photoDialogOpen/togglePanel/openPhotoDialog; photo: photoPanelDocked/photoPanelOpen/openPhotoPanel). DECISION: editor-ui store owns `photoPanelDocked`, `photoDialogOpen`, `setPhotoPanelDocked(docked)`, `openPhotoDialog()`, `closePhotoDialog()`. Single writer of the docked flag: src/pages/index.vue (`watchEffect(() => editorUi.setPhotoPanelDocked(layout.value.panelDocked))`); becoming docked closes the dialog. `panelOpen`/`togglePanel` are dropped.
- COLLAPSIBLE DRAWER (layout study: Photos button toggles the docked drawer) versus ALWAYS-ON DRAWER (photo study). DECISION: always shown when docked, Photos button rendered only when not docked. The plan says literally: bouton "Photos" (petit ecran seulement). Side benefit: no drawer toggle animation, so the per-frame Konva stage resize risk (QLayout.sass .q-body--layout-animate, 0.12 s padding transition) disappears, and the layout study's CSS override is not needed.
- DRAWER WIDTH 280 (layout) versus 320 (photo). DECISION: 280, one constant PHOTO_PANEL_WIDTH_PX in src/editor/layout.ts (3 tile columns either way with minmax(84px,1fr); 40 px more page on a 1024 px tablet).
- COMPONENT NAMES AND CONTRACT (layout: components/editor/PhotoPanel.vue, no props, emits `placed`, PhotoDialog closes on the event; photo: components/photos/PhotoPanel.vue with prop `draggable`, library.place() closes the dialog). DECISION: src/components/photos/PhotoPanel.vue with prop `draggable: boolean`, no emits; src/components/photos/PhotoDialog.vue; the dialog is closed by `library.place()` (store, unit-testable, also covers the single-photo import). PhotoDragGhost is mounted inside PhotoPanel (it teleports to body), not in index.vue, so index.vue has one owner.
- BREAKPOINTS expressed three ways ($q.screen.gt.sm, $q.screen.lt.sm / >= sm, and 600/760/1024). DECISION: only `editorLayout(width)` from src/editor/layout.ts (compactToolbar < 600, pageNavInHeader >= 760, panelDocked >= 1024) is used by the shell, toolbar, editor page, ZoomControl and panel. No component reads $q.screen.lt/gt directly any more.
- TOOLBAR WIDTH BUDGET versus side insets: the layout study's 760-1023 tier measures 737 px, i.e. 23 px of slack at 760, while nothing pads left/right insets today (Quasar maps top/bottom only, css/normalize.sass:21-26) and the design adds side padding for cutouts. DECISION: in the 760-1023 tier `deletePage` moves to the 'more' menu (the approved mockup has no delete-page button in the page group anyway): budget 695 px, 65 px slack. Contingency if a landscape phone still overflows on device: feed editorLayout with width minus the --safe-area-inset-left/right values that Capacitor injects on <html> (SystemBars.java:284-287).
- I18N TOKENS: the layout study forbids {tokens}; the photo and zoom studies use tokens and plurals and only list it as a risk. VERIFIED: the existing production bundle dist/spa/assets/i18n-*.js contains raw strings for both locales and imports vue-i18n.runtime; `include: [src/i18n]` is a directory, not a glob, so the unplugin precompiles nothing; the runtime build returns an uncompiled message as is (@intlify/core-base core-base.mjs:1727-1731). So '{count}' and 'a | b' would be shown raw, in dev as well as in production (the alias is applied unconditionally, unplugin index.mjs:250-257). DECISION: set `runtimeOnly: false` in quasar.config.ts (one line). The compiler is JIT/AST based: no `new Function` in vue-i18n.esm-bundler.js, core-base or message-compiler, so the CSP `script-src 'self'` holds. Tokens and plurals are then allowed. Rejected: fixing the include glob and rewriting fr/index.ts as a literal `export default {}` (bundle-utils scanAst only accepts an object literal as default export; fr exports a typed const; fragile for every future locale edit).
- I18N NAMESPACES differ (editor.photos.* versus photos.*; editor.dev.samplePhoto versus photos.sources.sample). DECISION: editor.toolbar.*, editor.pages.*, editor.zoom.*, editor.dev.prototype, and top-level photos.* for the panel. One engineer adds every key in WP1.
- EditorToolbar.vue is rewritten by the layout study, stripped by the photo study and edited by the zoom study (zoomToFit in addToPage). DECISION: one owner (WP4). The toolbar's `addToPage` first half becomes `editorUi.settleEdits()` in the store (merges layout's `settleEdits(stopCrop)` in focus.ts and photo's `endPendingEdits()`); src/editor/focus.ts keeps only `releasePointerFocus`. The zoom reset before a button/tap addition is an explicit `view.zoomToFit()` call in use-editor-actions.ts (add text) and in `library.place()` when no drop point is given; a drop at a point keeps the zoom.
- clientToPage: zoom study exposes `clientToPage(clientX, clientY): Point` with defineExpose; photo study registers `clientToPage(client: Point): Point | null` and `containsClient` in the editor-ui store. DECISION: the store bridge (`setCanvasBridge`), because the panel lives in the layout and the canvas in the routed page, so a template ref cannot reach it. One helper `clientToStage(client, stageOrigin)` in viewport.ts; the composable's `toStagePoint` uses it.
- editor-ui.ts would receive panel state, canvas bridge and all zoom state from three studies. DECISION: zoom state lives in a NEW store src/stores/view.ts (useViewStore) owned by the zoom packages; editor-ui.ts gets only panel state, bridge and settleEdits (WP1). One owner per store file.
- CANVAS RESIZE versus ZOOM ANCHOR (real bug in the combination). The layout study swaps the bottom slot on phones (page bar 50 px -> format bar about 92 px) at the instant a text is pressed, and the keyboard resizes the web view (verified: SystemBars.java:197-205 pads the decor view by the IME height unless adjustNothing, so the layout viewport shrinks). The zoom study anchors a zoomed view on the page point at the canvas CENTRE: any height change then shifts the content by half of it under the finger. Konva fixes the drag offset at press (Node._createDragElement), so the pressed text would jump on the first move, and the second tap of a double-tap would land 21 px off. DECISION: `PageZoom = { scale, origin }` where origin is the page point (mm) at the TOP-LEFT of the canvas. Changes at the right/bottom edge (bottom slot, keyboard, window resize) never move the content; clamping is still done at resolve time and the store is not rewritten on resize, so layouts round-trip. Buttons and keys zoom about the canvas centre computed at call time. The layout study's contract 'keep the page point at the canvas centre' is replaced by 'keep the top-left page point'. At fit nothing changes (pageAlign top on compact).
- BOTTOM OF THE PHONE SCREEN: page bar, docked format bar, ZoomControl and keyboard compete. DECISION: one bottom slot in (index).vue: on compact, TextFormatBar docked when a text is selected, otherwise PageNavigator spread (replace, never stack); 600-759 always PageNavigator; none from 760. ZoomControl floats inside .editor-page__work (so above the slot), bottom-right; on compact it renders nothing at fit and a single fit button when zoomed. The floating format bar on the bottom edge gets a max-width reduced by the control's width. Under the keyboard the slot's safe-area padding collapses by itself (SystemBars.getBottomInset returns max(0, nav - ime)).
- DRAG SLOP: the zoom study sets per-node `dragDistance` from `any-pointer: coarse` (8 px even for a mouse on a touch Chromebook) and adds a prop to CropOverlay.vue, which the assets study also edits. DECISION: no per-node attribute; the capture-phase press listener of use-view-gestures sets the global `Konva.dragDistance` by event family (touchstart -> 8, mousedown -> 3). Node.getDragDistance falls back to Konva.dragDistance (konva/lib/Node.js:1944-1954). CropOverlay.vue is then changed by the assets package only (image prop type). The tray drag thresholds (6 px mouse/pen, 12 px touch and mostly horizontal) are separate and keyed on PointerEvent.pointerType.
- TRAY DRAG versus CANVAS GESTURES: no contradiction after checking Konva 10.11. The tile captures the pointer, touch events keep the tile as target, and Konva tracks click state per pointer (Stage.js _pointerup: `listenClick = state?.clickStartShape !== undefined`), so a release over the canvas without a press there fires no click/tap and cannot deselect the photo just dropped. QDrawer with behavior='desktop' gets no TouchPan handler (QDrawer.js:361-368). Same fact corrects the zoom study: lifting the BLOCKED second finger of a pinch cannot fire a tap; `tapSuppressed` is needed for the first finger only. DECISION: mouse/pen drag in scope; finger drag behind one constant TRAY_TOUCH_DRAG (true), switched off if the device session is not clean; tap is the reference everywhere.
- MAX ZOOM (16 px/mm) versus the 2048 px display bitmap of the assets study: at 16 px/mm a page-wide photo is drawn at up to 3360 CSS px from a 2048 px source. DECISION: MAX_SCALE_PX_PER_MM = 8 (about 5x fit on a phone, 3.5x on the Chromebook; a 5 mm grid step is 40 px). One constant, to tune on the device.
- DEV-ONLY ENTRIES gated two ways (import.meta.env.DEV versus import.meta.env.QUASAR_DEBUG). VERIFIED: QUASAR_DEBUG is defined as dev || --debug (@quasar/app-vite/lib/quasar-config-file.js:917 and :1575). DECISION: one `DEV_TOOLS` constant in src/config/dev-tools.ts = import.meta.env.QUASAR_DEBUG (typed in env.d.ts, whose ImportMetaEnv is empty today). Sample photo = a source in PhotoSources; prototype link = bottom of PhotoSources. The toolbar has no dev special case. The prototype page moves to src/pages/prototype.vue with its own q-layout (otherwise it would inherit the drawer and toolbar).
- ANDROID BACK: photo study relies on back closing the dialog; layout study shows that a docked drawer always holds a non-dismissable entry (QDrawer.js:146-152, condition false) so back exits on phones and does nothing on tablets/Chromebook. VERIFIED in quasar/src/plugins/private.history/History.js and .quasar/prod-capacitor-android/app.js:17 (@capacitor/app imported before app.use(Quasar)). DECISION: `framework.config.capacitor.backButtonExit: false` until autosave exists (owner question 5). Dialog still closes on back; the 'more' QMenu is not registered and stays open on back (accepted).
- render-page.ts is touched by zoom (renderRegion + clearing a gesture cache) while the assets study warns that renderPage now draws display bitmaps. DECISION: keep the pure `renderRegion` half-pixel guard (zoom makes viewport.scale arbitrary, and renderPage is a validated phase 2 function); drop the gesture-cache code (contingency not built); record in PLAN.md that phase 6 must decode originals at print size (scaleBitmap is the hook) instead of exporting from renderPage as is.
- document.ts, constants and both i18n files are edited by all three studies. DECISION: every addition to them is made once, in WP1, by one engineer; after WP1 no package edits them (except the final key cleanup in WP7).
- EditorCanvas.vue is edited by all three studies (keys and KEY_OWNERS; ImageBitmap map, crop scaling, bridge; viewport, gestures, cancel, reveal). DECISION: one canvas owner, two sequential packages (WP2 images + bridge, then WP6 zoom wiring + all key changes). To keep the diffs small, the image map moves to a new composable use-canvas-images.ts and the gestures to use-view-gestures.ts.

## GAPS
- Phase 2 touch checklist was never run (PLAN.md lines 156-161: nothing tested with a finger). Pinch, pan, the 300 ms takeover and the bottom slot all build on finger drag, handles, double-tap and keyboard behaviour that are unverified. Add a no-code device gate (WP0) on the current APK before the gesture wiring starts.
- The plan's left panel lists Google sign-in, 'Choisir dans Google Photos' as the main action and 'Depuis cet appareil' as a secondary link. Phase 3 ships the device source alone, as the primary button, with a reserved region (.photo-sources__extra) and the `photoSources` registry for phase 4. This is a deviation to record in PLAN.md; which source is primary stays open until the Chromebook picker test.
- 'Trois gabarits verifies': no study says on which tablet. The owner's known devices are a Pixel 10 and a Chromebook (owner question 6).
- The Chromebook test of the system photo picker (phase 1, still pending) now also has to cover multi-select; it is in WP0 because it decides whether the phase 3 panel is the final main path.
- Page navigation is listed under phase 5 in the plan and 'delete page' is in neither the plan nor the mockup; the layout study wires both. Kept (store and tests already exist), but it needs the owner's explicit yes (question 3).
- Finger drag from the tray is promised by the plan ('glisser ou toucher'); phase 3 guarantees tap everywhere and drag with mouse/pen, finger drag only if clean on the devices. To record as a possible deviation.
- Tray removal is not in the plan. Decision taken here: only photos not used on any page can be removed (usage badge instead of the cross otherwise); removed photos that the undo history still references are hidden and freed lazily (`documentStore.referencesAsset`). No cascade removal, no undo toast.
- Unverified claim, photo study: reading and HEIC conversion are deferred to a serial `load()` after the picker returns, while the current code comment says 'read the content right away; access to the URI is temporary'. Picker grants normally last for the app session, but nothing here proves it for 20+ cloud photos read minutes later. Device check; fallback: fetch all blobs (no decode) in sequence right after the pick, then decode/thumbnail serially.
- Unverified claim, photo study: the plugin reads resolution, duration, name and size of every picked file on the main thread before resolving (FilePickerPlugin.java:290-318, confirmed) - possible long freeze or ANR with many cloud photos. Only a device test tells.
- Unverified claim, layout study: a tooltip on a disabled q-btn (the four file buttons) may never show. The aria-label is still there; browser check.
- Verified for the zoom study: Konva's content listeners are plain bubble listeners on .konvajs-content (Stage.js:388-397), DD and Transformer touchmove listeners are bubble listeners on window (DragAndDrop.js:36-37, Transformer.js:800-801), so a capture listener on .editor-canvas that stops propagation starves them; touchend/touchcancel are capture listeners on window and cannot be blocked, as designed. Transformer ends only for its own pointer (Transformer.js:1045-1052). stopDrag on a 'ready' element still fires dragend (Node.js:2328-2336, DragAndDrop.js:165-176).
- Limit of the 0-undo-step cancel: vue-konva in its default mode only re-applies props that differ from the previous props (vue-konva-core.js applyNodeProps), not from the node. The revert after discardTransient works because every drag/transform step writes the document; a node moved by Konva without a document write would stay displaced. To check explicitly for a drag held against the page edge or the grid, and for a crop window drag.
- Keyboard behaviour was 'not known' in the zoom study: it is readable in SystemBars.java:197-205 (the web view shrinks by the IME height). The reveal-on-container-resize hook is therefore the right one; still a device check.
- The toolbar width tiers come from arithmetic (42 px buttons, 9 px separators), not from rendered pixels; planWidth guards the sums only. Browser check at 320, 600, 760 and 1024 px.
- Landscape phones narrower than 760 px get the bottom page bar on a screen about 360 px high; with the keyboard open almost no page is visible in landscape in any tier. Accepted for phase 3.
- No component test is possible (vitest runs in node on src/**/*.test.ts); all UI verification rests on the browser and device checklists. Logic must stay in pure modules and stores.
- Memory: originals of up to 100 photos stay in memory as Blobs; a photo used and then deleted is kept while the undo history (100 steps) references it. The tray limit is the only cap until the phase 4 size cap.
- Nothing is persisted before phase 5 while phase 3 makes long sessions likely (many photos, several pages): Android can kill the app while the system picker is in front. Mention in the owner hand-over.
- Quasar's own strings (language pack) stay English until phase 7; the dialog close button and tooltips use app keys, so nothing visible depends on it in phase 3.
- PLAN.md must be updated at the end of phase 3: state, the deviations above, the note for phase 6 about export resolution, and that pinch zoom is done.

## CUT/DEFERRED
- CUT: collapsible docked drawer (panelOpen, togglePanel, aria-pressed/aria-controls on the Photos button) - contradicts the plan and adds the stage-resize animation risk.
- CUT: HIDDEN_ACTIONS constant (no user of it); if the owner answers 'hide' to question 1, UNAVAILABLE_ACTIONS simply filters the plan.
- DEFERRED to phase 7: tooltip shortcut suffixes (Ctrl+Z, Del/Suppr) and the key editor.shortcuts.delete.
- DEFERRED to phase 4: reducing photos above 20 MP at import through ImageConvert (the size cap is planned there for both sources). Contingency only, if importing a 48-50 MP photo fails on the Pixel in WP7. `PickedDevicePhoto.pixels` goes with it.
- DEFERRED to phase 4: Asset.sourceId and duplicate detection by source id, AbortSignal in PhotoCandidate.load, cancelImport and the 'Stop' button (useful for downloads, not for local reads of about 0.1-0.3 s per photo).
- DEFERRED to phase 5: assets.add({ id }), assets.clear(), library.reset(), the save-set rule.
- CUT: 'Photo removed - Undo' toast and library.restore(); removal only concerns photos that are on no page, re-importing is one tap.
- CUT: cascade removal of a used photo from every page.
- KEPT but minimal: duplicate detection by source + name + byte size (a single re-picked photo is placed from the existing asset, as phase 2 behaved).
- NOT BUILT, contingencies only after measuring on the Pixel: stage.listening(false) during pan/pinch, gesture-time bitmap cache of the content group, Konva.pixelRatio cap, onGestureStart/onGestureEnd hooks.
- CUT from zoom: per-node dragDistance and the CropOverlay prop, middle-button and Space+drag pan, inertia, rubber band, edge auto-pan while dragging an item, caret following while typing.
- DEFERRED: safe-area-aware width measuring for the layout tiers (contingency, see conflicts); bottom-sheet 'more' menu on phones; q-footer.
- DEFERRED as planned: behaviour of open/save (5), export PDF/print (6), Ctrl+S/Ctrl+P, Google Photos source and sign-in (4). Phase 3 imports nothing from google-auth, photos-picker or picker-flow.
- PULLED IN from phase 5, on purpose and small: working page navigation (previous, next, add, delete, PageUp/PageDown), because the approved toolbar contains it and the store with its tests exists. Subject to owner question 3.
- PULLED IN from phase 4, unavoidable: multi-select device import into the tray ('meme bac'); the tray is the phase 3 panel and the device source is the only one that needs no sign-in.
- PULLED IN, not in the plan's phase 3 text but required by it: thumbnail and 2048 px display-bitmap pipeline with deterministic release. Tray thumbnails cannot use 12 MP originals, and a 3x3 page of full-size decodes (9 x 48 MB) plus pinch zoom does not fit a phone. It changes the validated phase 2 canvas, hence its own package (WP2) with a regression gate before anything else lands on EditorCanvas.vue.
- PULLED IN from phase 5, trivial: Asset.name and Asset.source (needed now for duplicate detection and aria-labels).
- KEPT although outside the mockup: ZoomControl (question 4), text-edit reveal when the keyboard opens in a zoomed view, renderRegion guard.

## WORK PACKAGES

### WP0 - Device gate (no code) (depends: Nothing. Runs in parallel with WP1; its results must be known before WP6 starts.)
FILES: /Users/ced/Documents/GitHub/a4photos/docs/PLAN.md (results noted under phase 2 and phase 1)
WHAT: On the Pixel 10 with the current debug APK: run the phase 2 touch checklist that was never done (select, drag, resize and rotate handles, double-tap to crop and to edit a text, small photos, typing with the keyboard open, system bars). On the Chromebook: install the same APK and test the system photo picker (cloud photos visible without sign-in, multi-select available, file type and resolution received). Note, for the keyboard, whether the canvas shrinks (expected from SystemBars.java) or is only covered.
ACCEPT:
  - Each line of PLAN.md 'Reste a verifier sur un appareil tactile' is marked OK or has a defect description
  - Chromebook picker result recorded: cloud photos yes/no, multi-select yes/no, resolution, HEIC handling
  - Any touch defect that affects item drag or handles is fixed or scheduled before WP6

### WP1 - Foundation: config, contracts, document and editor-ui stores, i18n, constants (depends: Nothing. Sequential: must be merged before WP2, WP3, WP4 and WP5 start. One engineer.)
FILES: quasar.config.ts, env.d.ts, src/config/dev-tools.ts (new), src/i18n/en-US/index.ts, src/i18n/fr/index.ts, src/editor/types.ts, src/editor/constants.ts, src/editor/canvas/constants.ts, src/editor/layout.ts (new) + layout.test.ts (new), src/editor/focus.ts (new: releasePointerFocus), src/editor/geometry.ts + geometry.test.ts (isOnPage), src/editor/canvas/viewport.ts (types PageZoom, ZoomLimits, ViewFrame and clientToStage only), src/stores/document.ts + document.test.ts, src/stores/editor-ui.ts + editor-ui.test.ts, src/stores/view.ts (new, skeleton: pageZoom = null, zoomToFit), src/services/sample-photo.ts (new: createSamplePhoto moved out of EditorToolbar.vue, which imports it meanwhile), src/components/photos/PhotoPanel.vue (new, stub), src/components/editor/ZoomControl.vue (new, stub rendering nothing), src/pages/prototype.vue (own q-layout, back button to /), src/router/typed-router.d.ts (regenerated)
WHAT: quasar.config.ts: vue-i18n plugin option `runtimeOnly: false`; `framework.config.capacitor = { backButtonExit: false }` (if question 5 is accepted). All i18n keys of the phase (list in the unified API). Asset gains name and source. All constants. editorLayout and its thresholds. Document store: pageCount, addPage(orientation, index), addPhoto options, referencesAsset, discardTransient. Editor-ui store: photo panel state, canvas bridge, settleEdits. Stubs so that the parallel packages never create the same file. Prototype page moved out of the editor shell. Nothing visible changes in the editor.
ACCEPT:
  - yarn lint:check, yarn typecheck and yarn test pass; the 295 existing tests are untouched and green
  - The editor looks and behaves exactly as before in the browser (add photo, add text, crop, undo)
  - Production build (quasar build), French locale: a message with a token and a plural (editor.pages.status, photos.import.added) renders with its values, and the console shows no CSP violation
  - /prototype opens with its own header and comes back to the editor; it no longer shows the editor toolbar
  - document.test.ts covers the five additions; editor-ui.test.ts covers panel state, bridge and settleEdits

### WP2 - Assets: thumbnails, display bitmaps, canvas image map, canvas bridge (depends: WP1. Parallel with WP3, WP4 and WP5. Must be merged before WP6 (same file EditorCanvas.vue, same canvas owner).)
FILES: src/editor/image-renditions.ts (new) + image-renditions.test.ts (new), src/stores/assets.ts + assets.test.ts, src/components/editor/canvas/use-canvas-images.ts (new), src/components/editor/EditorCanvas.vue (image section, photoConfig, renderPage, bridge registration only), src/components/editor/canvas/CropOverlay.vue (image prop type CanvasImageSource | undefined)
WHAT: One full decode per import, one photo at a time: exact size, JPEG thumbnail (short side 320, long side <= 960, white under transparency), optional primed display bitmap, then full.close(). assets.display(id) gives an ImageBitmap with long side <= 2048, decoded lazily through a serial queue, pending promise shared, failures not cached. use-canvas-images keeps the map of bitmaps for the page shown, drops the others and, after nextTick, calls assets.trimDisplay(needed) (closes bitmaps beyond the 64 MB spare, least recently used first). photoConfig scales the crop with scaleCrop(item.crop, asset, bitmap) and treats a bitmap of width 0 as missing. EditorCanvas registers the canvas bridge on mount (clientToPage through clientToStage + stageToPage with the current viewport, containsClient from the container rectangle) and clears it on unmount. assets.url() and assets.image() are removed (EditorCanvas.vue:287 is the only caller).
ACCEPT:
  - Regression gate with the existing toolbar button, mouse, desktop and phone width: add, move, resize, rotate, crop (enter, drag window and handles, confirm, cancel), undo/redo give the same result as before; a cropped photo shows the same region before and after this package
  - A 4032 x 3024 photo is drawn from a 2048 x 1536 bitmap (check in DevTools memory or by logging), and its item crop in the document is still in source pixels
  - Delete a photo and undo: the photo is back at once; switch pages (through the store in the console) and return: bitmaps of the other page were closed and are decoded again without an exception in the Konva draw
  - assets.test.ts: every case of the unified list passes with fake createImageBitmap/canvas
  - renderPage still resolves and throws when a photo cannot be decoded

### WP3 - View maths, touch reducer, view store, gesture composable, ZoomControl (no canvas wiring) (depends: WP1. Parallel with WP2, WP4 and WP5.)
FILES: src/editor/canvas/viewport.ts + viewport.test.ts, src/editor/canvas/view-gesture.ts (new) + view-gesture.test.ts (new), src/editor/canvas/render-page.ts + render-page.test.ts (new, renderRegion), src/stores/view.ts + view.test.ts (new), src/components/editor/canvas/use-view-gestures.ts (new), src/components/editor/ZoomControl.vue
WHAT: Pure functions: zoomLimits, clampScale, isFitScale, clampViewport, zoomAt, panBy, pinchViewport, viewportToZoom, resolveViewport (origin-anchored), revealRect, wheelZoomFactor, wheelPanDelta, renderRegion. Pure touch reducer (idle, press, item, pan, pinch, spent) with the 300 ms takeover rule. View store: pageZoom, frame published by the canvas, limits, percent, zoomBy about the canvas centre, zoomToFit, reset to fit on page change and orientation change. Composable: capture-phase touchstart/move/end/cancel and wheel listeners on the container, bubble mousedown for mouse pan, sets Konva.dragDistance per event family on press, tapSuppressed, recentlyEnded, toggleZoomAt. ZoomControl reads the view store and editorLayout: group (-, percent = fit button, +) from 600 px, single fit button when zoomed below 600 px.
ACCEPT:
  - viewport.test.ts, view-gesture.test.ts, view.test.ts and render-page.test.ts pass (unified list)
  - resolveViewport(null, frame) is exactly fitViewport for centre and top alignment, so wiring it later changes nothing at fit
  - Shrinking then restoring the container height in a test gives back the identical viewport, and the page point at the canvas top-left is unchanged while no bound is hit
  - The composable compiles against the ViewGestureHost interface without importing EditorCanvas

### WP4 - Shell, toolbar, page navigation, editor page (depends: WP1. Parallel with WP2, WP3 and WP5. Merged after WP5 (it removes the old 'Add photo' button, so the panel must exist).)
FILES: src/editor/toolbar.ts (new) + toolbar.test.ts (new), src/composables/use-editor-layout.ts (new), src/composables/use-editor-actions.ts (new), src/components/editor/EditorToolbar.vue, src/components/editor/PageNavigator.vue (new), src/components/photos/PhotoDialog.vue (new), src/pages/index.vue, src/pages/index/(index).vue, src/css/app.scss
WHAT: index.vue: view 'hHh LpR fFf', class editor-layout, `<q-drawer v-if=docked side=left behavior=desktop :model-value=true :width=280 bordered>` with `<PhotoPanel draggable data-editor-keys=own>`, `<PhotoDialog v-else>`, the watchEffect that mirrors panelDocked into the store. PhotoDialog: maximized q-dialog bound to editorUi.photoDialogOpen, no-refocus, slide transitions, toolbar with title and close cross, `<PhotoPanel :draggable=false>`; never persistent/seamless; white backdrop rule in app.scss. EditorToolbar on toolbarPlan(layout): groups photos | open save exportPdf print | undo redo | addText bringToFront rotate crop delete | grid orientation | space | page group; Photos button only when not docked, with :loading from library.busy; 'more' q-menu with role=menu and menuitem roles; file actions disabled through UNAVAILABLE_ACTIONS. use-editor-actions: the action registry; add text and every page action call editorUi.settleEdits() first; add text also calls view.zoomToFit(). PageNavigator (prop spread): delete, previous, 'n / total', next, add; aria-live label. (index).vue: .editor-page__work wrapper holding canvas, floating format bar and ZoomControl; bottom slot rule; bottom safe-area padding; side insets through --editor-safe-left/right.
ACCEPT:
  - toolbar.test.ts passes, including the width budget at 320, 600, 760 and 1024
  - Browser at 375, 768, 1024 and 1366 px: the bar, the 'more' menu and the page group match the four tiers; nothing overflows or wraps; resizing live across 600, 760 and 1024 switches without reload and keeps the selection
  - Photos button absent when the drawer is docked; below 1024 it opens the full-screen dialog; cross and Escape close it; widening past 1024 with the dialog open closes it and it does not reappear when narrowing again
  - Add page inserts after the current page with its orientation, previous/next/delete work, each is one undo step, a crop in progress is applied as its own step before the page changes
  - Phone width: selecting a text replaces the page bar with the format bar and the page does not move; deselecting brings the page bar back
  - Enter after clicking a toolbar or page button with the mouse confirms a crop instead of pressing the button again

### WP5 - Photo sources, library store, panel, tray, drag (depends: WP1. Parallel with WP2, WP3 and WP4 for services, store and tests (assets store faked). Final panel needs WP2 merged (thumbnailUrl, prime). Merged before WP4.)
FILES: src/services/device-photos.ts, src/services/photo-sources.ts (new) + photo-sources.test.ts (new), src/stores/library.ts (new) + library.test.ts (new), src/editor/photo-drag.ts (new) + photo-drag.test.ts (new), src/composables/use-photo-drag.ts (new), src/components/photos/PhotoPanel.vue, src/components/photos/PhotoSources.vue (new), src/components/photos/PhotoTray.vue (new), src/components/photos/PhotoTile.vue (new), src/components/photos/PhotoDragGhost.vue (new)
WHAT: pickDevicePhotos({ multiple }) with lazy load() (FilePicker.pickImages limit 0 or 1 on native, pickFiles on web); pickDevicePhoto kept as wrapper for /prototype. photoSources registry: device (primary), sample (DEV_TOOLS only), reserved region for phase 4. Library store: importFrom (serial, progress, tray limit 100, duplicates by source + name + size, one photo placed at once and several only added), place, placeAtClient, usage over all pages, remove with tombstones and purge. Panel: PhotoSources on top (buttons, progress bar, one notify per import, prototype link when DEV_TOOLS), PhotoTray below (hint, empty state, CSS grid), PhotoTile (button with lazy img, usage badge or remove cross). Pointer-event drag with ghost, active when `draggable`; touch branch behind TRAY_TOUCH_DRAG; click after a drag swallowed; Escape cancels. Root click releases pointer focus.
ACCEPT:
  - library.test.ts, photo-sources.test.ts and photo-drag.test.ts pass (unified list)
  - Browser, dialog mode (375 px): 'Add photos' with one file places it and closes the dialog; with five files the progress bar runs, five tiles appear in order, the dialog stays open, a tap places one and closes
  - Browser, docked (1366 px): click on a tile places and selects the photo; mouse drag shows the ghost, a drop on the page centres the photo at the pointer (snapped when the grid is on), a drop on the grey area uses the default position, a drop outside the canvas adds nothing; the click after a drag does not place a second photo
  - A used photo shows its count and no cross; an unused one can be removed; deleting the item and undoing keeps tile and page consistent; no item ever points at a missing asset
  - Tab reaches the tiles, Enter places; Delete with the focus in the docked panel does not delete the selected page item
  - No import from google-auth, photos-picker or picker-flow anywhere in these files

### WP6 - Canvas wiring of zoom, pan and keys (depends: WP2 and WP3 merged, WP0 results known. Sequential after WP2 (same file, same owner). Can run while WP4/WP5 finish.)
FILES: src/components/editor/EditorCanvas.vue
WHAT: frame computed (container, page, FIT_PADDING_PX, pageAlign, MAX_SCALE_PX_PER_MM); viewport = resolveViewport(view.pageZoom, frame); frame published to the view store with a sync watcher. useViewGestures host: isGrabbed = Konva.isDragReady() || transformer.isTransforming(), onPress snapshot { selectedId, cropDraft }, cancelItemGesture (cancelling flag, stopTransform, stopDrag on draggable nodes, doc.discardTransient(), restore crop draft and selection). onTransformEnd and onDragEnd return early while cancelling. onClick returns when tapSuppressed; onDoubleClick also when recentlyEnded, plus the empty-area dbltap branch (touch only, not in crop mode) calling toggleZoomAt. keyCommand: Ctrl/Cmd + = / + / - / 0 before the crop branch; PageUp/PageDown (settleEdits, goToPage) before the selected-item branch, not during crop, text edit or a transform. KEY_OWNERS gains [data-editor-keys="own"]. Reveal watch on [editingItem, stageSize] with revealRect. CSS overflow: clip and overscroll-behavior: none. Bridge and renderPage read the new viewport. Remove the comment 'It always fits the page today'.
ACCEPT:
  - At fit, before any gesture, the page is pixel-identical to WP2's result at 375, 768 and 1366 px
  - Mouse: Ctrl+wheel zooms at the pointer, wheel pans only when zoomed, left-drag on the empty area pans and does not deselect, a plain click still deselects, Ctrl +/-/0 work, handles keep their screen size at maximum zoom, crop and text edit work zoomed
  - Chrome device emulation (touch): two fingers zoom anchored between them; two fingers landing on a photo leave the photo, the selection and canUndo unchanged; a second finger after 300 ms of dragging is ignored and the drag ends as one undo step
  - A drag held against the page edge or the grid and then cancelled by a second finger leaves the node exactly on its document position (vue-konva prop-diff limit)
  - Phone width, zoomed: tapping a text swaps the bottom bar without moving the page content; a drag started on that text does not jump
  - renderPage output is the same canvas at fit and zoomed on a corner
  - PageUp/PageDown change page; a drop from the tray lands under the pointer while zoomed

### WP7 - Integration, builds, three form factors, plan update (depends: All previous packages. Sequential, last.)
FILES: src/i18n/fr/index.ts (remove editor.toolbar.addPhoto, editor.toolbar.samplePhoto, editor.toolbar.prototype), src/editor/canvas/constants.ts (tuning after the device sessions: PINCH_TAKEOVER_MS, DRAG_DISTANCE_PX, MAX_SCALE_PX_PER_MM, TRAY_TOUCH_DRAG), /Users/ced/Documents/GitHub/a4photos/docs/PLAN.md
WHAT: Remove dead keys and code. Run lint, typecheck, tests, web build and debug APK build. Run the browser checklist at 375 x 812, 768 x 1024, 1024 x 768 and 1366 x 768, then the Pixel, tablet and Chromebook sessions. Measure pinch/pan with six 12 MP photos and decide on the performance contingencies. Decide TRAY_TOUCH_DRAG. Update PLAN.md: phase 3 state, deviations (device source as primary, finger drag, page navigation and delete page pulled in, tray removal rule, zoom control), note for phase 6 (export must decode originals), note for phase 5 (back button, autosave).
ACCEPT:
  - yarn lint:check, yarn typecheck, yarn test, quasar build and the debug APK build all pass
  - Every browser check and device check of the unified lists is marked OK or has a filed defect
  - Production APK in French shows correct plural and interpolated messages
  - PLAN.md phase 3 section written and dated

## UNIFIED API
All paths are under /Users/ced/Documents/GitHub/a4photos/front.

// ---- quasar.config.ts ----
// vitePlugins["@intlify/unplugin-vue-i18n/vite"]: runtimeOnly: false
// framework.config: { capacitor: { backButtonExit: false } }   (question 5)

// ---- src/config/dev-tools.ts ----
export const DEV_TOOLS: boolean = import.meta.env.QUASAR_DEBUG;   // quasar dev and quasar build --debug; add `readonly QUASAR_DEBUG: boolean` to ImportMetaEnv in env.d.ts

// ---- src/editor/types.ts ----
export type AssetSource = "device" | "google" | "sample";
export interface Asset { id: string; blob: Blob; width: number; height: number; name: string; source: AssetSource }

// ---- src/editor/constants.ts ----
THUMBNAIL_SHORT_SIDE_PX = 320; THUMBNAIL_MAX_LONG_SIDE_PX = 960; THUMBNAIL_JPEG_QUALITY = 0.8;
DISPLAY_MAX_LONG_SIDE_PX = 2048; DISPLAY_SPARE_BYTES = 64 * 2 ** 20; MAX_TRAY_PHOTOS = 100;
PHOTO_DRAG_THRESHOLD_PX = { mouse: 6, touch: 12 }; TRAY_TOUCH_DRAG = true;
// ---- src/editor/canvas/constants.ts ----
MAX_SCALE_PX_PER_MM = 8; ZOOM_STEP = 1.5; DOUBLE_TAP_ZOOM = 2; PINCH_TAKEOVER_MS = 300;
DRAG_DISTANCE_PX = { mouse: 3, touch: 8 }; REVEAL_MARGIN_PX = 24;
WHEEL_ZOOM_RATE = 0.01; WHEEL_MAX_STEP_PX = 30; WHEEL_LINE_PX = 16;

// ---- src/editor/layout.ts (pure) ----
export const COMPACT_TOOLBAR_BELOW_PX = 600, PAGE_NAV_IN_HEADER_MIN_PX = 760, PANEL_DOCK_MIN_PX = 1024, PHOTO_PANEL_WIDTH_PX = 280;
export interface EditorLayout { panelDocked: boolean; pageNavInHeader: boolean; compactToolbar: boolean }
export function editorLayout(width: number): EditorLayout;
// src/composables/use-editor-layout.ts
export function useEditorLayout(): ComputedRef<EditorLayout>;   // editorLayout($q.screen.width)

// ---- src/editor/toolbar.ts (pure) ----
export type ToolbarActionKey = "photos" | "open" | "save" | "exportPdf" | "print" | "undo" | "redo" | "addText" | "bringToFront" | "rotate" | "crop" | "delete" | "grid" | "orientation" | "deletePage" | "previousPage" | "nextPage" | "addPage";
export const TOOLBAR_GROUPS: readonly (readonly ToolbarActionKey[])[];   // photos | file | history | item | page settings
export const COMPACT_BAR_ACTIONS: ReadonlySet<ToolbarActionKey>;         // photos, undo, redo, addText, delete
export const UNAVAILABLE_ACTIONS: ReadonlySet<ToolbarActionKey>;         // open, save, exportPdf, print
export interface ToolbarPlan { bar: ToolbarActionKey[][]; menu: ToolbarActionKey[][]; pageNav: ToolbarActionKey[]; pageNavPlace: "header" | "bottom" }
export function toolbarPlan(layout: EditorLayout): ToolbarPlan;
//  >= 1024: bar = file | history | item | settings (no photos), menu empty, pageNav = deletePage previousPage nextPage addPage in the header
//  760-1023: bar = photos | history | item | settings, menu = file, deletePage; pageNav = previousPage nextPage addPage in the header
//  600-759: bar as above, menu = file; pageNav = all four at the bottom
//  < 600: bar = photos | undo redo | addText delete, menu = bringToFront rotate crop | grid orientation | file; pageNav = all four at the bottom
export function planWidth(plan: ToolbarPlan): number;   // 42 per button, 9 per separator, 24 padding, 56 page label, 42 for 'more' when the menu is not empty
export interface ActionState { disable: boolean; pressed: boolean | null }
export function actionState(key: ToolbarActionKey, context: { selected: Item | null; cropItemId: string | null; gridEnabled: boolean; canUndo: boolean; canRedo: boolean; pageIndex: number; pageCount: number }): ActionState;
// src/composables/use-editor-actions.ts
export interface ToolbarAction { key: ToolbarActionKey; icon: string; label: string; disable: boolean; busy: boolean; pressed: boolean | null; run: () => void }
export function useEditorActions(): ComputedRef<Record<ToolbarActionKey, ToolbarAction>>;

// ---- src/editor/focus.ts ----
export function releasePointerFocus(event: MouseEvent): void;

// ---- src/editor/geometry.ts ----
export function isOnPage(point: Point, page: Size): boolean;

// ---- src/editor/canvas/viewport.ts (pure; fitViewport, pageToStage, stageToPage unchanged) ----
export interface PageZoom { scale: number; origin: Point }      // px per mm; page point (mm) shown at the TOP-LEFT of the canvas
export interface ZoomLimits { min: number; max: number }        // min = fit scale
export interface ViewFrame { container: Size; page: Size; padding: number; align: PageAlign; maxScale: number }
export const FIT_TOLERANCE = 1e-3;
export function clientToStage(client: Point, stageOrigin: Point): Point;
export function zoomLimits(frame: ViewFrame): ZoomLimits;
export function clampScale(scale: number, limits: ZoomLimits): number;
export function isFitScale(scale: number, limits: ZoomLimits): boolean;
export function clampViewport(viewport: Viewport, frame: ViewFrame): Viewport;   // per axis: page fits -> pinned as fit does (centre, or padding for align top on y); else offset in [container - padding - extent, padding]
export function zoomAt(viewport: Viewport, anchor: Point, scale: number): Viewport;
export function panBy(viewport: Viewport, delta: Point): Viewport;
export function pinchViewport(origin: Viewport, startA: Point, startB: Point, a: Point, b: Point, limits: ZoomLimits): Viewport;
export function viewportToZoom(viewport: Viewport): PageZoom;                    // origin = stageToPage({ x: 0, y: 0 }, viewport)
export function resolveViewport(zoom: PageZoom | null, frame: ViewFrame): Viewport; // null or fit scale -> fitViewport; else clampViewport({ scale, x: -origin.x * scale, y: -origin.y * scale })
export function revealRect(viewport: Viewport, rect: Rect, container: Size, margin: number): Viewport;
export function wheelZoomFactor(deltaY: number, deltaMode: number): number;
export function wheelPanDelta(wheel: { deltaX: number; deltaY: number; deltaMode: number; shiftKey: boolean }, container: Size): Point;
// src/editor/canvas/render-page.ts
export function renderRegion(page: Size, viewport: Viewport, pixelRatio: number): { x: number; y: number; width: number; height: number; pixelRatio: number; outputWidth: number; outputHeight: number };
// src/editor/canvas/view-gesture.ts (pure)
export type TouchGesture = { kind: "idle" } | { kind: "press"; id: number; start: Point; time: number } | { kind: "item"; id: number; time: number } | { kind: "pan"; id: number; start: Point; origin: Viewport } | { kind: "pinch"; a: number; b: number; startA: Point; startB: Point; origin: Viewport } | { kind: "spent" };
export interface GestureStep { state: TouchGesture; block: boolean; cancelItem: boolean; viewport: Viewport | null; ended: boolean }
export function touchDown(state, touches: ReadonlyMap<number, Point>, id: number, now: number, viewport: Viewport, takeoverMs: number): GestureStep;
export function touchMove(state, touches, grabbed: boolean, slop: number, viewport: Viewport, limits: ZoomLimits): GestureStep;
export function touchUp(state, touches /* after removal */, id: number, viewport: Viewport): GestureStep;

// ---- src/editor/image-renditions.ts ----
export function renditionSize(source: Size, maxLongSide: number): Size;
export function thumbnailSize(source: Size): Size;
export function scaleCrop(crop: Rect, source: Size, rendition: Size): Rect;
export function bitmapBytes(size: Size): number;
export function decodeFull(blob: Blob): Promise<ImageBitmap>;
export function encodeThumbnail(full: ImageBitmap, size: Size): Promise<Blob>;
export function scaleBitmap(full: ImageBitmap, size: Size): Promise<ImageBitmap>;

// ---- src/stores/document.ts (additions) ----
const pageCount: ComputedRef<number>;
function addPage(orientation?: Orientation, index?: number): void;      // index clamped; default append (today's behaviour); shows the new page, clears the selection, one undo step
function addPhoto(assetId: string, pixelWidth: number, pixelHeight: number, options?: { centre?: Point; snapToGrid?: boolean }): string;   // with centre: constrainDrag(...)
function referencesAsset(assetId: string): boolean;                     // live pages, committed snapshot, past and future snapshots
function discardTransient(): void;                                      // pages back to the last committed snapshot; page index and history kept; selection cleared only if its item is gone

// ---- src/stores/editor-ui.ts (additions) ----
export interface CanvasBridge { clientToPage(client: Point): Point | null; containsClient(client: Point): boolean }
const photoPanelDocked: Ref<boolean>;     // default false; written only by pages/index.vue
const photoDialogOpen: Ref<boolean>;      // default false
function setPhotoPanelDocked(docked: boolean): void;   // true also closes the dialog
function openPhotoDialog(): void;  function closePhotoDialog(): void;
function setCanvasBridge(bridge: CanvasBridge | null): void;   // markRaw
function pageFromClient(client: Point): Point | null;          // null without bridge or outside the canvas element
function settleEdits(): void;                                  // blur a focused input/textarea (guarded when there is no document), then stopCrop()

// ---- src/stores/view.ts (new, useViewStore) ----
const pageZoom: ShallowRef<PageZoom | null>;     // null = whole page
const frame: ShallowRef<ViewFrame | null>;       // published by the canvas
const limits: ComputedRef<ZoomLimits | null>;
const zoomedIn: ComputedRef<boolean>;  const zoomPercent: ComputedRef<number | null>;   // 100 = whole page
const canZoomIn: ComputedRef<boolean>; const canZoomOut: ComputedRef<boolean>;
function setFrame(frame: ViewFrame): void;       // never rewrites pageZoom
function setViewport(viewport: Viewport): void;  // clamps, stores viewportToZoom; at or under fit stores null
function zoomBy(factor: number): void;           // about the canvas centre; no-op without a frame
function zoomToFit(): void;
// sync watchers: document currentPageIndex and currentPage.orientation -> pageZoom = null

// ---- src/stores/assets.ts ----
assets: ComputedRef<Asset[]>;   // insertion order
add(blob: Blob, meta?: { name?: string; source?: AssetSource }, options?: { prime?: boolean }): Promise<Asset>;
get(id: string): Asset | undefined;
thumbnailUrl(id: string): string | undefined;
display(id: string): Promise<ImageBitmap>;
trimDisplay(keep: ReadonlySet<string>, spareBytes?: number): void;
releaseDisplay(id: string): void;
remove(id: string): void;
// removed: url(id), image(id)

// ---- src/stores/library.ts (new, useLibraryStore) ----
export interface TrayPhoto { asset: Asset; thumbnailUrl: string; usage: number }
export interface ImportProgress { phase: "picking" | "reading"; done: number; total: number }
export interface ImportReport { cancelled: boolean; added: number; duplicates: number; failed: number; skipped: number; placedItemId: string | null }
photos: ComputedRef<TrayPhoto[]>;  usage: ComputedRef<ReadonlyMap<string, number>>;  progress: Ref<ImportProgress | null>;  busy: ComputedRef<boolean>;
importFrom(source: PhotoSource): Promise<ImportReport>;
place(assetId: string, at?: Point): string | null;          // settleEdits; without `at` also view.zoomToFit(); addPhoto; closePhotoDialog
placeAtClient(assetId: string, client: Point): string | null;
remove(assetId: string): boolean;                           // false when used; else hidden, then purge()
purge(): void;

// ---- src/services ----
// photo-sources.ts
export interface PhotoCandidate { name: string; load(): Promise<Blob> }
export interface PhotoSource { id: AssetSource; pick(): Promise<PhotoCandidate[] | null> }
export interface PhotoSourceEntry { source: PhotoSource; icon: string; labelKey: string; primary: boolean; devOnly?: boolean }
export const devicePhotoSource: PhotoSource; export const samplePhotoSource: PhotoSource; export const photoSources: PhotoSourceEntry[];
// device-photos.ts
export interface PickedDevicePhoto { name: string; mimeType: string; load(): Promise<DevicePhoto> }
export function pickDevicePhotos(options: { multiple: boolean }): Promise<PickedDevicePhoto[] | null>;
export function pickDevicePhoto(): Promise<DevicePhoto | null>;   // kept for /prototype
// sample-photo.ts
export function createSamplePhoto(): Promise<Blob>;

// ---- drag ----
// src/editor/photo-drag.ts
export function shouldStartDrag(pointerType: string, dx: number, dy: number): boolean;
// src/composables/use-photo-drag.ts
export interface PhotoDragState { assetId: string; thumbnailUrl: string; x: number; y: number; overCanvas: boolean }
export const photoDrag: Readonly<ShallowRef<PhotoDragState | null>>;
export function usePhotoDrag(options: { enabled: () => boolean; onDrop(assetId: string, client: Point): void }): { onPointerDown(event: PointerEvent, photo: TrayPhoto): void; consumeClick(): boolean };

// ---- canvas composables ----
// src/components/editor/canvas/use-canvas-images.ts
export function useCanvasImages(page: ComputedRef<Page>): { images: ReadonlyMap<string, ImageBitmap>; ensure(assetIds: Iterable<string>): Promise<void> };
// src/components/editor/canvas/use-view-gestures.ts
export interface ViewGestureHost { container: Readonly<ShallowRef<HTMLElement | null>>; viewport: ComputedRef<Viewport>; frame: ComputedRef<ViewFrame>; setViewport(viewport: Viewport): void; isGrabbed(): boolean; isBusy(): boolean; onPress(): void; cancelItemGesture(): void }
export function useViewGestures(host: ViewGestureHost): { tapSuppressed(): boolean; recentlyEnded(): boolean; toStagePoint(clientX: number, clientY: number): Point; toggleZoomAt(point: Point): void };

// ---- component contracts ----
// photos/PhotoPanel.vue: props { draggable: boolean }, no emits. photos/PhotoDialog.vue: no props. editor/PageNavigator.vue: props { spread?: boolean }. editor/ZoomControl.vue: no props.
// EditorCanvas.vue: defineExpose({ renderPage }) unchanged; registers the CanvasBridge on mount; KEY_OWNERS gains [data-editor-keys="own"].
// Keys added in keyCommand: Ctrl/Cmd + = or + (zoom in), - (zoom out), 0 (fit); PageUp / PageDown (previous / next page).

// ---- i18n keys (en-US / fr) ----
// editor.toolbar: label (Editing tools / Outils d'edition), photos (Photos / Photos), open (Open / Ouvrir), save (Save / Enregistrer), exportPdf (Export as PDF / Exporter en PDF), print (Print / Imprimer); existing keys kept; addPhoto, samplePhoto, prototype removed in WP7
// editor.pages: label (Pages / Pages), previous (Previous page / Page precedente), next (Next page / Page suivante), add (Add a page / Ajouter une page), delete (Delete this page / Supprimer cette page), status ("Page {current} of {total}" / "Page {current} sur {total}")
// editor.zoom: in (Zoom in / Zoom avant), out (Zoom out / Zoom arriere), fit (Show whole page / Afficher la page entiere), level ("{percent}%" / "{percent} %")
// editor.dev: prototype (Prototype / Prototype)
// photos: title, close, sources.device (Add photos / Ajouter des photos), sources.sample, hint.docked, hint.dialog, empty, emptyHint, tile.place ("Put {name} on the page"), tile.remove ("Remove {name}"), tile.used (plural), import.progress ("Adding photos... {done} / {total}"), import.added, import.duplicates, import.failed, import.skipped (plurals), removed, errors.picker; editor.errors.addPhoto kept
// French strings are written with their accents in the files.

## UNIT TESTS
- layout.test.ts: editorLayout at 320, 599, 600, 759, 760, 1023, 1024 and 1536 px returns the expected three flags
- layout.test.ts: for every width from 280 to 2000, panelDocked implies pageNavInHeader and pageNavInHeader implies not compactToolbar
- toolbar.test.ts: in each of the four tiers every action appears exactly once across bar, menu and page group, except `photos`, absent when panelDocked
- toolbar.test.ts: compact bar is exactly photos | undo redo | addText delete, and the menu lists item actions, then grid/orientation, then the file group
- toolbar.test.ts: the file group is in the bar only when panelDocked; deletePage is in the menu only in the 760-1023 tier; the menu is empty at >= 1024; a group left empty produces no separator
- toolbar.test.ts: planWidth(plan) fits 320, 600, 760 and 1024 with the page group counted when it is in the header (fails when a later phase adds a button that overflows)
- toolbar.test.ts: actionState - file actions disabled while unavailable; previousPage disabled on the first page, nextPage on the last, deletePage with one page; crop disabled for a text and pressed while cropping the selected photo; item actions disabled without a selection; grid pressed when enabled
- geometry.test.ts: isOnPage on corners, edges and outside
- document.test.ts: pageCount follows addPage, removePage, undo and redo
- document.test.ts: addPage(orientation, index) inserts at the index, shows the new page, clears the selection, is one undo step, undo returns to the page it was added from, an out-of-range index is clamped, no index appends
- document.test.ts: addPhoto without options is unchanged (cascade); with a centre it puts the centre there, clamps to the page, snaps edges when snapToGrid is true, is one undo step and selects the item
- document.test.ts: referencesAsset is true for a live item on any page, for an item only in the past (after deletion) or only in the future (after undoing its addition); false after loadProject, for an unknown id and for an id that is a prefix of another
- document.test.ts: discardTransient restores a transiently updated item with no undo step (canUndo and the redo stack unchanged); a following commit records nothing; no-op when nothing is pending; keeps currentPageIndex after goToPage; clears the selection only when its item is gone; drops a derived update made during the gesture
- document.test.ts with the editor-ui store: a crop ended by settleEdits before goToPage is applied as its own undo step
- editor-ui.test.ts: photoPanelDocked and photoDialogOpen are false by default; open/close set the dialog; setPhotoPanelDocked(true) closes it; none of them changes selection, crop or text-edit state
- editor-ui.test.ts: pageFromClient is null without a bridge and when containsClient is false, and returns the bridge value otherwise; setCanvasBridge(null) clears it
- editor-ui.test.ts: settleEdits stops a crop and does not throw without a DOM
- viewport.test.ts: clientToStage followed by stageToPage round-trips with pageToStage
- viewport.test.ts: zoomLimits - min equals the fitViewport scale for portrait, landscape and an unsized container; max is maxScale, or min when fit exceeds it
- viewport.test.ts: clampViewport - at the fit scale returns exactly fitViewport for centre and top alignment; a fitting axis is pinned whatever offset is asked; an overflowing axis is clamped at both ends to the padding; top alignment is continuous where the page starts to overflow in height
- viewport.test.ts: zoomAt keeps the page point under the anchor, is the identity at the same scale, and round-trips in and out
- viewport.test.ts: panBy adds the delta and keeps the scale
- viewport.test.ts: pinchViewport - twice the distance doubles the scale; the page point under the start midpoint is under the current midpoint; a pure translation pans without scaling; the scale is clamped and still anchored; coincident start points do not divide by zero
- viewport.test.ts: viewportToZoom and resolveViewport round-trip inside the bounds; null and any scale at or under fit give fitViewport; a scale above max is clamped
- viewport.test.ts: origin anchoring - reducing then restoring the container height returns the identical viewport, and the page point at the canvas top-left is unchanged while no bound is hit (bottom slot and keyboard case)
- viewport.test.ts: revealRect returns the same object for a visible rect, moves by the smallest amount for a rect cut on each of the four sides, aligns a rect larger than the room on its top-left
- viewport.test.ts: wheelZoomFactor and wheelPanDelta - sign, cap of one notch at exp(0.3), line and page modes, Shift with only deltaY pans across
- view-gesture.test.ts: idle + down -> press, not blocked
- view-gesture.test.ts: press + move under the slop stays press; over the slop -> item when grabbed, pan (blocked) when not
- view-gesture.test.ts: press + second finger -> pinch, blocked, cancelItem true
- view-gesture.test.ts: item + second finger before PINCH_TAKEOVER_MS -> pinch with cancelItem; after it -> state unchanged, blocked, cancelItem false
- view-gesture.test.ts: pan + second finger -> pinch based on the current viewport (no jump); pinch + third finger is blocked and changes nothing
- view-gesture.test.ts: pinch, one finger up -> pan with the other, re-based, ended false; last finger up -> idle, ended true
- view-gesture.test.ts: item finger up while an ignored finger is down -> spent; spent ignores downs and moves; all up -> idle
- view-gesture.test.ts: a pinch that never changes distance returns the origin viewport translated by the midpoint move only
- view.test.ts: fitted by default (pageZoom null; percent 100 once a frame is set); zoomBy without a frame is a no-op; zoomBy from fit zooms about the canvas centre; clamped at max and canZoomIn turns false; zooming out to fit stores null; setViewport at or under fit stores null; setFrame does not rewrite pageZoom
- view.test.ts: goToPage, addPage, setOrientation and an undo that changes the page reset to fit
- render-page.test.ts: renderRegion - for the fit viewport and awkward zoomed ones (scale 7.3, negative offsets) Math.floor(width * pixelRatio) equals Math.round(page.width * ratio), same for height; x and y equal the viewport offsets; the output size never depends on the viewport
- image-renditions.test.ts: renditionSize keeps small images, caps the long side at 2048 for landscape, portrait and panorama, never returns a side below 1
- image-renditions.test.ts: thumbnailSize gives a 320 px short side, caps the long side at 960, does not upscale
- image-renditions.test.ts: scaleCrop is the identity for a same-size rendition, proportional otherwise, with separate x and y factors
- assets.test.ts: add stores name, source, pixel size and a thumbnail URL, and closes the full bitmap exactly once
- assets.test.ts: add rejects an undecodable blob or a failed thumbnail encode, stores nothing and leaks no object URL or bitmap
- assets.test.ts: add with prime keeps a display bitmap without a second decode
- assets.test.ts: display decodes once, shares the pending promise, retries after a failure, rejects for an unknown asset, runs one decode at a time
- assets.test.ts: trimDisplay never closes a kept bitmap, closes the others least recently used first beyond the spare budget, and a later display decodes again
- assets.test.ts: remove closes the display bitmap and revokes the thumbnail URL; assets keeps insertion order
- library.test.ts: usage counts photo items over all pages and follows delete, undo and redo; photos keeps import order
- library.test.ts: place adds and selects a photo item, ends a crop in progress, resets the zoom to fit, closes the dialog, returns null for an unknown asset; place with a point keeps the zoom
- library.test.ts: placeAtClient returns null and adds nothing outside the canvas, centres on a page point (grid snap when the grid is on), uses the default position on the work area
- library.test.ts: remove refuses a used photo; frees at once a photo that was never placed; hides but keeps a photo the history still references; undo brings the item and the tile back; purge after loadProject frees it
- library.test.ts: importFrom with a cancelled pick reports cancelled and leaves no progress; a picker failure clears progress and rethrows; a second importFrom while busy returns at once
- library.test.ts: importFrom of one photo primes and places it; of several places none and keeps their order; progress goes picking, reading 0/n to n/n, then null
- library.test.ts: one failing candidate is counted and the others are kept; a duplicate by source + name + size is not added again; a single duplicate places the existing asset; a hidden duplicate becomes visible again; the tray limit skips the surplus
- photo-sources.test.ts (device-photos mocked): a multiple pick asks for limit 0, a cancel gives null, load converts a non web-decodable type on Android and reads the others; the sample source is flagged devOnly
- photo-drag.test.ts: shouldStartDrag thresholds for mouse, pen and touch; touch requires a mostly horizontal move

## BROWSER CHECKS
- ALL SIZES, production build (quasar build, served statically), French and English: no raw '{...}' or ' | ' in any label, tooltip, aria-label or notification; no CSP error in the console
- PHONE 375 x 812: toolbar shows Photos, undo, redo, add text, delete and 'more'; nothing wraps at 320 px either; 'more' lists bring to front, rotate, crop, grid, orientation, then the four file actions disabled
- PHONE 375 x 812: bottom page bar shows delete page (left), previous, '1 / 1', next, add page (right); delete and previous/next disabled with one page; add page shows '2 / 2' on an empty page with the same orientation; undo returns to page 1
- PHONE 375 x 812: Photos opens a truly full-screen dialog with a title and a close cross; cross and Escape close it; focus does not return to the Photos button in a way that makes Enter reopen it
- PHONE 375 x 812: in the dialog, 'Add photos' with one file places the photo and closes; with five files the progress bar runs, five tiles appear, the dialog stays; a tap on a tile places it selected with its handles and closes the dialog
- PHONE 375 x 812: selecting a text replaces the page bar by the format bar, the page does not move; deselecting restores the page bar; while zoomed the content under the pointer does not shift on that swap
- PHONE 375 x 812 with touch emulation: two-finger pinch zooms between the fingers and stops at fit and at max; one finger on the empty area pans when zoomed and does nothing at fit; a tap still deselects; no deselect or crop confirmation after a pan or pinch; ZoomControl shows nothing at fit and one 'whole page' button when zoomed
- PHONE 375 x 812 with touch emulation: two fingers landing on a photo zoom the page and leave the photo, the selection and the Undo button unchanged; double-tap on the empty area toggles whole page and 2x; double-tap on a photo still crops, on a text still edits
- TABLET 768 x 1024 (portrait): full bar with the page group on the right in the header (previous, '1 / 2', next, add), 'more' holds the file group and delete page; no bottom bar; Photos opens the dialog; the floating format bar and ZoomControl (-, percent, +) do not overlap at the bottom edge
- TABLET 1024 x 768 (landscape): the drawer is docked (280 px), the Photos button is gone, all groups including the file group are in the bar, no 'more' button; a portrait page keeps the same size as without the drawer
- TABLET, resizing 760 -> 600 -> 760 and 1023 -> 1024 -> 1023 with a photo selected and with the dialog open: tiers switch live, the selection survives, the dialog closes when docking and does not reappear
- CHROMEBOOK 1366 x 768: header order matches the mockup - open, save, export PDF, print | undo, redo | add text, bring to front, rotate, crop, delete | grid, orientation | ... | delete page, previous, '1 / 2', next, add page; the four file buttons are disabled; tooltips show on hover and on keyboard focus (note whether they show on the disabled ones)
- CHROMEBOOK 1366 x 768: click on a tile places and selects; mouse drag from a tile shows the ghost over the drawer edge, drop on the page centres at the pointer (snapped with the grid on), drop on the grey area uses the default position, drop on the toolbar or outside the window adds nothing, Escape cancels, the click after a drag does not add a second photo and does not deselect the new one
- CHROMEBOOK 1366 x 768: Ctrl+wheel zooms at the pointer, wheel and Shift+wheel pan only when zoomed, left-drag on the empty area pans without deselecting, Ctrl +, Ctrl - and Ctrl 0 work, the percent button returns to the whole page; handles keep their size at maximum zoom; a drop from the tray lands under the pointer while zoomed; adding a text or tapping a tile returns to the whole page
- CHROMEBOOK 1366 x 768: Tab order is header, drawer (source buttons, tiles), work area controls; Enter on a tile places; after a mouse click on a tile or a toolbar button, Enter confirms a crop instead of repeating the click; Delete and arrows act on the page item, not on the tray; with the keyboard focus inside the drawer they do nothing to the page
- CHROMEBOOK 1366 x 768: PageUp/PageDown change page; changing page or orientation returns to the whole page; a crop in progress is applied as its own undo step when the page changes
- CHROMEBOOK 1366 x 768: used photo shows a count, unused shows the remove cross on hover/focus; remove an unused photo; delete a placed photo, remove it from the tray, press Undo: the item and its tile are back, no grey box
- REGRESSION at 375 and 1366: every phase 2 behaviour at fit - drag, resize, rotate with snapping, crop (window, handles, Enter, Escape, click outside), text edit and format bar, grid snapping, nudge with arrows, undo/redo granularity (one gesture = one step)
- /prototype (dev or debug build): reachable from the link at the bottom of the photo sources, shows its own header, device pick still works, back returns to the editor

## DEVICE CHECKS
- PIXEL - WP0 gate, current APK: the whole phase 2 touch list (select, drag, resize and rotate handles, double-tap to crop and to edit, small photos, typing with the keyboard, system bars) before any gesture wiring
- PIXEL portrait: header clears the status bar; the bottom page bar sits above the gesture bar and above a 3-button bar, white under it; the Photos dialog is full screen with a white (not dimmed) status-bar strip and its last row of tiles is not under the navigation bar
- PIXEL: Photos dialog closes on a placed photo, on the cross and on Android back; back at the editor root does nothing (question 5); back with the 'more' menu open; whether an edge swipe while dragging an item triggers back
- PIXEL: 'Add photos' opens the system picker in multi-select; pick 10 or more photos, some cloud-only, on a slow network: time until the picker returns, any freeze or ANR, time per photo in 'Adding photos', and whether photos read last are still readable (temporary URI access)
- PIXEL: import of a 48-50 MP photo and of an iPhone HEIC: no crash, correct orientation, thumbnail and page image not stretched; if it fails, enable the >20 MP reduction contingency
- PIXEL: a page with 9 to 12 photos of 12 MP - drag and resize stay smooth; switch between two full pages several times and undo deletions: no memory growth, no renderer crash (chrome://inspect); tray with 50 to 100 photos scrolls smoothly
- PIXEL: two fingers landing on a photo zoom the page, the photo does not move, the selection is unchanged and Undo is not enabled; pinch is anchored between the fingers, stops cleanly at fit and at max, and lifting one finger continues as a pan without a jump
- PIXEL: drag a photo for a second then add a second finger - the drag continues and ends as one undo step; same while holding a resize or rotate handle; tune PINCH_TAKEOVER_MS
- PIXEL: one finger on the empty area pans when zoomed and does nothing at fit; a tap still deselects; a plain tap on a photo no longer moves it (8 px) and dragging still feels immediate; double-tap on the empty area toggles 2x at the tapped point; a quick tap right after a pinch triggers nothing
- PIXEL: at maximum zoom the handles keep their size and are easy to grab, the rotate handle moves to a visible side, crop works, grid dots and margin dashes keep their screen size
- PIXEL: text selected while zoomed - the format bar replaces the page bar and the content under the finger does not shift; text edited while zoomed - the textarea sits exactly on the canvas text, and when the keyboard opens the block stays visible; note whether the canvas resizes (expected) or is only covered
- PIXEL: frame rate while pinching and panning with six 12 MP photos on one page (chrome://inspect, Performance); decides the performance contingencies
- PIXEL landscape: page navigation is in the top bar and everything fits with the camera cutout and with 3-button navigation; toolbar, page and dialog clear the left and right insets; if the bar overflows, apply the inset-aware width contingency
- PIXEL: rotate the device while zoomed, with the dialog open, with the 'more' menu open, during an import and with a text being edited: nothing is lost, the top-left of the view is kept, the import continues
- TABLET (emulator or device, question 6): portrait gives the dialog and the header page group, landscape gives the docked drawer; rotating back and forth keeps the document and never reopens a dialog; back while the drawer is shown does nothing
- TABLET landscape and CHROMEBOOK touch screen, docked: vertical scroll of the tray stays native; a sideways swipe from a tile starts the ghost and drops at the finger position; decide TRAY_TOUCH_DRAG; the remove cross is reachable without placing the photo by mistake
- CHROMEBOOK - WP0: the system photo picker shows Google Photos cloud photos without sign-in, allows multi-select and returns full-resolution files (pending phase 1 decision)
- CHROMEBOOK: dragging the window edge across 600, 760 and 1024 px switches the layouts live without reload or lost selection; half-screen snap gives the dialog layout; maximise while zoomed keeps the view
- CHROMEBOOK: what the window caption bar reports as insets, what its back button does, and that the header is not under the caption bar
- CHROMEBOOK trackpad and mouse: does two-finger scroll arrive as wheel (pan) and pinch as wheel+ctrlKey, as two-finger touch, or not at all; Ctrl+wheel zooms at the pointer; Ctrl +, Ctrl - and Ctrl 0 reach the web view and are not taken by ChromeOS; Search+Up/Down (PageUp/PageDown) changes page
- CHROMEBOOK mouse: click places, drag from the tray in any direction works, the ghost follows over the drawer edge, the click after a drag adds nothing, Escape cancels
- CHROMEBOOK with touch screen: pinch, pan and double-tap behave as on the phone; mouse and finger used in the same session leave no gesture stuck; mouse drags keep the 3 px threshold
- CHROMEBOOK keyboard: Tab order header, drawer, work area; Enter on a tile places; Delete and Ctrl+Z act on the page after a mouse click on a toolbar or panel button
- ALL THREE: the 42 px buttons of the bottom bar and of the header are comfortable to hit, in particular delete page and add page at opposite ends; production APK in French shows correct plural and interpolated messages

## OWNER QUESTIONS
- Q: Open, Save, Export PDF and Print only work from phases 5 and 6. Show them now as disabled buttons, or hide them until their phase?
  REC: Show them disabled from phase 3: the three form factors are then checked once with the final toolbar of the approved mockup.
  ELSE: Hidden: no dead buttons, but the toolbar widths change in phases 5 and 6 and phone, tablet and Chromebook must be re-verified twice; on tablets the 'more' menu would hold only 'delete page' until then.
- Q: Import rule: when you pick exactly one photo it goes straight onto the page (as today); when you pick several they only go to the tray and you tap or drag the ones you want. Agreed?
  REC: Yes. One photo is the commonest case and keeps today's behaviour; several photos placed at once would pile up on the page.
  ELSE: Always tray only: one more tap for every single photo and a change from what you validated in phase 2. Always place all: eight photos stacked at the page centre, to be moved one by one.
- Q: The plan puts page navigation in phase 5, but the approved toolbar already shows it. Should previous, next and add page work from phase 3 (pages are lost when the app closes, until phase 5), with a 'delete page' button added (not in the mockup), a new page inserted right after the current one in the same orientation, and no confirmation on delete because Undo restores the page?
  REC: Yes to all four points. The store and its tests already exist; delete page is needed as soon as add page works.
  ELSE: The page buttons are shown disabled until phase 5 and the phone bottom bar is an inert strip; or, if you want a confirmation on delete, a dialog is added for non-empty pages (one more tap, needs the Quasar Dialog plugin).
- Q: Zoom beyond pinch: (a) double-tap on an empty part of the page switches between the whole page and 2x at that point; (b) a small floating control at the bottom-right of the work area on tablet and Chromebook (-, percentage, +; 100% = whole page), and on a phone only a 'whole page' button while zoomed. Both are outside the mockup. Do you want them?
  REC: Yes to both. Double-tap on a photo or a text keeps its meaning (crop, edit); adding an item from a button or a tile returns to the whole page.
  ELSE: Without (a): on a phone pinch is the only way in and out. Without (b): on a Chromebook without touch screen the zoom is only reachable by Ctrl+wheel and Ctrl +/-/0, which nobody will discover.
- Q: Until autosave exists (phase 5), what should the Android back button do in the editor when nothing is open?
  REC: Nothing (one configuration line); dialogs still close with back. To revisit in phase 5.
  ELSE: Back closes the app and the composition is lost; the edge-swipe back gesture is easy to trigger while dragging a photo near the screen edge; and the behaviour would differ between phone (exits) and tablet/Chromebook (does nothing, because of the docked panel).
- Q: The phase requires three form factors verified, and your known devices are a Pixel 10 and a Chromebook. Is the tablet check acceptable on the Android Studio emulator (Pixel Tablet) plus the Chromebook window resized to tablet size, or do you have a real tablet to test on?
  REC: Emulator plus resized Chromebook window for phase 3, with finger drag from the tray judged on the Chromebook touch screen; a real tablet before the closed test (phase 8).
  ELSE: If a real tablet is required now, phase 3 sign-off waits for it. If no tablet is ever tested, finger gestures on a mid-size touch screen (tray swipe, pinch with the docked panel) ship unverified on that form factor.