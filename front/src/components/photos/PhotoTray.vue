<!--
  The tray: the imported photos, as tiles. A tap on a tile puts its photo on
  the page; when the panel is docked beside the page a photo can also be
  dragged there.
-->
<template>
  <div class="photo-tray" :class="{ 'photo-tray--docked': draggable }">
    <template v-if="library.photos.length > 0">
      <p class="photo-tray__hint text-caption text-grey-7">{{
        draggable ? t("photos.hint.docked") : t("photos.hint.dialog")
      }}</p>
      <ul class="photo-tray__grid">
        <PhotoTile
          v-for="photo in library.photos"
          :key="photo.asset.id"
          :photo="photo"
          :draggable="draggable"
          :dragged="draggedId === photo.asset.id"
          @press="drag.onPointerDown($event, photo)"
          @place="place(photo)"
          @remove="remove(photo)"
        />
      </ul>
    </template>
    <div v-else class="photo-tray__empty text-grey-7">
      <q-icon name="photo_library" size="48px" color="grey-5" />
      <div class="text-subtitle2">{{ t("photos.empty") }}</div>
      <div class="text-caption">{{ t("photos.emptyHint") }}</div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useQuasar } from "quasar";
import { computed } from "vue";
import { useI18n } from "vue-i18n";

import { photoDrag, usePhotoDrag } from "@/composables/use-photo-drag";
import { useLibraryStore } from "@/stores/library";
import type { TrayPhoto } from "@/stores/library";

import PhotoTile from "./PhotoTile.vue";

const props = defineProps<{
  /** A photo can be dragged from the tray onto the page (docked panel). */
  draggable: boolean;
}>();

const $q = useQuasar();
const { t } = useI18n();
const library = useLibraryStore();

const drag = usePhotoDrag({
  enabled: () => props.draggable,
  onDrop(assetId, client) {
    library.placeAtClient(assetId, client);
  }
});

// On its own, apart from the position of the drag: that one changes with
// every move of the pointer, and the tiles need not be compared each time.
const draggedId = computed(() => photoDrag.value?.assetId ?? null);

function place(photo: TrayPhoto): void {
  // The click that ends a drag: the photo was dropped, or the drag given up.
  if (drag.consumeClick()) return;
  if (library.place(photo.asset.id) === null) {
    $q.notify({ type: "negative", message: t("editor.errors.addPhoto") });
  }
}

function remove(photo: TrayPhoto): void {
  if (library.remove(photo.asset.id)) {
    $q.notify({ message: t("photos.removed"), timeout: 2000 });
  }
}
</script>

<style scoped lang="scss">
.photo-tray {
  flex: 1 1 0;
  min-height: 0;
  overflow-y: auto;
  // The end of the tray does not go on scrolling what is behind a dialog.
  overscroll-behavior: contain;
}

// The docked panel runs down to the edge of the screen, under the system
// navigation bar; a dialog is kept clear of it by Quasar.
.photo-tray--docked {
  padding-bottom: var(--q-safe-area-inset-bottom, 0px);
}

.photo-tray__hint {
  padding: 8px 12px 0;
  margin: 0;
}

.photo-tray__grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(84px, 1fr));
  gap: 6px;
  padding: 8px;
  margin: 0;
  list-style: none;
}

.photo-tray__empty {
  display: flex;
  flex-direction: column;
  gap: 4px;
  align-items: center;
  padding: 32px 16px;
  text-align: center;
}
</style>
