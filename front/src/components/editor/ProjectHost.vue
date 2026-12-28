<!--
  What the document as a whole needs of the screen, whichever bar, menu or
  key started the action: the question about unsaved changes, the progress
  of an open, a save, an export or a print with the way to give up, the
  notices of the work brought back when the app starts, the title of the
  window and the keyboard shortcuts. Mounted once, by the shell of the editor.

  The progress of the restore is not here: the shell shows it in the place
  of the editor, which is not there yet.
-->
<template>
  <!--
    Not persistent: Escape and the Android back button close it, which is
    the answer "cancel". A press beside it is not an answer.
  -->
  <q-dialog
    :model-value="editorUi.unsavedPrompt"
    no-backdrop-dismiss
    aria-labelledby="project-unsaved-title"
    aria-describedby="project-unsaved-message"
    @update:model-value="onPromptToggled"
  >
    <q-card class="project-unsaved">
      <q-card-section class="q-pb-sm">
        <div id="project-unsaved-title" class="text-h6">
          {{ t("editor.project.unsaved.title") }}
        </div>
      </q-card-section>
      <q-card-section id="project-unsaved-message" class="q-pt-none">{{
        t("editor.project.unsaved.message", { name: documentName })
      }}</q-card-section>
      <!-- Three buttons do not fit one row of a phone in French: they wrap. -->
      <q-card-actions align="right">
        <q-btn
          flat
          no-caps
          color="grey-8"
          :label="t('editor.project.unsaved.discard')"
          @click="editorUi.answerUnsaved('discard')"
        />
        <q-btn
          flat
          no-caps
          color="primary"
          :label="t('editor.project.unsaved.cancel')"
          @click="editorUi.answerUnsaved('cancel')"
        />
        <!-- The focus is on the choice that loses nothing. -->
        <q-btn
          unelevated
          no-caps
          autofocus
          color="primary"
          :label="t('editor.project.unsaved.save')"
          @click="editorUi.answerUnsaved('save')"
        />
      </q-card-actions>
    </q-card>
  </q-dialog>

  <!--
    An open keeps the editor out of reach: what would be done to the document
    meanwhile is replaced with it. So do an export and a print, which need
    the memory the editor would use, and whose pages are those of the moment
    they started. A save leaves the editor free, and its
    progress out of the way at the bottom: what is written is the document
    as it was when Save was pressed.
  -->
  <q-dialog
    :model-value="progressVisible"
    persistent
    :seamless="nonBlocking"
    :position="nonBlocking ? 'bottom' : 'standard'"
    :no-focus="nonBlocking"
    :no-refocus="nonBlocking"
    :aria-label="progressLabel"
  >
    <q-card
      class="project-progress"
      :class="{ 'project-progress--bottom': nonBlocking }"
    >
      <q-card-section class="project-progress__row">
        <div class="project-progress__bar">
          <q-linear-progress
            :value="progressValue ?? 0"
            :indeterminate="progressValue === null"
            color="primary"
            rounded
            :animation-speed="PROGRESS_ANIMATION_MS"
            :aria-label="progressLabel"
          />
          <div class="text-caption text-grey-7" aria-hidden="true">
            {{ progressLabel }}
          </div>
        </div>
        <!--
          Not disabled once pressed, and not in the "loading" state of
          Quasar: see the Stop button of the photo panel.
        -->
        <q-btn
          class="project-progress__cancel"
          flat
          dense
          no-caps
          color="primary"
          padding="4px 8px"
          :label="t('editor.project.progress.cancel')"
          :aria-busy="cancelling || undefined"
          @click="cancel"
        >
          <q-spinner v-if="cancelling" class="q-ml-xs" size="1em" />
        </q-btn>
      </q-card-section>
      <!--
        For a screen reader: a name that changes (the labels above) is not
        said again, and the caption changes with every page. Only an export
        and a print speak here, a few times: see project-announcements.
      -->
      <div class="project-progress__announce" role="status" aria-live="polite">
        {{ announced }}
      </div>
    </q-card>
  </q-dialog>
</template>

<script setup lang="ts">
import {
  computed,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  watch,
  watchEffect
} from "vue";
import { useI18n } from "vue-i18n";

