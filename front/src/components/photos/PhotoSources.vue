<!--
  Where photos come from: one button per source, and how far the import in
  progress is. The import itself is the library store's: it goes on when
  this component leaves (the dialog closes, the panel gets docked).
-->
<template>
  <div class="photo-sources">
    <q-btn
      v-for="entry in primarySources"
      :key="entry.source.id"
      class="full-width"
      unelevated
      no-caps
      color="primary"
      :icon="entry.icon"
      :label="t(entry.labelKey)"
      :loading="isPicking(entry)"
      :disable="library.busy"
      @click="importFrom(entry)"
    />

    <!-- Where the Google Photos account and its button go (phase 4). -->
    <div class="photo-sources__extra"></div>

    <q-btn
      v-for="entry in otherSources"
      :key="entry.source.id"
      class="full-width"
      flat
      no-caps
      color="grey-8"
      :icon="entry.icon"
      :label="t(entry.labelKey)"
      :loading="isPicking(entry)"
      :disable="library.busy"
      @click="importFrom(entry)"
    />

    <div v-if="reading" class="photo-sources__progress">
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

    <q-btn
      v-if="DEV_TOOLS"
      class="full-width"
      flat
      dense
      no-caps
      color="grey-7"
      icon="build"
      :label="t('editor.dev.prototype')"
      to="/prototype"
      @click="editorUi.closePhotoDialog()"
    />
  </div>
</template>

<script setup lang="ts">
import { useQuasar } from "quasar";
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";

import { DEV_TOOLS } from "@/config/dev-tools";
import { MAX_TRAY_PHOTOS } from "@/editor/constants";
import type { AssetSource } from "@/editor/types";
import { photoSources } from "@/services/photo-sources";
import type { PhotoSourceEntry } from "@/services/photo-sources";
import { useEditorUiStore } from "@/stores/editor-ui";
import { useLibraryStore } from "@/stores/library";
import type { ImportReport } from "@/stores/library";

/**
 * A photo is read in a fraction of a second: with the default two seconds
 * of Quasar, the bar would still be on the way when the import is over.
 */
const PROGRESS_ANIMATION_MS = 200;

const $q = useQuasar();
const { t } = useI18n();
const editorUi = useEditorUiStore();
const library = useLibraryStore();

const sources = photoSources.filter(entry => !entry.devOnly || DEV_TOOLS);
const primarySources = sources.filter(entry => entry.primary);
const otherSources = sources.filter(entry => !entry.primary);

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

/**
 * The button of the source the user is choosing photos at shows it. A panel
 * that was not there when the import started does not know which one it is:
 * the main source then stands for it.
 */
function isPicking(entry: PhotoSourceEntry): boolean {
  if (library.progress?.phase !== "picking") return false;
  return pickedSource.value === null
    ? entry.primary
    : pickedSource.value === entry.source.id;
}

/**
 * One message for the whole import. A count of zero is left out: the
 * plural messages have no form for it.
 */
function notifyReport(report: ImportReport): void {
  // A single photo is on the page: that says it all.
  if (report.cancelled || report.placedItemId !== null) return;
  const parts: string[] = [];
  if (report.added > 0) {
    parts.push(t("photos.import.added", report.added));
  }
  if (report.duplicates > 0) {
    parts.push(t("photos.import.duplicates", report.duplicates));
  }
  if (report.failed > 0) {
    parts.push(t("photos.import.failed", report.failed));
  }
  if (report.skipped > 0) {
    parts.push(
      t("photos.import.skipped", { max: MAX_TRAY_PHOTOS }, report.skipped)
    );
  }
  if (parts.length === 0) return;

  const problems = report.failed + report.skipped;
  $q.notify({
    type:
      problems === 0
        ? report.added > 0
          ? "positive"
          : "info"
        : report.added > 0
          ? "warning"
          : "negative",
    message: parts.join(" · ")
  });
}

async function importFrom(entry: PhotoSourceEntry): Promise<void> {
  if (library.busy) return;
  pickedSource.value = entry.source.id;
  try {
    notifyReport(await library.importFrom(entry.source));
  } catch {
    $q.notify({ type: "negative", message: t("photos.errors.picker") });
  } finally {
    pickedSource.value = null;
  }
}
</script>

<style scoped lang="scss">
.photo-sources {
  display: flex;
  flex: none;
  flex-direction: column;
  gap: 4px;
  padding: 12px 12px 8px;
}

// Nothing in it yet: it takes no room, not even the gap between two rows.
.photo-sources__extra:empty {
  display: none;
}

.photo-sources__progress {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-top: 4px;
}
</style>
