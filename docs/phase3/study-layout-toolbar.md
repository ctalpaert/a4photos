# Phase 3 study: layout-toolbar

Superseded where it conflicts with implementation-plan.md.

## 0. Scope and seams
This study covers the shell (q-layout, drawer/dialog container), the toolbar and the page navigation. Nothing below needs Google sign-in. Two seams are left to the sibling work items:
- `PhotoPanel.vue` internals (sources list, tray, drag). The shell only relies on this contract: no props, emits `placed` each time the panel puts a photo on the page.
- Pinch zoom/pan. The shell only requires that `EditorCanvas` handles a container resize as "refit when at fit zoom, otherwise keep the scale and the page point at the canvas centre".

## 1. Verified library facts (installed versions: quasar 2.36.0, @quasar/app-vite 3.10.4, @capacitor/core+android 8.6.3, @capacitor/app 8.1.2)
- **Back button.** `.quasar/prod-capacitor-android/app.js` imports `@capacitor/app` before `app.use(Quasar)`, so `Capacitor.Plugins.App` exists when `quasar/src/plugins/private.history/History.js` installs and registers `App.addListener('backButton', backHandler)`. `backHandler` looks at the top entry of its stack only: if `entry.condition()` is true it pops it and calls `entry.handler()`; with an empty stack it calls `navigator.app.exitApp()` when the hash is `#/`, else `window.history.back()`. `exitApp` is defined in `@capacitor/android/.../assets/native-bridge.js` and ends in `AppPlugin.exitApp` -> `activity.finish()`.
- **Who registers.** Only `QDialog.js` and `QDrawer.js` use `composables/private.use-history/use-history.js`. QDialog's condition is `!persistent && !noRouteDismiss && !seamless`, handler `hide`. So a plain QDialog closes on back; a `persistent` one swallows back. QMenu does not register.
- **Docked drawer side effect.** `QDrawer.handleShow` always calls `addToHistory()`, with condition false when it is on the layout. While the docked drawer is open, back is swallowed (no exit); while it is closed, back at `#/` exits.
- **Safe area.** `SystemBars.java` (Capacitor) injects `--safe-area-inset-top/right/bottom/left` on `<html>` (WebView >= 140 with viewport-fit=cover; otherwise it pads the native view and the variables are 0). Quasar (`css/normalize.sass`, `plugins/private.body/Body.js`) adds `body.q-safe-area-padding` on Android and maps **top and bottom only** to `--q-safe-area-inset-*`. `QLayout.sass` pads the first `.q-toolbar` of the header; `QDialog.sass` pads `.q-dialog__inner` top/bottom. Left/right are handled by nobody today.
- **Drawer animation.** `QLayout.sass` `.q-body--layout-animate` transitions `.q-page-container` padding over 0.12 s, so the canvas ResizeObserver fires on every frame of a toggle.
- **Breakpoints.** `plugins/screen/Screen.js`: sm 600, md 1024, resize debounce 16 ms.
- **Sizes.** Round QBtn is 3em = 42 px (`QBtn.sass`), toolbar min-height 50 px and padding 0 12px (`css/variables.sass`), `q-mx-xs` separator 9 px.
- **ARIA.** `QToolbar.js` already sets `role="toolbar"`. QMenu has no default role; `use-anchor.js` sets `aria-expanded`, and `aria-haspopup` from the menu's `role` attr. `QItem.js` has a `role` prop. QTooltip opens on hover and on keyboard focus.
- **i18n.** `quasar.config.ts` keeps vue-i18n runtime-only (its own comment: named tokens need `runtimeOnly: false`). New messages must not use `{tokens}`.
- **Build flag.** `import.meta.env.QUASAR_DEBUG` is true for `quasar dev` and `quasar build --debug` (`@quasar/app-vite/lib/quasar-config-file.js`).
- Tests run in a node environment on `src/**/*.test.ts` only: no component tests are possible without new dependencies, so logic to test must be pure.