import { useNotify } from "@/composables/use-notify";
import { useProjectActions } from "@/composables/use-project-actions";
import { projectFiles } from "@/services/project-files";
import { useEditorUiStore } from "@/stores/editor-ui";
import { useProjectStore } from "@/stores/project";
import type { ProjectProgress } from "@/stores/project";

import { announcesProgress } from "./project-announcements";
import type { Announced } from "./project-announcements";
import { autosaveNotice, restoreNotice } from "./project-notices";
import { projectShortcut } from "./project-shortcuts";

/** As the import progress of the photo panel: a step is short. */
const PROGRESS_ANIMATION_MS = 200;
/**
 * A save of a few photos is over in a moment, and says so with its notice:
 * its progress only shows for a save that lasts.
 */
const SAVE_PROGRESS_DELAY_MS = 500;
/**
 * The notice of the work brought back is there before the user looks: the
 * app has only just started.
 */
const RESTORE_NOTICE_MS = 15_000;

const notify = useNotify();
const { t } = useI18n();
const editorUi = useEditorUiStore();
const project = useProjectStore();
const actions = useProjectActions();

// --- Unsaved changes ------------------------------------------------------

const documentName = computed(
  () => project.fileName ?? t("editor.project.untitled")
);

/** The dialog closed by itself: Escape, or the back button of Android. */
function onPromptToggled(open: boolean): void {
  if (!open) editorUi.answerUnsaved("cancel");
}

// --- Progress -------------------------------------------------------------

const progressVisible = ref(false);
/**
 * The last progress there was: the dialog still draws it while it closes,
 * instead of jumping to the look of another activity.
 */
const shown = shallowRef<ProjectProgress | null>(null);
/** The user asked to stop; the store may take a moment, or go to the end. */
const cancelling = ref(false);
let showTimer: ReturnType<typeof setTimeout> | null = null;
/** What a screen reader is told of an export or a print; empty otherwise. */
const announced = ref("");
let lastAnnounced: Announced | null = null;

function clearShowTimer(): void {
  if (showTimer !== null) clearTimeout(showTimer);
  showTimer = null;
}

watch(
  () => project.progress,
  progress => {
    if (!progress || progress.activity === "restoring") {
      clearShowTimer();
      progressVisible.value = false;
      cancelling.value = false;
      announced.value = "";
      lastAnnounced = null;
      return;
    }
    shown.value = progress;
    if (!isOutput(progress)) {
      announced.value = "";
      lastAnnounced = null;
    } else if (announcesProgress(lastAnnounced, progress, Date.now())) {
      announced.value = labelOf(progress);
      lastAnnounced = {
        done: progress.done,
        total: progress.total,
        at: Date.now()
      };
    }
    if (progress.activity !== "saving") {
      clearShowTimer();
      progressVisible.value = true;
    } else if (!progressVisible.value && showTimer === null) {
      showTimer = setTimeout(() => {
        showTimer = null;
        progressVisible.value = true;
      }, SAVE_PROGRESS_DELAY_MS);
    }
  },
  { immediate: true }
);

const nonBlocking = computed(() => shown.value?.activity === "saving");

function isOutput(progress: ProjectProgress): boolean {
  return progress.activity === "exporting" || progress.activity === "printing";
}

/** From 0 to 1; null while how much there is to do is not known. */
const progressValue = computed(() => {
  const progress = shown.value;
  if (!progress || progress.total <= 0) return null;
  // `done` is the page being prepared, not one that is ready: the bar must
  // not be full while the last page is still on its way.
  return isOutput(progress)
    ? Math.max(progress.done - 1, 0) / progress.total
    : progress.done / progress.total;
});

function labelOf(progress: ProjectProgress): string {
  if (progress.activity === "saving") {
    return t("editor.project.progress.saving", { percent: progress.done });
  }
  if (isOutput(progress)) {
    if (progress.total > 0) {
      return t("editor.project.progress.preparingPage", {
        page: progress.done,
        total: progress.total
      });
    }
    // The file dialog is open, or the file is being finished.
    return progress.activity === "exporting"
      ? t("editor.project.progress.exportStarting")
      : t("editor.project.progress.printStarting");
  }
  return progress.total > 0
    ? t("editor.project.progress.openingPhotos", {
        done: progress.done,
        total: progress.total
      })
    : t("editor.project.progress.opening");
}

