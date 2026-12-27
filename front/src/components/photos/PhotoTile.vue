<!--
  One photo of the tray. The photo is a button: a tap puts it on the page. In
  its corner, how many times the pages show it or, for a photo that is on no
  page, the cross that takes it out of the tray.
-->
<template>
  <li class="photo-tile" :class="{ 'photo-tile--dragged': dragged }">
    <button
      type="button"
      class="photo-tile__photo"
      :class="{ 'photo-tile__photo--swipeable': draggable && TRAY_TOUCH_DRAG }"
      :aria-label="placeLabel"
      :title="usedLabel"
      @pointerdown="emit('press', $event)"
      @click="emit('place')"
    >
      <img
        :src="photo.thumbnailUrl"
        alt=""
        loading="lazy"
        decoding="async"
        draggable="false"
      />
    </button>
    <!-- Said by the title of the photo button. -->
    <span v-if="photo.usage > 0" class="photo-tile__usage" aria-hidden="true">{{
      photo.usage
    }}</span>
    <button
      v-else
      type="button"
      class="photo-tile__remove"
      :aria-label="removeLabel"
      :title="removeLabel"
      @click="emit('remove')"
    >
      <q-icon name="close" size="16px" />
    </button>
  </li>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";

import { TRAY_TOUCH_DRAG } from "@/editor/constants";
import type { TrayPhoto } from "@/stores/library";

const props = defineProps<{
  photo: TrayPhoto;
  /** The photo can be dragged onto the page. */
  draggable: boolean;
  /** The photo is being dragged: it shows under the pointer. */
  dragged: boolean;
}>();

const emit = defineEmits<{
  /** The photo was tapped, or activated with the keyboard. */
  place: [];
  remove: [];
  /** A pointer pressed the photo: the start of a tap or of a drag. */
  press: [event: PointerEvent];
}>();

const { t } = useI18n();

const usedLabel = computed(() =>
  props.photo.usage > 0 ? t("photos.tile.used", props.photo.usage) : undefined
);

// A photo can come without a name; a label with a hole in it says nothing.
const name = computed(() => props.photo.asset.name.trim());

const placeLabel = computed(() =>
  name.value === ""
    ? t("photos.tile.placeUnnamed")
    : t("photos.tile.place", { name: name.value })
);

const removeLabel = computed(() =>
  name.value === ""
    ? t("photos.tile.removeUnnamed")
    : t("photos.tile.remove", { name: name.value })
);
</script>

<style scoped lang="scss">
.photo-tile {
  position: relative;
  aspect-ratio: 1;
}

.photo-tile--dragged {
  opacity: 0.4;
}

.photo-tile__photo {
  display: block;
  width: 100%;
  height: 100%;
  padding: 0;
  overflow: hidden;
  cursor: pointer;
  user-select: none;
  background: $grey-3;
  border: 0;
  border-radius: 4px;
  // No system menu for the image under a finger held down.
  -webkit-touch-callout: none;

  &:focus-visible {
    outline: 2px solid $primary;
    outline-offset: 2px;
  }

  > img {
    display: block;
    width: 100%;
    height: 100%;
    // The button is what is pressed and dragged, never the image, which the
    // browser would drag as a file.
    pointer-events: none;
    object-fit: cover;
  }
}

// A finger scrolls the tray up and down as usual; a move sideways is not
// taken by the browser and can drag the photo towards the page.
.photo-tile__photo--swipeable {
  touch-action: pan-y;
}

.photo-tile__usage {
  position: absolute;
  top: 4px;
  right: 4px;
  min-width: 20px;
  padding: 0 6px;
  font-size: 12px;
  font-weight: 500;
  line-height: 20px;
  color: #fff;
  text-align: center;
  // A tap on the count is a tap on the photo.
  pointer-events: none;
  background: $primary;
  border-radius: 10px;
}

// The cross is small; what takes the tap is larger, and stays in the corner
// so that the rest of the photo still places it.
.photo-tile__remove {
  position: absolute;
  top: 0;
  right: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  padding: 0;
  color: #fff;
  cursor: pointer;
  background: none;
  border: 0;

  > .q-icon {
    width: 24px;
    height: 24px;
    background: rgba(0, 0, 0, 0.6);
    border-radius: 50%;
  }

  &:focus-visible {
    outline: none;

    > .q-icon {
      outline: 2px solid $primary;
      outline-offset: 1px;
    }
  }
}

// With a mouse the cross waits for the pointer or the keyboard focus, so
// that the tray shows the photos and nothing else.
@media (hover: hover) {
  .photo-tile__remove {
    opacity: 0;
  }

  .photo-tile:hover .photo-tile__remove,
  .photo-tile__remove:focus-visible {
    opacity: 1;
  }
}

// A screen that can also be touched (a Chromebook) has no hover to wait for:
// a hidden cross would take out the photo a finger meant to place.
@media (any-pointer: coarse) {
  .photo-tile__remove {
    opacity: 1;
  }
}
</style>