## 2. Three width decisions (one pure function)
`editorLayout(width)` in new `src/editor/layout.ts`, fed by `$q.screen.width`:
| Flag | Rule | Why |
|---|---|---|
| `panelDocked` | width >= 1024 | At 1024 the 280 px drawer leaves 744 px: an A4 portrait page is height-limited there, so the drawer costs it nothing. At 768-834 (tablet portrait) it would shrink the page by about 38 %. Same value as Quasar `md` and QDrawer's default breakpoint. |
| `pageNavInHeader` | width >= 760 | Measured budget: bar 471 px + page group 224 px + future "more" 42 px = 737 px. |
| `compactToolbar` | width < 600 | Existing phase 2 rule (`$q.screen.lt.sm`), also the docked text bar rule. |

Resulting form factors:
- Phone portrait (320-599): compact bar, bottom page bar, photo dialog.
- 8" tablet / foldable (600-759): full bar, bottom page bar, photo dialog.
- Tablet portrait and landscape phones (760-1023): full bar with page navigation on the right, photo dialog. A landscape phone has about 300 px of height: no bottom bar there.
- Tablet landscape and Chromebook (>= 1024): everything in the bar, docked drawer.

Rejected: Quasar named breakpoints only (nav does not fit the header at 600-759, and a bottom bar on a 400 px high landscape phone is too costly); a measuring "priority overflow" toolbar (buttons would move with every pixel of a Chromebook resize, harder to learn and to test).