const progressLabel = computed(() => (shown.value ? labelOf(shown.value) : ""));

function cancel(): void {
  cancelling.value = true;
  project.cancel();
}

// --- Notices --------------------------------------------------------------

// Both may be known before this component is there: the app starts once
// the work of the last run is back, when that is quick.
/**
 * Nothing else tells that the work is unprotected: the notice stays until
 * the user closes it, or until the document is in a file. Its button closes
 * it, as every button of a notice does: it is shown again when the save did
 * not reach a file (given up, refused, or another action was in progress).
 */
function tellAutosaveFailed(): void {
  notify(autosaveNotice(project.autosaveFailure, project.storedWorkUnread, t), {
    timeout: 0,
    actions: [
      {
        label: t("editor.toolbar.save"),
        handler: () =>
          void actions.save().then(saved => {
            if (!saved) tellAutosaveFailed();
          })
      }
    ]
  });
}
// The failure is set once and never cleared: said once by itself.
watch(() => project.autosaveFailure, tellAutosaveFailed, { immediate: true });
watch(
  () => project.restored,
  result => {
    if (result) {
      notify(restoreNotice(result, project.autosaveFailure !== null, t), {
        timeout: RESTORE_NOTICE_MS
      });
    }
  },
  { immediate: true }
);

// --- Documents sent by another app ----------------------------------------

// A document opened from Files, Drive or a mail. It may come while the work
// of the last run is still being restored (the app was started for it), or
// during a save or an import: it waits for its turn, then is opened like
// one chosen with "Open", the question about unsaved changes included.
const incomingWaiting = ref(false);
projectFiles.onIncoming?.(() => {
  incomingWaiting.value = true;
});
watch(
  () => incomingWaiting.value && project.canReplace && !editorUi.unsavedPrompt,
  ready => {
    if (!ready) return;
    incomingWaiting.value = false;
    void actions.openIncoming();
  }
);

// --- Window title ---------------------------------------------------------

// The one place the name of the file is always shown: it costs no room in
// the bar of a phone, and is what the task switcher of a desktop lists.
watchEffect(() => {
  const app = t("app.name");
  document.title =
    project.fileName === null ? app : `${project.fileName} – ${app}`;
});

// --- Keyboard -------------------------------------------------------------

/**
 * Ctrl or Cmd with S saves, with O opens, with P prints. They also work
 * while a text is being typed: a save or a print applies what is being
 * edited first. The key is always taken from the browser, whose own "save
 * page", "open file" or print of the editor page would come up when the
 * app has nothing to do with it (busy, a question open). So are the other
 * ways a browser has to print the page (see projectShortcut).
 */
function onKeyDown(event: KeyboardEvent): void {
  const shortcut = projectShortcut(event);
  if (shortcut === null) return;
  event.preventDefault();
  if (!shortcut.run) return;
  const { key } = shortcut;
  // A key held down, a question waiting for its answer, the About dialog
  // over the document, or an open, a save, an export or a print on its way:
  // nothing more to start.
  if (
    event.repeat ||
    editorUi.unsavedPrompt ||
    editorUi.aboutDialogOpen ||
    project.busy
  ) {
    return;
  }
  // Called from the key press itself: see useProjectActions.
  if (key === "s") void actions.save();
  else if (key === "o") void actions.open();
  else void actions.print();
}

onMounted(() => {
  // Capture phase: before a field or a menu that has the focus.
  window.addEventListener("keydown", onKeyDown, true);
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", onKeyDown, true);
  clearShowTimer();
});
</script>

<style scoped lang="scss">
.project-unsaved {
  width: 420px;
  max-width: 100%;
}

.project-progress {
  width: 360px;
  max-width: 100%;
}

// At the bottom of the screen, which in the Android app runs under the
// system navigation bar.
.project-progress--bottom {
  padding-bottom: var(--q-safe-area-inset-bottom, 0px);
}

// The look of the import progress of the photo panel.
.project-progress__row {
  display: flex;
  gap: 8px;
  align-items: center;
}

.project-progress__bar {
  display: flex;
  flex: 1 1 0;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

// Small as it is, it stays easy to press with a finger.
.project-progress__cancel {
  min-height: 40px;
}

// Said, not shown: the caption of the bar is what is seen.
.project-progress__announce {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
</style>
