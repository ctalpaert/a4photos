<!--
  Where photos come from: the sources in the order of the device (the main
  one first, as the prominent button), and how far the import in progress
  is, with the way to stop it. The import itself is the library store's: it
  goes on when this component leaves (the dialog closes, the panel gets
  docked).
-->
<template>
  <div ref="root" class="photo-sources">
    <template v-for="entry in sources" :key="entryKey(entry)">
      <GooglePhotosSource
        v-if="isGooglePhotosEntry(entry)"
        :primary="entry.primary"
      />
      <q-btn
        v-else
        class="full-width"
        no-caps
        :unelevated="entry.primary"
        :outline="!entry.primary && !entry.devOnly"
        :flat="entry.devOnly"
        :color="entry.devOnly ? 'grey-8' : 'primary'"
        :icon="entry.icon"
        :label="t(entry.labelKey)"
        :loading="isPicking(entry)"
        :disable="library.busy"
        :aria-busy="isPicking(entry) || undefined"
        @click="importFrom(entry, $event)"
      />
    </template>

    <div v-if="reading" class="photo-sources__progress">
      <div class="photo-sources__progress-bar">
        <q-linear-progress
          :value="reading.total > 0 ? reading.done / reading.total : 0"
          color="primary"
          rounded
          :animation-speed="PROGRESS_ANIMATION_MS"
          :aria-label="readingLabel"
        />
        <div class="text-caption text-grey-7" aria-hidden="true">{{
          readingLabel
        }}</div>
      </div>
      <!--
        Not disabled once pressed: it keeps the focus. Not in the "loading"
        state of Quasar either, which swallows every key pressed on the
        button that has the focus, Tab and Escape included.
      -->
      <q-btn
        class="photo-sources__stop"
        flat
        dense
        no-caps
        color="primary"
        padding="4px 8px"
        :label="t('photos.import.stop')"
        :aria-busy="stopping || undefined"
        @click="stop"
      >
        <q-spinner v-if="stopping" class="q-ml-xs" size="1em" />
      </q-btn>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from "vue";
import { useI18n } from "vue-i18n";

import { useNotify } from "@/composables/use-notify";
import { DEV_TOOLS } from "@/config/dev-tools";
import { MAX_TRAY_PHOTOS } from "@/editor/constants";
import type { AssetSource } from "@/editor/types";
import { isGooglePhotosEntry, photoSourcesFor } from "@/services/photo-sources";
import type {
  GooglePhotosEntry,
  PhotoSourceEntry
} from "@/services/photo-sources";
import { useDeviceStore } from "@/stores/device";
import { useGooglePhotosStore } from "@/stores/google-photos";
import { useLibraryStore } from "@/stores/library";

import GooglePhotosSource from "./GooglePhotosSource.vue";
import { useKeyboardRefocus } from "./keyboard-focus";
import { importNotice } from "./photo-notices";

/**
 * A photo is read in a fraction of a second: with the default two seconds
 * of Quasar, the bar would still be on the way when the import is over.
 */
const PROGRESS_ANIMATION_MS = 200;

const notify = useNotify();
const { t } = useI18n();
const device = useDeviceStore();
const googlePhotos = useGooglePhotosStore();
const library = useLibraryStore();

const root = useTemplateRef<HTMLDivElement>("root");

// Computed: a device slow to say what it is answers after the first render.
const sources = computed(() =>
  photoSourcesFor(device.kind).filter(
    entry => isGooglePhotosEntry(entry) || !entry.devOnly || DEV_TOOLS
  )
);

function entryKey(entry: PhotoSourceEntry | GooglePhotosEntry): string {
  return isGooglePhotosEntry(entry) ? entry.source : entry.source.id;
}

/** The source whose button started the import in progress. */
const pickedSource = ref<AssetSource | null>(null);

const reading = computed(() =>
  library.progress?.phase === "reading" ? library.progress : null
);

const readingLabel = computed(() =>
  reading.value
    ? t("photos.import.progress", {
        done: reading.value.done,
        total: reading.value.total
      })
    : ""
);

/** The user asked to stop the import that is still reading a photo. */
const stopping = ref(false);

watch(reading, now => {
  if (!now) stopping.value = false;
});

const startedFromKeyboard = useKeyboardRefocus(
  () => !library.busy && googlePhotos.phase === "idle"
);

/**
 * The button of the source the user is choosing photos at shows it. Google
 * Photos shows its own visit, which keeps the library busy from end to end.
 * A panel that was not there when the import started does not know which
 * source it is: the device stands for it, the sample photo having nothing
 * to choose.
 */
function isPicking(entry: PhotoSourceEntry): boolean {
  if (library.progress?.phase !== "picking") return false;
  if (googlePhotos.phase !== "idle") return false;
  return pickedSource.value === null
    ? !entry.devOnly
    : pickedSource.value === entry.source.id;
}

async function importFrom(
  entry: PhotoSourceEntry,
  event: Event
): Promise<void> {
  if (library.busy) return;
  // Said before the picker opens, not after photos were chosen for nothing.
  if (library.freeSlots === 0) {
    notify({
      type: "warning",
      message: t("photos.trayFull", { max: MAX_TRAY_PHOTOS })
    });
    return;
  }
  // Read now: an event forgets where it was handled once it has been.
  const pressed = event.currentTarget;
  startedFromKeyboard(event, () =>
    pressed instanceof HTMLElement ? pressed : null
  );
  pickedSource.value = entry.source.id;
  try {
    notify(importNotice(await library.importFrom(entry.source), t));
  } catch {
    notify({ type: "negative", message: t("photos.errors.picker") });
  } finally {
    pickedSource.value = null;
  }
}

/** Works for every source: the photos already in the tray stay. */
function stop(event: Event): void {
  // The button of the first source: this one is gone when the import is.
  startedFromKeyboard(
    event,
    () => root.value?.querySelector<HTMLElement>("button") ?? null
  );
  stopping.value = true;
  library.stopImport();
}
</script>

<style scoped lang="scss">
.photo-sources {
  display: flex;
  flex: none;
  flex-direction: column;
  gap: 8px;
  padding: 12px 12px 8px;
}

.photo-sources__progress {
  display: flex;
  gap: 8px;
  align-items: center;
}

.photo-sources__progress-bar {
  display: flex;
  flex: 1 1 0;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

// Small as it is, it stays easy to press with a finger.
.photo-sources__stop {
  min-height: 40px;
}
</style>
