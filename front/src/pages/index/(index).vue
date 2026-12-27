<template>
  <q-page
    class="editor-page"
    :class="{ 'editor-page--bottom-bar': bottomBar !== null }"
    :style-fn="pageStyle"
  >
    <div class="editor-page__work" :style="floatingStyle">
      <EditorCanvas
        :page-align="layout.compactToolbar ? 'top' : 'centre'"
        :covered-edges="coveredEdges"
        :bottom-reserve="ZOOM_CONTROL_RESERVE_PX"
      />
      <!-- HTML over the canvas, never drawn in it: it cannot reach an
           export. Only its button takes presses. -->
      <div v-if="showEmptyHint" class="editor-page__empty">
        <div class="editor-page__empty-content">
          <div class="text-subtitle1 text-grey-8">{{
            t("editor.empty.title")
          }}</div>
          <div class="text-body2 text-grey-8">{{
            layout.panelDocked
              ? t("editor.empty.hintDocked")
              : t("editor.empty.hint")
          }}</div>
          <q-btn
            v-if="!layout.panelDocked"
            class="editor-page__empty-action"
            unelevated
            no-caps
            color="primary"
            icon="photo_library"
            :label="t('editor.empty.action')"
            @click="editorUi.openPhotoDialog()"
          />
        </div>
      </div>
      <div class="editor-page__floating">
        <!-- The bar is only there for a text: the element around it always
             is, and tells how much of the canvas the bar covers. -->
        <div
          v-if="!layout.compactToolbar"
          ref="formatBarSlot"
          class="editor-page__format-bar"
          :class="{ 'editor-page__format-bar--bottom': barEdge === 'bottom' }"
        >
          <TextFormatBar />
        </div>
        <div class="editor-page__zoom"><ZoomControl /></div>
      </div>
    </div>

    <!-- One bar at most under the page: they replace each other. -->
    <div v-if="bottomBar !== null" class="editor-page__bottom">
      <TextFormatBar
        v-if="bottomBar === 'format'"
        class="editor-page__docked-bar"
        docked
      />
      <PageNavigator v-else spread />
    </div>
  </q-page>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useTemplateRef, watch } from "vue";
import { useI18n } from "vue-i18n";

import EditorCanvas from "@/components/editor/EditorCanvas.vue";
import PageNavigator from "@/components/editor/PageNavigator.vue";
import TextFormatBar from "@/components/editor/TextFormatBar.vue";
import ZoomControl from "@/components/editor/ZoomControl.vue";
import { useEditorLayout } from "@/composables/use-editor-layout";
import { barEdgeAwayFrom } from "@/editor/canvas/placement";
import type { BarEdge } from "@/editor/canvas/placement";
import { pageSize } from "@/editor/geometry";
import { FLOATING_INSET_PX, ZOOM_CONTROL_RESERVE_PX } from "@/editor/layout";
import { toolbarPlan } from "@/editor/toolbar";
import { useDocumentStore } from "@/stores/document";
import { useEditorUiStore } from "@/stores/editor-ui";
import { useLibraryStore } from "@/stores/library";

const { t } = useI18n();
const documentStore = useDocumentStore();
const editorUi = useEditorUiStore();
const library = useLibraryStore();
const layout = useEditorLayout();

/**
 * How to start, told on a document that has nothing yet. Under 1024 px the
 * photo panel is a dialog that never opens by itself: without this a
 * newcomer sees a white page under a row of icons. Not while the library is
 * busy: a document being opened, or photos on their way, end it anyway.
 */
const showEmptyHint = computed(
  () => documentStore.isEmpty && library.photos.length === 0 && !library.busy
);

/**
 * The bar under the page, if any.
 *
 * On a phone held upright there is no room beside the page for the format
 * bar of a text, which would cover the page, and the text being typed with
 * it: the bar takes a row under the canvas instead. It takes the place of
 * the page bar rather than a second row, which would cost the page as much
 * again once the keyboard is open, for buttons nobody uses while typing.
 */
const bottomBar = computed<"format" | "pages" | null>(() => {
  if (toolbarPlan(layout.value).pageNavPlace === "header") return null;
  return layout.value.compactToolbar &&
    documentStore.selectedItem?.type === "text"
    ? "format"
    : "pages";
});

/**
 * Edge of the work area the floating format bar is on: the one away from
 * the text it formats, which it would cover (a title at the top of a page
 * that fills the height lies right under a bar at the top).
 *
 * Chosen when a text is selected and when its editing starts or ends, never
 * while its position changes: the bar must not jump during a drag.
 */
const barEdge = ref<BarEdge>("top");

watch(
  [() => documentStore.selectedId, () => editorUi.editingTextId],
  () => {
    const item = documentStore.selectedItem;
    if (item?.type !== "text") return;
    barEdge.value = barEdgeAwayFrom(
      item,
      pageSize(documentStore.currentPage.orientation)
    );
  },
  { immediate: true }
);

/** The gap around the floating controls, for the style that lays them out. */
const floatingStyle = { "--editor-floating-inset": `${FLOATING_INSET_PX}px` };

const formatBarSlot = useTemplateRef<HTMLDivElement>("formatBarSlot");
/** Height of the floating format bar as it is laid out; 0 without one. */
const formatBarHeight = ref(0);

