<!--
  The photo that follows the pointer while it is dragged from the tray to the
  page. In the body: the tray clips what it contains, and the photo must show
  over the page.
-->
<template>
  <Teleport to="body">
    <div
      v-if="photoDrag"
      class="photo-drag-ghost"
      :class="{ 'photo-drag-ghost--droppable': photoDrag.overCanvas }"
      :style="{
        transform: `translate(${photoDrag.x}px, ${photoDrag.y}px)`
      }"
      aria-hidden="true"
    >
      <img :src="photoDrag.thumbnailUrl" alt="" draggable="false" />
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { photoDrag } from "@/composables/use-photo-drag";
</script>

<style scoped lang="scss">
.photo-drag-ghost {
  position: fixed;
  top: 0;
  left: 0;
  // Above a dialog and a menu, below the tooltips and the notifications.
  z-index: 7000;
  // It shows where the photo is and is never what the pointer is over.
  pointer-events: none;
  opacity: 0.5;

  > img {
    display: block;
    max-width: 96px;
    max-height: 96px;
    border-radius: 4px;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.35);
    // Centred on the pointer.
    transform: translate(-50%, -50%);
  }
}

.photo-drag-ghost--droppable {
  opacity: 0.9;
}
</style>

<style lang="scss">
// Set by use-photo-drag for the time of a drag. Every element, or the cursor
// of whatever lies under the pointer would show through.
body.photo-dragging {
  user-select: none;

  &,
  * {
    cursor: grabbing !important;
  }
}
</style>
