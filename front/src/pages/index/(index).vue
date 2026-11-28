<template>
  <q-page
    class="editor-page"
    :class="{ 'editor-page--narrow': narrow }"
    :style-fn="pageStyle"
  >
    <div class="editor-page__canvas">
      <EditorCanvas :page-align="narrow ? 'top' : 'centre'" />
    </div>
    <TextFormatBar
      class="editor-page__format-bar"
      :class="{
        'editor-page__format-bar--bottom': !narrow && barEdge === 'bottom'
      }"
      :docked="narrow"
    />
  </q-page>
</template>

<script setup lang="ts">
import { useQuasar } from "quasar";
import { computed, ref, watch } from "vue";

import EditorCanvas from "@/components/editor/EditorCanvas.vue";
import TextFormatBar from "@/components/editor/TextFormatBar.vue";
import { barEdgeAwayFrom } from "@/editor/canvas/placement";
import type { BarEdge } from "@/editor/canvas/placement";
import { pageSize } from "@/editor/geometry";
import { useDocumentStore } from "@/stores/document";
import { useEditorUiStore } from "@/stores/editor-ui";

const $q = useQuasar();
const documentStore = useDocumentStore();
const editorUi = useEditorUiStore();

/**
 * A phone held upright: there is no room beside the page for the format bar
 * of a text, which would cover the page, and the text being typed with it.
 * The bar then takes a row under the canvas instead.
 */
const narrow = computed(() => $q.screen.lt.sm);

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

/**
 * Quasar only gives a page a minimum height: the canvas needs a definite one
 * to fit the A4 page in the space left under the header, without page scroll.
 *
 * In the Android app the web view also lies under the system navigation bar:
 * that strip is left out, or the bottom of the A4 page would be drawn under
 * the bar. The variable only exists in the app, hence its fallback.
 */
function pageStyle(offset: number, height: number): { height: string } {
  return {
    height: `calc(${height - offset}px - var(--q-safe-area-inset-bottom, 0px))`
  };
}
</script>

<style scoped lang="scss">
.editor-page {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: $grey-3;
}

.editor-page__canvas {
  position: relative;
  display: flex;
  flex: 1 1 0;
  flex-direction: column;
  min-height: 0;

  // The canvas fills the work area whatever sizing its root element declares.
  > * {
    flex: 1 1 0;
    min-width: 0;
    min-height: 0;
  }
}

// Floats over the work area instead of taking a row of the layout: resizing
// the canvas when a text is selected would move the page under the pointer,
// in the middle of a drag or between the two clicks of a double-click.
.editor-page__format-bar {
  position: absolute;
  top: 8px;
  left: 8px;
  z-index: 1;
  max-width: calc(100% - 16px);
}

.editor-page__format-bar--bottom {
  top: auto;
  bottom: 8px;
}

// On a narrow screen the row is the lesser evil, and the page is aligned to
// the top of the canvas: the row then takes free space under the page, which
// does not move, as long as that space is as high as the row.
.editor-page--narrow .editor-page__format-bar {
  // Still positioned: above the canvas next to it, for its shadow to show.
  position: relative;
  top: auto;
  left: auto;
  flex: none;
  max-width: none;
}
</style>
