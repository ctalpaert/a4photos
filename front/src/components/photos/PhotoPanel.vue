<!--
  The photo panel: the sources photos are imported from, and the tray of the
  imported photos. Shown docked beside the page or in a full-screen dialog.

  A single root element: the shell sets attributes on it.
-->
<template>
  <div
    class="photo-panel"
    :class="{ 'photo-panel--docked': draggable }"
    @click="releasePointerFocus"
  >
    <PhotoSources />
    <q-separator />
    <PhotoTray :draggable="draggable" />
    <PhotoDragGhost v-if="draggable" />
  </div>
</template>

<script setup lang="ts">
import { releasePointerFocus } from "@/editor/focus";

import PhotoDragGhost from "./PhotoDragGhost.vue";
import PhotoSources from "./PhotoSources.vue";
import PhotoTray from "./PhotoTray.vue";

defineProps<{
  /** A photo can be dragged from the tray onto the page (docked panel). */
  draggable: boolean;
}>();
</script>

<style scoped lang="scss">
.photo-panel {
  display: flex;
  flex-direction: column;
  // The tray scrolls, not the panel...
  min-height: 0;
  // ...unless the window is too low for the sources and a row of photos (a
  // phone held in landscape while Google Photos is waited for): the tray
  // then keeps its least height and the whole panel scrolls.
  overflow-y: auto;
  overscroll-behavior: contain;
  background: #fff;
}

// Docked, the panel lies along the left edge of the screen, where a phone or
// a tablet held in landscape has its camera cutout or its navigation bar.
.photo-panel--docked {
  padding-left: var(--editor-safe-left, 0px);
}
</style>
