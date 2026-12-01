<!--
  Zoom buttons that float at the bottom-right of the work area. They are the
  way to zoom without a touch screen or a wheel, and the way back to the
  whole page. Where the toolbar is compact (a phone) there is no room for
  them over the page and fingers zoom anyway: only the way back is shown,
  and only while zoomed.

  The buttons do not take the focus from a pointer (mousedown is prevented):
  a text being typed in a zoomed view goes on being typed while the view
  changes, and Enter after a click still goes to the canvas.

  Its parent places it. It reads the view store and the layout of the
  editor, and changes the view only.
-->
<template>
  <div v-if="shown" class="zoom-control text-grey-8">
    <q-btn
      v-if="compact"
      flat
      round
      icon="fit_screen"
      :aria-label="t('editor.zoom.fit')"
      @mousedown.prevent
      @click="view.zoomToFit()"
    >
      <q-tooltip>{{ t("editor.zoom.fit") }}</q-tooltip>
    </q-btn>
    <template v-else>
      <q-btn
        flat
        round
        icon="remove"
        :disable="!view.canZoomOut"
        :aria-label="t('editor.zoom.out')"
        @mousedown.prevent
        @click="view.zoomBy(1 / ZOOM_STEP)"
      >
        <q-tooltip>{{ t("editor.zoom.out") }}</q-tooltip>
      </q-btn>
      <q-btn
        class="zoom-control__level"
        flat
        no-caps
        :label="level"
        :disable="!view.zoomedIn"
        :aria-label="`${t('editor.zoom.fit')} (${level})`"
        @mousedown.prevent
        @click="view.zoomToFit()"
      >
        <q-tooltip>{{ t("editor.zoom.fit") }}</q-tooltip>
      </q-btn>
      <q-btn
        flat
        round
        icon="add"
        :disable="!view.canZoomIn"
        :aria-label="t('editor.zoom.in')"
        @mousedown.prevent
        @click="view.zoomBy(ZOOM_STEP)"
      >
        <q-tooltip>{{ t("editor.zoom.in") }}</q-tooltip>
      </q-btn>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";

import { useEditorLayout } from "@/composables/use-editor-layout";
import { ZOOM_STEP } from "@/editor/canvas/constants";
import { useViewStore } from "@/stores/view";

const { t } = useI18n();
const view = useViewStore();
const layout = useEditorLayout();

const compact = computed(() => layout.value.compactToolbar);

// Nothing before the canvas has said what it shows: there is no zoom to
// tell, and none to change.
const shown = computed(
  () => view.zoomPercent !== null && (!compact.value || view.zoomedIn)
);

const level = computed(() =>
  t("editor.zoom.level", { percent: view.zoomPercent ?? 100 })
);
</script>

<style scoped lang="scss">
.zoom-control {
  display: flex;
  align-items: center;
  padding: 2px 4px;
  background: #fff;
  border-radius: 8px;
  box-shadow: $shadow-2;
}

// A fixed width: the buttons beside it must not move when the percentage
// gains or loses a digit.
.zoom-control__level {
  width: 64px;
  padding: 0;
  font-variant-numeric: tabular-nums;
}
</style>
