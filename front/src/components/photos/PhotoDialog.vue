<!--
  The photo panel on a window too narrow to dock it: a full-screen dialog,
  opened by the Photos button of the toolbar. Placing a photo closes it (the
  library store does), and so do its cross, Escape and the Android back
  button, which is why it must never be persistent or seamless.

  It stays open while the user is away in the system picker or in Google
  Photos: it is where the app says what it waits for, with the way to give
  up, and where several photos picked show up. Closed meanwhile, it stops
  nothing: the import is the stores', the Photos button of the toolbar
  shows that it goes on, and the photos picked arrive all the same.
-->
<template>
  <!--
    no-refocus: the focus must not go back to the Photos button, where Enter
    would open the dialog again instead of reaching the canvas.
  -->
  <q-dialog
    v-model="editorUi.photoDialogOpen"
    class="photo-dialog"
    maximized
    no-refocus
    transition-show="slide-up"
    transition-hide="slide-down"
    aria-labelledby="photo-dialog-title"
  >
    <q-card class="photo-dialog__card column no-wrap">
      <q-toolbar class="text-grey-8">
        <q-toolbar-title id="photo-dialog-title">{{
          t("photos.title")
        }}</q-toolbar-title>
        <q-btn
          flat
          round
          icon="close"
          :aria-label="t('photos.close')"
          @click="editorUi.closePhotoDialog()"
        >
          <q-tooltip>{{ t("photos.close") }}</q-tooltip>
        </q-btn>
      </q-toolbar>
      <q-separator />
      <PhotoPanel class="col" :draggable="false" />
    </q-card>
  </q-dialog>
</template>

<script setup lang="ts">
import { useI18n } from "vue-i18n";

import PhotoPanel from "@/components/photos/PhotoPanel.vue";
import { useEditorUiStore } from "@/stores/editor-ui";

const { t } = useI18n();
const editorUi = useEditorUiStore();
</script>

<style scoped lang="scss">
// In landscape the camera cutout and a three-button navigation bar are on
// the sides of the screen. The top and bottom ones are left out by Quasar.
.photo-dialog__card {
  padding-right: var(--editor-safe-right, 0px);
  padding-left: var(--editor-safe-left, 0px);
}
</style>
