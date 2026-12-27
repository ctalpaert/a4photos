<!--
  Google Photos among the photo sources: the button that opens Google's
  picker, what the app waits for meanwhile, the limit of that picker the user
  has to know about, and the connection with its way out.

  The button is text alone, with the full name of the product and a verb:
  Google's rules for the Photos APIs allow its icon in full colour on white
  only, which a button in the colour of the app is not.

  The visit is the Google Photos store's: it goes on when this component
  leaves (the dialog closes), and is found as it is when it comes back.

  The buttons that work show a spinner of their own and not the "loading"
  state of Quasar. They keep the focus of a keyboard user while they work,
  and a loading button swallows every key pressed on it: Tab could not
  reach "cancel", and Escape could not close the dialog, for as long as the
  visit lasts. Pressed again meanwhile, they do nothing: the store sees to
  it.
-->
<template>
  <div class="google-photos">
    <q-btn
      ref="button"
      class="full-width"
      no-caps
      color="primary"
      :unelevated="primary"
      :outline="!primary"
      :label="t('photos.sources.google')"
      :disable="!visiting && busy"
      :aria-busy="visiting || undefined"
      :aria-describedby="helpId"
      @click="add"
    >
      <q-spinner v-if="visiting" class="q-ml-sm" size="1em" />
    </q-btn>

    <!--
      Always there, and filled when the wait starts: a status that comes
      with its text already in is not announced by every screen reader.
    -->
    <div role="status">
      <div v-if="waiting" class="google-photos__wait">
        <div class="google-photos__wait-text text-body2">{{
          t("photos.google.waiting")
        }}</div>
        <q-btn
          class="google-photos__cancel"
          flat
          dense
          no-caps
          color="primary"
          padding="4px 8px"
          :label="t('photos.google.cancel')"
          @click="cancel"
        />
      </div>
    </div>

    <!--
      Always shown, not behind an "info" button: the user needs it while in
      Google's picker, looking for a photo that is not there, and can only
      have read it before.
    -->
    <p :id="helpId" class="google-photos__help text-caption text-grey-7">{{
      t("photos.google.help")
    }}</p>
    <!-- What the app gets from Google, said before the user connects. -->
    <p class="google-photos__privacy text-caption text-grey-7">{{
      t("photos.google.privacy")
    }}</p>

    <div
      v-if="googlePhotos.connected"
      class="google-photos__account text-caption text-grey-7"
    >
      <span class="google-photos__connected">
        <q-icon name="check_circle" color="positive" size="16px" />
        {{ t("photos.google.connected") }}
      </span>
      <!-- Not disabled while it works: it keeps the focus. -->
      <q-btn
        class="google-photos__disconnect"
        flat
        dense
        no-caps
        color="primary"
        size="12px"
        :label="t('photos.google.disconnect')"
        :disable="busy && !disconnecting"
        :aria-busy="disconnecting || undefined"
        @click="disconnect"
      >
        <q-spinner v-if="disconnecting" class="q-ml-xs" size="1em" />
      </q-btn>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { QBtn } from "quasar";
import { computed, onMounted, useId, useTemplateRef } from "vue";
import { useI18n } from "vue-i18n";

import { useNotify } from "@/composables/use-notify";
import { useGooglePhotosStore } from "@/stores/google-photos";
import type { GooglePhotosResult } from "@/stores/google-photos";
import { useLibraryStore } from "@/stores/library";

import { restoreKeyboardFocus, useKeyboardRefocus } from "./keyboard-focus";
import { googleDisconnectNotice, googlePhotosNotice } from "./photo-notices";

defineProps<{
  /** The main way to add photos on this device: the prominent button. */
  primary: boolean;
}>();

const notify = useNotify();
const { t } = useI18n();
const googlePhotos = useGooglePhotosStore();
const library = useLibraryStore();

const helpId = useId();
const button = useTemplateRef<QBtn>("button");

const waiting = computed(() => googlePhotos.phase === "waiting");

/**
 * The user is on the way to Google Photos, there, or just back: the button
 * shows it, as the button of the device does while its picker is open. Once
 * the photos are read one by one, the progress bar takes over.
 */
const visiting = computed(() => {
  switch (googlePhotos.phase) {
    case "connecting":
    case "opening":
    case "waiting":
      return true;
    case "importing":
      return library.progress?.phase !== "reading";
    default:
      return false;
  }
});

const disconnecting = computed(() => googlePhotos.phase === "disconnecting");

const busy = computed(() => library.busy || googlePhotos.phase !== "idle");

const startedFromKeyboard = useKeyboardRefocus(() => !busy.value);

function buttonElement(): HTMLElement | null {
  const element: unknown = button.value?.$el;
  return element instanceof HTMLElement ? element : null;
}

/** Long enough for the Reconnect button to be found and pressed. */
const RECONNECT_NOTICE_MS = 15_000;

/**
 * Tells how a visit to Google Photos ended. The answer may come when this
 * component is gone, the dialog having been closed meanwhile: it is told
 * all the same, and so is the one of the visit its button starts.
 */
function tell(result: GooglePhotosResult): void {
  const notice = googlePhotosNotice(result, t);
  if (notice?.action !== "reconnect") {
    notify(notice);
    return;
  }
  notify(notice, {
    timeout: RECONNECT_NOTICE_MS,
    actions: [
      {
        label: t("photos.google.reconnect"),
        // Started in the click itself, as below.
        handler: () => void googlePhotos.start().then(tell)
      }
    ]
  });
}

function add(event: Event): void {
  startedFromKeyboard(event, buttonElement);
  // Started in the click itself, with nothing awaited before: in a browser
  // the windows of Google only open there.
  void googlePhotos.start().then(tell);
}

function cancel(event: Event): void {
  startedFromKeyboard(event, buttonElement);
  googlePhotos.cancelWait();
}

function disconnect(event: Event): void {
  startedFromKeyboard(event, buttonElement);
  void googlePhotos.disconnect().then(result => {
    // The connection line went with its button, and the store was not busy
    // for a moment: the panel saw nothing to give the focus back after.
    if (result === "expired") void restoreKeyboardFocus();
    notify(googleDisconnectNotice(result, t));
  });
}

onMounted(() => {
  // A visit that goes on knows the state of the connection better.
  if (googlePhotos.phase === "idle") void googlePhotos.prepare();
});
</script>

<style scoped lang="scss">
.google-photos {
  display: flex;
  flex-direction: column;
}

.google-photos__wait {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 8px;
  align-items: center;
  justify-content: flex-end;
  padding: 8px 4px 4px 12px;
  margin-top: 8px;
  color: $grey-9;
  background: $grey-2;
  border-radius: 4px;
}

// Beside the button where both fit, above it in the docked panel.
.google-photos__wait-text {
  flex: 1 1 200px;
  padding-bottom: 4px;
}

.google-photos__help {
  margin: 6px 0 0;
}

.google-photos__privacy {
  margin: 4px 0 0;
}

.google-photos__account {
  display: flex;
  flex-wrap: wrap;
  gap: 0 8px;
  align-items: center;
  margin-top: 2px;
}

.google-photos__connected {
  display: inline-flex;
  gap: 4px;
  align-items: center;
}

// Small as they are, they stay easy to press with a finger.
.google-photos__cancel {
  min-height: 40px;
}

.google-photos__disconnect {
  min-height: 40px;
  padding: 4px 8px;
  // On the right, on the line of the state or on its own under it; its
  // label lines up with the edge of the buttons above.
  margin-right: -8px;
  margin-left: auto;
}
</style>