## 3. Shell: `src/pages/index.vue`
- Kept: `q-layout`, `q-header bordered class="bg-white"` with `EditorToolbar` as its first child (required by Quasar's status-bar padding rule), `q-page-container` + `router-view`.
- Changed: `view="hHh LpR fFf"` (header full width, left drawer fixed under it).
- Added: `<q-drawer v-if="layout.panelDocked" v-model="editorUi.panelOpen" side="left" behavior="desktop" :width="280" bordered aria-label="Photos" id="photo-panel">` containing `PhotoPanel`.
  - `behavior="desktop"` + our own `v-if`: QDrawer's mobile overlay is never used (the plan asks for a full-screen dialog; the overlay also brings an edge-swipe opener that fights canvas drags and the Android back gesture).
  - On the layout, not `overlay`: the panel is persistent and would hide the page.
  - Toggleable by the Photos button, open by default, state in the store (session only until phase 5).
- Added: `<PhotoDialog v-if="!layout.panelDocked" />`.
- Added: `watch(() => layout.panelDocked, docked => docked && editorUi.closePhotoDialog())`, so a dialog left open does not reappear when a Chromebook window is narrowed again.
- Refit on toggle: the pointer is on the header button, never in a canvas gesture. Start with Quasar's 120 ms animation. If it stutters with large photos on the Chromebook, add `body.q-body--layout-animate .editor-layout .q-page-container { transition: none !important }` for a single refit.
- The prototype moves out of this shell: `src/pages/index/prototype.vue` -> `src/pages/prototype.vue` with its own minimal `q-layout` and a back button to `/`. Rejected: hiding drawer/toolbar by route name inside the shell (conditionals for a throwaway page).

## 4. `src/components/editor/PhotoDialog.vue` (new)
`<q-dialog v-model="editorUi.photoDialogOpen" maximized transition-show="slide-up" transition-hide="slide-down" class="photo-dialog" aria-labelledby="photo-dialog-title">` with a `q-card.column.no-wrap`:
- a `q-toolbar` with the title "Photos" and a close button (`icon="close"`, `v-close-popup`, aria-label);
- `<PhotoPanel class="col" @placed="editorUi.closePhotoDialog()" />`.
Closing paths: photo placed, cross, Escape, Android back (Quasar History, section 1). Never set `persistent`, `seamless` or `no-route-dismiss` on it. `role="dialog"` and `aria-modal` come from Quasar; default refocus to the Photos button is kept.
Global CSS: `.photo-dialog .q-dialog__backdrop { background: #fff }`, otherwise the status-bar strip shows the dimmed backdrop under dark icons.

## 5. Toolbar
Groups in mockup order (new `src/editor/toolbar.ts`):
`photos` | `open save exportPdf print` | `undo redo` | `addText bringToFront rotate crop delete` | `grid orientation` | space | page group `deletePage previousPage "n / total" nextPage addPage`.

| Width | In the bar | In "more" | Page group |
|---|---|---|---|
| >= 1024 | all groups | nothing (no button) | header right |
| 760-1023 | photos, history, item, grid/orientation | file group | header right |
| 600-759 | same | file group | bottom bar |
| < 600 | photos, undo, redo, addText, delete (294 px, fits 320) | bringToFront, rotate, crop, grid, orientation, then file group | bottom bar |

- **Photos button** (`photo_library`): docked -> `togglePanel()`, with `aria-pressed` and `aria-controls="photo-panel"`; otherwise -> `openPhotoDialog()`, with `aria-haspopup="dialog"`. It replaces the phase 2 "Add photo" button.
- **Page navigation is wired now.** The store already supports it with undo, and its tests exist. `previousPage`/`nextPage` call `goToPage`, `addPage` passes the current orientation, `deletePage` calls `removePage(currentPageIndex)` and is disabled with one page. Every page action first runs `settleEdits()` (blur the focused input/textarea, `editorUi.stopCrop()`): the canvas applies a crop draft by looking the item up on the current page, so the crop must end before the page changes.
- **Open, save, export PDF, print**: shown disabled from phase 3, driven by one constant `UNAVAILABLE_ACTIONS`; a second constant `HIDDEN_ACTIONS` (empty) can hide them per build. Reason: the phase's acceptance is "three form factors verified" and the widths above are only final with these buttons present. Alternative, hiding until phases 5/6: no dead buttons, but the three form factors must be re-verified twice. Owner decides (question 1).
- **"More"** stays a `q-menu` (`auto-close no-refocus`, as in phase 2), now with `role="menu"`, `q-list role="presentation"`, `q-item role="menuitem"` (`menuitemcheckbox` + `aria-checked` for grid). The role on the menu element itself matters: the canvas ignores keys whose target is inside `[role="menu"]`. Rejected for now: a bottom-sheet QDialog on phones (back would close it, but two presentations to maintain; revisit after the device test).
- **App title**: not shown. Phones have no room, and the flexible space between tools and page group is reserved for the file name in phase 5. The name stays in `<title>` and the Android label.
- **Tooltips**: kept on every button, `:delay="400"`; optional shortcut suffix (Ctrl+Z, Ctrl+Y, Del/Suppr) only when `matchMedia('(any-pointer: fine)')` matches.
- **Keyboard**: every button is a tab stop in DOM order: header, drawer, format bar, bottom bar. No roving tabindex: arrow keys belong to the canvas nudge. New shortcut in `EditorCanvas.vue` `keyCommand`: PageUp/PageDown = previous/next page (not during crop, text edit or a transform, like the other keys). Ctrl+S and Ctrl+P arrive with phases 5/6.
- **Focus**: `releasePointerFocus` stays on the toolbar root and is reused by the bottom bar and the panel. The docked panel root carries `data-editor-keys="own"`, added to `KEY_OWNERS`, so Delete or arrows typed with the focus in the panel do not act on the page (same behaviour as inside the dialog).

What happens to `EditorToolbar.vue`:
- Kept: `q-toolbar` root, the button loop (flat round, tooltip, aria-label, aria-pressed, `editor-btn--active`), `releasePointerFocus`, the more menu.
- Moved: the `groups` computed, `onSelection`, `toggleCrop` -> `src/composables/use-editor-actions.ts`; `addToPage` -> `settleEdits()` in `src/editor/focus.ts`; `createSamplePhoto` and its constants -> `src/services/sample-photo.ts`; `pickFromDevice`, `addPhotoFrom`, `addingPhoto` -> `PhotoPanel`.
- Replaced: the `primary` flag and `narrow` filter -> `toolbarPlan()`.
- Added: `aria-label` on the toolbar, file group, `PageNavigator` on the right.

## 6. `PageNavigator.vue` (new) and the editor page
`PageNavigator` has one prop, `spread`. In the header it is inline; in the bottom bar it is a 50 px `q-toolbar` laid out as `[delete page] space [previous] 1 / 2 [next] space [add page]`, so delete and add are at opposite ends. The label is built in the template (`current / total`, no i18n token), with `aria-live="polite"` and an aria-label "Page 1 / 2".

`src/pages/index/(index).vue`:
- Kept: `q-page` with `style-fn`, `EditorCanvas :page-align`, the `barEdge` logic, the floating/docked rule of `TextFormatBar`.
- New structure: `.editor-page__work` (relative, flex 1) holds the canvas and the floating format bar, so the bar can no longer cover a bottom bar; below it, one bottom slot.
- Bottom slot rule: on compact, `TextFormatBar docked` when a text is selected, otherwise `PageNavigator spread`; at 600-759 always `PageNavigator spread`; none from 760.
- Format bar replaces the page bar instead of stacking: with the keyboard open a phone has about 560 px left, and stacking costs 50 px of page for a control that is useless while typing. The page stays top-aligned on compact, so the swap (50 -> about 92 px) takes free space under the page, as in phase 2.
- Bottom inset: `pageStyle` returns the full `height - offset`; `.editor-page` gets `padding-bottom: var(--q-safe-area-inset-bottom, 0px)` and the work-area colour, so grey (not white) shows under the gesture bar. When the bottom slot is present the page padding is 0 and the slot carries the padding (white under the navigation bar). The canvas height is the same as today.
- Rejected: `q-footer` in the shell. Its content depends on page state, the docked text bar already lives in the page, and the inset would be counted twice.

## 7. Left/right insets, landscape, Chromebook
In `app.scss`: `--editor-safe-left: var(--safe-area-inset-left, env(safe-area-inset-left, 0px))` and the same for right. Applied as extra horizontal padding on `.editor-toolbar`, `.editor-page`, the bottom bar, the dialog card and the panel content. The drawer is fixed to the bottom edge and gets no automatic inset in this view: the panel content also takes `padding-bottom: var(--q-safe-area-inset-bottom, 0px)`.
Chromebook: all three flags follow `$q.screen` live, so a window resize crosses 600/760/1024 without reload; the drawer and dialog are mounted exclusively by `v-if`.

## 8. Android back at the editor root
Recommended one-line change in `quasar.config.ts`: `framework.config.capacitor = { backButtonExit: false }`. Dialogs still close on back; at the root, back does nothing instead of finishing the activity. Reasons: nothing is persisted before phase 5, the edge-swipe back gesture is easy to trigger while dragging an item near a screen edge, and it makes back behave the same whether the docked drawer is open or not. To revisit in phase 5 (exit or minimise once autosave exists).

## 9. DEV-only items
- Sample photo: becomes a DEV-only source in `PhotoPanel` (it is a photo source), implemented in `src/services/sample-photo.ts`.
- Prototype entry: a small link at the bottom of `PhotoPanel`, shown when `import.meta.env.QUASAR_DEBUG` so a debug APK can reach it for the Chromebook test (question 6).
The toolbar then has no DEV special case.

## 10. i18n keys (en-US / fr), no tokens
- `editor.toolbar.label`: Editing tools / Outils d'édition
- `editor.toolbar.photos`: Photos / Photos
- `editor.toolbar.open`: Open / Ouvrir
- `editor.toolbar.save`: Save / Enregistrer
- `editor.toolbar.exportPdf`: Export as PDF / Exporter en PDF
- `editor.toolbar.print`: Print / Imprimer
- `editor.pages.label`: Pages / Pages
- `editor.pages.page`: Page / Page
- `editor.pages.previous`: Previous page / Page précédente
- `editor.pages.next`: Next page / Page suivante
- `editor.pages.add`: Add a page / Ajouter une page
- `editor.pages.delete`: Delete this page / Supprimer cette page
- `editor.photos.title`: Photos / Photos
- `editor.photos.close`: Close / Fermer
- `editor.shortcuts.delete`: Del / Suppr
- Moved: `editor.toolbar.samplePhoto` and `editor.toolbar.prototype` -> `editor.dev.samplePhoto`, `editor.dev.prototype`.
- Removed: `editor.toolbar.addPhoto` (unless the panel work item reuses it).

## 11. Order of work
1. `quasar.config.ts` back-button setting (if question 5 is accepted).
2. `src/editor/layout.ts`, `src/editor/toolbar.ts` and their tests.
3. Store additions and tests.
4. Move the prototype page; extract `sample-photo.ts` and `focus.ts`.
5. Shell: drawer, `PhotoDialog`, with a stub `PhotoPanel` until the panel work item lands.
6. `use-editor-actions.ts`, `EditorToolbar.vue` on `toolbarPlan`, `PageNavigator.vue`.
7. Editor page: work wrapper, bottom slot, insets.
8. `EditorCanvas.vue`: PageUp/PageDown, `KEY_OWNERS`.
9. CSS (side insets, dialog backdrop), i18n.
10. lint, typecheck, tests, web and APK builds; browser pass at 360x740, 740x360, 600x960, 800x1280, 1280x800, 1366x768, 1536x864 and live resizing; then the device checks.

## STORE API
// src/stores/editor-ui.ts (additions, returned by the store)
const panelOpen: Ref<boolean>;          // docked drawer shown on wide screens; default true
const photoDialogOpen: Ref<boolean>;    // full-screen photo dialog shown below the dock width; default false
function togglePanel(): void;
function openPhotoDialog(): void;
function closePhotoDialog(): void;

// src/stores/document.ts (additions)
const pageCount: ComputedRef<number>;
// index is new and optional (question 3); default keeps today's behaviour (append).
// Inserts at index, shows the new page, clears the selection, one undo step.
function addPage(orientation?: Orientation, index?: number): void;
// unchanged and used as they are: removePage(index), goToPage(index), currentPageIndex, currentPage

// src/editor/layout.ts (new, pure)
export const COMPACT_TOOLBAR_BELOW_PX = 600;
export const PAGE_NAV_IN_HEADER_MIN_PX = 760;
export const PANEL_DOCK_MIN_PX = 1024;
export const PHOTO_PANEL_WIDTH_PX = 280;
export interface EditorLayout { panelDocked: boolean; pageNavInHeader: boolean; compactToolbar: boolean }
export function editorLayout(width: number): EditorLayout;

// src/editor/toolbar.ts (new, pure)
export type ToolbarActionKey =
  | "photos" | "open" | "save" | "exportPdf" | "print" | "undo" | "redo"
  | "addText" | "bringToFront" | "rotate" | "crop" | "delete" | "grid" | "orientation"
  | "deletePage" | "previousPage" | "nextPage" | "addPage";
export const TOOLBAR_GROUPS: readonly (readonly ToolbarActionKey[])[];   // photos | file | history | item | page settings
export const PAGE_NAV_ACTIONS: readonly ToolbarActionKey[];              // deletePage, previousPage, nextPage, addPage
export const COMPACT_BAR_ACTIONS: ReadonlySet<ToolbarActionKey>;         // photos, undo, redo, addText, delete
export const UNAVAILABLE_ACTIONS: ReadonlySet<ToolbarActionKey>;         // open, save, exportPdf, print (emptied by phases 5 and 6)
export const HIDDEN_ACTIONS: ReadonlySet<ToolbarActionKey>;              // empty; owner switch
export interface ToolbarPlan {
  bar: ToolbarActionKey[][];
  menu: ToolbarActionKey[][];
  pageNav: "header" | "bottom";
}
export function toolbarPlan(layout: EditorLayout, hidden?: ReadonlySet<ToolbarActionKey>): ToolbarPlan;
export function planWidth(plan: ToolbarPlan): number;   // 42 px per button, 9 per separator, 24 padding, 56 page label, 42 for "more" when the menu is not empty
export interface ActionState { disable: boolean; pressed: boolean | null }
export function actionState(
  key: ToolbarActionKey,
  context: {
    selected: Item | null; cropItemId: string | null; gridEnabled: boolean;
    canUndo: boolean; canRedo: boolean; pageIndex: number; pageCount: number;
    panelDocked: boolean; panelOpen: boolean;
  }
): ActionState;

// src/editor/focus.ts (new)
export function releasePointerFocus(event: MouseEvent): void;   // moved from EditorToolbar.vue
export function settleEdits(stopCrop: () => void): void;         // blur the focused input/textarea, then stopCrop(); was addToPage's first half

// src/composables/use-editor-layout.ts (new)
export function useEditorLayout(): ComputedRef<EditorLayout>;

// src/composables/use-editor-actions.ts (new)
export interface ToolbarAction {
  key: ToolbarActionKey; icon: string; label: string; shortcut?: string;
  disable: boolean; busy: boolean; pressed: boolean | null; run: () => void;
}
export function useEditorActions(): ComputedRef<Record<ToolbarActionKey, ToolbarAction>>;

// Component contracts
// PhotoPanel.vue: no props; emits { placed: [] }
// PhotoDialog.vue: no props; v-model bound to editorUi.photoDialogOpen inside
// PageNavigator.vue: props { spread?: boolean }

## TESTS
src/editor/layout.test.ts: editorLayout at 320, 599, 600, 759, 760, 1023, 1024 and 1536 px returns the expected three flags
src/editor/layout.test.ts: invariants for every width from 280 to 2000: panelDocked implies pageNavInHeader, pageNavInHeader implies not compactToolbar
src/editor/toolbar.test.ts: for each of the four layouts, every action that is not hidden appears exactly once across bar, menu and the page group
src/editor/toolbar.test.ts: compact bar is exactly photos | undo redo | addText delete, and the menu lists item actions, then grid/orientation, then the file group
src/editor/toolbar.test.ts: the file group is in the bar only when panelDocked, and the menu is empty at the wide layout
src/editor/toolbar.test.ts: hidden actions disappear and a group left empty produces no separator
src/editor/toolbar.test.ts: width budget, planWidth(plan) fits the smallest width of its tier (320, 600, 760, 1024) with the page group counted when it is in the header; fails if a later phase adds a button that overflows
src/editor/toolbar.test.ts: actionState: file actions disabled while in UNAVAILABLE_ACTIONS; previousPage disabled on the first page, nextPage on the last, deletePage with one page; crop disabled for a text and pressed while cropping the selected photo; item actions disabled without a selection; photos pressed only when docked and open
src/stores/editor-ui.test.ts: panelOpen is true by default and togglePanel flips it; photoDialogOpen is false by default, openPhotoDialog and closePhotoDialog set it; neither changes the selection, crop or text-edit state
src/stores/document.test.ts: pageCount follows addPage, removePage, undo and redo
src/stores/document.test.ts (if question 3 is accepted): addPage(orientation, index) inserts at that index, shows the new page, clears the selection, is one undo step, and undo returns to the page it was added from; an out-of-range index is clamped
src/stores/document.test.ts: a crop ended before goToPage is applied as its own undo step (guards the settleEdits ordering), written with the editor-ui store

## RISKS
Nothing is persisted before phase 5: today Android back at the editor root finishes the activity and the page is lost, and the edge-swipe back gesture is easy to trigger while dragging an item near a screen edge. Mitigated only if backButtonExit: false is accepted (question 5).
QMenu is not registered with Quasar's back handling: with the 'more' menu open, back does not close it (it exits the app if backButtonExit stays at its default).
An open docked drawer puts a non-dismissable entry on Quasar's back stack: back is swallowed while it is open and exits while it is closed, unless backButtonExit is false.
Quasar animates the page container for 120 ms on a drawer toggle, so the Konva stage is resized on every frame; with several 12 to 48 megapixel photos this may stutter on the Chromebook. A CSS override giving a single refit is ready but untested.
Quasar handles only top and bottom insets; the left/right variables come from Capacitor's SystemBars and are 0 on WebView below 140. The side-inset CSS is written from the source code, not observed on a device.
The width thresholds come from a calculated budget (42 px buttons, 9 px separators), not from a rendered toolbar; the planWidth test guards the arithmetic, not the real pixels.
Landscape phones narrower than 760 px get the bottom page bar on a screen about 360 px high; with the keyboard open in landscape almost no page remains visible in any tier.
The four file buttons stay disabled until phases 5 and 6; whether a tooltip shows on a disabled q-btn was not checked.
vue-i18n is built runtime-only: a message with a {token} would not be compiled in production. The design avoids tokens; any later key must too.
Two sibling work items are assumed: PhotoPanel emits 'placed', and the canvas defines what a container resize does once zoom exists. If the panel does not place a single imported photo directly, the phone flow gains two taps compared with phase 2.
The toolbar has up to 18 tab stops and no arrow-key navigation, because arrows belong to the canvas nudge; selecting an item on the canvas still needs a pointer.
Moving the prototype page changes the generated typed-router.d.ts; it must be regenerated before typecheck.
Marking the docked panel as a key owner means Ctrl+Z does not work while the keyboard focus is inside the panel (pointer clicks release the focus, so this only affects keyboard navigation).