// Measured, not worked out: the bar is one row or two, by the width it gets
// on the edge it is on and by the orientation of the window.
const formatBarObserver = new ResizeObserver(() => {
  formatBarHeight.value = formatBarSlot.value?.offsetHeight ?? 0;
});

watch(
  formatBarSlot,
  (element, _previous, onCleanup) => {
    if (!element) {
      formatBarHeight.value = 0;
      return;
    }
    formatBarObserver.observe(element);
    onCleanup(() => formatBarObserver.unobserve(element));
  },
  { immediate: true }
);

onBeforeUnmount(() => formatBarObserver.disconnect());

/**
 * What the floating controls cover of the top and of the bottom of the
 * canvas while the view is zoomed, which is when the canvas asks: the zoom
 * buttons are then shown at every width.
 */
const coveredEdges = computed(() => {
  const bar =
    formatBarHeight.value > 0 ? formatBarHeight.value + FLOATING_INSET_PX : 0;
  return {
    top: barEdge.value === "top" ? bar : 0,
    bottom: Math.max(
      barEdge.value === "bottom" ? bar : 0,
      ZOOM_CONTROL_RESERVE_PX
    )
  };
});

/**
 * Quasar only gives a page a minimum height: the canvas needs a definite one
 * to fit the A4 page in the space left under the header, without page scroll.
 */
function pageStyle(offset: number, height: number): { height: string } {
  return { height: `${height - offset}px` };
}
</script>

<style scoped lang="scss">
.editor-page {
  display: flex;
  flex-direction: column;
  // In the Android app the web view also lies under the system navigation
  // bar: that strip is left out, or the bottom of the A4 page would be drawn
  // under the bar. It keeps the colour of the work area.
  padding-bottom: var(--q-safe-area-inset-bottom, 0px);
  overflow: hidden;
  background: $grey-3;
}

// The bar under the page then runs down to the edge of the screen, white
// under the navigation bar, and leaves the strip out itself.
.editor-page--bottom-bar {
  padding-bottom: 0;
}

.editor-page__work {
  position: relative;
  display: flex;
  flex: 1 1 0;
  flex-direction: column;
  min-height: 0;
  // What a screen held in landscape has on its sides (camera cutout,
  // three-button navigation bar) would hide a zoomed page.
  padding-right: var(--editor-safe-right, 0px);
  padding-left: var(--editor-safe-left, 0px);

  // The canvas fills the work area whatever sizing its root element declares.
  > * {
    flex: 1 1 0;
    min-width: 0;
    min-height: 0;
  }
}

// The words of an empty document, in the middle of the work area. Laid over
// the canvas, out of the flow: the canvas keeps its size, and every press
// beside the button.
.editor-page__empty {
  position: absolute;
  inset: 0;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  text-align: center;
  pointer-events: none;
}

.editor-page__empty-content {
  display: flex;
  flex-direction: column;
  gap: 8px;
  align-items: center;
  max-width: 280px;
}

.editor-page__empty-action {
  margin-top: 8px;
  pointer-events: auto;
}

// What floats over the canvas instead of taking a row of the layout: resizing
// the canvas when a text is selected would move the page under the pointer,
// in the middle of a drag or between the two clicks of a double-click.
//
// One grid cell over the whole work area, split in two columns: the zoom
// buttons take the width they need on the right, and a format bar on the
// bottom edge gets what is left, so that neither covers the other.
.editor-page__floating {
  position: absolute;
  top: var(--editor-floating-inset);
  right: calc(var(--editor-floating-inset) + var(--editor-safe-right, 0px));
  bottom: var(--editor-floating-inset);
  left: calc(var(--editor-floating-inset) + var(--editor-safe-left, 0px));
  z-index: 1;
  display: grid;
  grid-template-rows: minmax(0, 1fr);
  grid-template-columns: minmax(0, 1fr) auto;
  column-gap: 8px;
  // The canvas under it keeps every press that is not on a control.
  pointer-events: none;

  > * {
    pointer-events: auto;
  }
}

.editor-page__format-bar {
  grid-row: 1;
  // On the top edge nothing is beside the bar: it may span both columns.
  grid-column: 1 / -1;
  align-self: start;
  justify-self: start;
  max-width: 100%;
}

.editor-page__format-bar--bottom {
  grid-column: 1;
  align-self: end;
}

.editor-page__zoom {
  grid-row: 1;
  grid-column: 2;
  align-self: end;
}

// On a narrow screen a row is the lesser evil, and the page is aligned to
// the top of the canvas: the row then takes free space under the page, which
// does not move, as long as that space is as high as the row.
.editor-page__bottom {
  // Positioned: above the canvas next to it, for its shadow to show.
  position: relative;
  z-index: 1;
  flex: none;
  padding-right: var(--editor-safe-right, 0px);
  padding-bottom: var(--q-safe-area-inset-bottom, 0px);
  padding-left: var(--editor-safe-left, 0px);
  background: #fff;
  box-shadow: $shadow-up-2;

  // The row draws the edge for whichever bar it holds, over its full width.
  > .editor-page__docked-bar {
    box-shadow: none;
  }
}
</style>
