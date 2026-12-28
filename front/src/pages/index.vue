<!--
  The shell of the editor: the toolbar in the header, the page in the middle
  and the photo panel, docked on the left of a wide window or opened as a
  full-screen dialog on a narrow one.
-->
<template>
  <!--
    The editor is not there until the work of the last run is back: an
    empty page shown meanwhile would look like that work is lost, and what
    would be done to it would be replaced. When the restore is quick, which
    it is with a few photos, the app starts after it and this is never seen.
  -->
  <div
    v-if="!project.ready"
    class="editor-restoring text-grey-8"
    role="status"
    aria-live="polite"
  >
    <q-linear-progress
      class="editor-restoring__bar"
      :value="restoreValue ?? 0"
      :indeterminate="restoreValue === null"
      color="primary"
      rounded
      :animation-speed="200"
      :aria-label="restoreLabel"
    />
    <div class="text-caption">{{ restoreLabel }}</div>
  </div>
  <q-layout
    v-else
    view="hHh LpR fFf"
    class="editor-layout"
    :class="{ 'editor-layout--docked': layout.panelDocked }"
  >
    <q-header bordered class="editor-layout__header bg-white">
      <EditorToolbar />
    </q-header>

    <!--
      Always shown while docked, hence no toggle and no v-model. The desktop
      behaviour is forced: under its own breakpoint the drawer would become
      an overlay opened by a swipe from the edge, which is the dialog's job
      here and would fight the gestures of the page.
    -->
    <q-drawer
      v-if="layout.panelDocked"
      side="left"
      behavior="desktop"
      :model-value="true"
      :width="PHOTO_PANEL_WIDTH_PX"
      bordered
      :aria-label="t('photos.title')"
    >
      <!-- The keys typed in the panel are its own, not the canvas's. -->
      <PhotoPanel class="fit" draggable data-editor-keys="own" />
    </q-drawer>
    <PhotoDialog v-else />

    <q-page-container>
      <router-view />
    </q-page-container>
  </q-layout>

  <ProjectHost />
  <AboutDialog />
</template>

<script setup lang="ts">
import { computed, watchEffect } from "vue";
import { useI18n } from "vue-i18n";

import AboutDialog from "@/components/about/AboutDialog.vue";
import EditorToolbar from "@/components/editor/EditorToolbar.vue";
import ProjectHost from "@/components/editor/ProjectHost.vue";
import PhotoDialog from "@/components/photos/PhotoDialog.vue";
import PhotoPanel from "@/components/photos/PhotoPanel.vue";
import { useEditorLayout } from "@/composables/use-editor-layout";
import { PHOTO_PANEL_WIDTH_PX } from "@/editor/layout";
import { useEditorUiStore } from "@/stores/editor-ui";
import { useProjectStore } from "@/stores/project";

const { t } = useI18n();
const editorUi = useEditorUiStore();
const layout = useEditorLayout();
const project = useProjectStore();

/** From 0 to 1; null while the photos to bring back are not counted yet. */
const restoreValue = computed(() => {
  const progress = project.progress;
  return progress && progress.total > 0 ? progress.done / progress.total : null;
});

const restoreLabel = computed(() => {
  const progress = project.progress;
  return progress && progress.total > 0
    ? t("editor.project.progress.restoringPhotos", {
        done: progress.done,
        total: progress.total
      })
    : t("editor.project.progress.restoring");
});

// The only writer of the flag: the rest of the app reads from the store
// whether the panel is docked, and docking closes a dialog left open.
watchEffect(() => editorUi.setPhotoPanelDocked(layout.value.panelDocked));
</script>

<style scoped lang="scss">
// The colour of the work area, which takes its place: nothing flashes.
.editor-restoring {
  display: flex;
  flex-direction: column;
  gap: 8px;
  align-items: center;
  justify-content: center;
  min-height: 100vh;
  padding: 24px;
  text-align: center;
  background: $grey-3;
}

.editor-restoring__bar {
  width: 240px;
  max-width: 100%;
}

// The bar keeps clear of what is on the sides of a screen held in landscape
// (camera cutout, three-button navigation bar); the header itself runs
// under them. Quasar only handles the top and bottom insets.
.editor-layout__header {
  padding-right: var(--editor-safe-right, 0px);
  padding-left: var(--editor-safe-left, 0px);
}
</style>
