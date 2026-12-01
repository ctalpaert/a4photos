<!--
  Phase 1 throwaway prototype: proves the Google Photos round trip on a real
  device before the editor is built. Strings are intentionally not translated.

  It has a layout of its own: it is not part of the editor and must not get
  its toolbar or its photo panel.
-->
<template>
  <q-layout view="hHh lpR fFf">
    <q-header bordered class="bg-white text-grey-8">
      <q-toolbar>
        <q-btn
          flat
          round
          icon="arrow_back"
          to="/"
          aria-label="Back to the editor"
        />
        <q-toolbar-title>Phase 1 prototype</q-toolbar-title>
      </q-toolbar>
    </q-header>

    <q-page-container>
      <q-page class="q-pa-md">
        <div class="row q-col-gutter-md">
          <div class="col-12 col-md-5">
            <div class="text-caption text-grey-8 q-mb-md">
              Platform: {{ platform }} ·
              {{ connected ? "connected" : "not connected" }}
            </div>

            <q-banner
              v-if="needsClientId"
              dense
              rounded
              class="bg-orange-2 q-mb-md"
            >
              Set GOOGLE_WEB_CLIENT_ID in src/config/google.ts to test in a
              browser.
            </q-banner>

            <div class="column q-gutter-sm">
              <q-btn
                no-caps
                unelevated
                color="primary"
                icon="login"
                label="Connect to Google"
                :disable="busy"
                @click="connect"
              />
              <q-btn
                no-caps
                outline
                color="primary"
                icon="photo_library"
                label="Add from Google Photos"
                :disable="busy || !connected"
                @click="pick('customTab')"
              />
              <q-btn
                v-if="native"
                no-caps
                outline
                color="primary"
                icon="open_in_new"
                label="Add from Google Photos (external open)"
                :disable="busy || !connected"
                @click="pick('external')"
              />
              <q-btn
                no-caps
                outline
                color="primary"
                icon="smartphone"
                label="From this device"
                :disable="busy"
                @click="pickFromDevice"
              />
              <q-btn
                v-if="waiting"
                no-caps
                flat
                color="negative"
                icon="close"
                label="Stop waiting"
                @click="stopWaiting"
              />
              <q-btn
                no-caps
                flat
                color="grey-8"
                icon="logout"
                label="Disconnect"
                :disable="busy || !connected"
                @click="signOut"
              />
            </div>

            <div class="row items-center q-mt-lg q-mb-xs">
              <div class="text-subtitle2">Log</div>
              <q-space />
              <q-btn
                flat
                dense
                no-caps
                size="sm"
                icon="content_copy"
                label="Copy"
                @click="copyLog"
              />
              <q-btn
                flat
                dense
                no-caps
                size="sm"
                icon="delete"
                label="Clear"
                @click="lines = []"
              />
            </div>
            <pre class="log">{{ lines.join("\n") }}</pre>
          </div>

          <div class="col-12 col-md-7">
            <div v-if="imageUrl" class="text-caption text-grey-8 q-mb-xs">{{
              imageInfo
            }}</div>
            <img
              v-if="imageUrl"
              :src="imageUrl"
              class="preview"
              alt="Picked photo"
              @error="onImageError"
            />
            <div v-else class="text-grey-7">No photo yet.</div>
          </div>
        </div>
      </q-page>
    </q-page-container>
  </q-layout>
</template>

<script setup lang="ts">
import { Capacitor } from "@capacitor/core";
import { copyToClipboard } from "quasar";
import { onBeforeUnmount, onMounted, ref } from "vue";

import { GOOGLE_WEB_CLIENT_ID } from "@/config/google";
import { pickDevicePhoto } from "@/services/device-photos";
import {
  disconnect,
  getAccessToken,
  GoogleAuthRequiredError,
  lastAuthorizeResult,
  preloadGoogleAuth
} from "@/services/google-auth";
import { downloadImage } from "@/services/image-download";
import {
  createSession,
  deleteSession,
  listPickedItems,
  sizedImageUrl
} from "@/services/photos-picker";
import {
  preopenWebWindow,
  runPicker,
  type OpenMode
} from "@/services/picker-flow";

/** Long side of an A4 page at 300 dpi. */
const A4_LONG_SIDE_PX = 3508;

const platform = Capacitor.getPlatform();
const native = Capacitor.isNativePlatform();
const needsClientId = !native && !GOOGLE_WEB_CLIENT_ID;

const connected = ref(false);
const busy = ref(false);
const waiting = ref(false);
const lines = ref<string[]>([]);
const imageUrl = ref<string | null>(null);
const imageInfo = ref("");
let abort: AbortController | null = null;

function log(message: string) {
  const time = new Date().toISOString().slice(11, 23);
  lines.value.push(`${time} ${message}`);
}

function describe(error: unknown): string {
  if (error instanceof Error) {
    const code = (error as { code?: string }).code;
    return `${error.name}: ${error.message}${code ? ` [${code}]` : ""}`;
  }
  return String(error);
}

function show(blob: Blob, info: string) {
  if (imageUrl.value) URL.revokeObjectURL(imageUrl.value);
  imageUrl.value = URL.createObjectURL(blob);
  imageInfo.value = info;
}

function onImageError() {
  log("the WebView could not decode this image");
}

async function connect() {
  busy.value = true;
  try {
    // Web: this opens a Google window, so it must stay in the click handler.
    await getAccessToken(true);
    connected.value = true;
    log("connected: access token obtained");
    if (lastAuthorizeResult) {
      log(`granted scopes: ${lastAuthorizeResult.grantedScopes.join(" ")}`);
      log(
        `token response params: ${lastAuthorizeResult.tokenResponseParamKeys?.join(", ") ?? "none"}`
      );
    }
  } catch (error) {
    log(`connect failed: ${describe(error)}`);
  } finally {
    busy.value = false;
  }
}

function stopWaiting() {
  abort?.abort();
}

async function pick(mode: OpenMode) {
  // Web: the window must be opened before the first await (popup blockers).
  const webWindow = preopenWebWindow();
  busy.value = true;
  abort = new AbortController();
  let sessionId: string | undefined;
  try {
    const session = await createSession(1);
    sessionId = session.id;
    log(
      `session created: host=${new URL(session.pickerUri).hostname} ` +
        `pollInterval=${session.pollingConfig?.pollInterval} ` +
        `timeoutIn=${session.pollingConfig?.timeoutIn} expireTime=${session.expireTime}`
    );

    waiting.value = true;
    const outcome = await runPicker({
      session,
      mode,
      webWindow,
      signal: abort.signal,
      log
    });
    waiting.value = false;
    log(`picker outcome (${mode}): ${outcome}`);
    if (outcome !== "picked") return;

    const items = await listPickedItems(session.id);
    log(`picked items: ${items.length}`);
    const item = items[0];
    if (!item) return;
    const meta = item.mediaFile.mediaFileMetadata;
    log(
      `item: type=${item.type} mime=${item.mediaFile.mimeType} ` +
        `size=${meta?.width}x${meta?.height} name=${item.mediaFile.filename}`
    );

    const started = performance.now();
    const token = await getAccessToken(false);
    const { blob, via } = await downloadImage(
      sizedImageUrl(item, A4_LONG_SIDE_PX),
      token,
      log
    );
    const ms = Math.round(performance.now() - started);
    log(`downloaded via ${via}: ${blob.type} ${blob.size} bytes in ${ms} ms`);
    const bitmap = await createImageBitmap(blob);
    log(`decoded: ${bitmap.width}x${bitmap.height}`);
    show(
      blob,
      `${item.mediaFile.filename ?? ""} · ${bitmap.width}×${bitmap.height} · ${blob.type}`
    );
    bitmap.close();
  } catch (error) {
    webWindow?.close();
    if (error instanceof GoogleAuthRequiredError) connected.value = false;
    log(`pick failed: ${describe(error)}`);
  } finally {
    waiting.value = false;
    busy.value = false;
    abort = null;
    if (sessionId) {
      await deleteSession(sessionId).then(
        () => log("session deleted"),
        error => log(`session delete failed: ${describe(error)}`)
      );
    }
  }
}

async function pickFromDevice() {
  busy.value = true;
  try {
    const photo = await pickDevicePhoto();
    if (!photo) {
      log("device picker: cancelled");
      return;
    }
    log(
      `device photo: ${photo.name} ${photo.mimeType} ${photo.blob.size} bytes` +
        (photo.converted ? " (converted to JPEG)" : "")
    );
    const bitmap = await createImageBitmap(photo.blob);
    log(`decoded: ${bitmap.width}x${bitmap.height}`);
    show(
      photo.blob,
      `${photo.name} · ${bitmap.width}×${bitmap.height} · ${photo.mimeType}`
    );
    bitmap.close();
  } catch (error) {
    log(`device picker failed: ${describe(error)}`);
  } finally {
    busy.value = false;
  }
}

async function signOut() {
  busy.value = true;
  try {
    const { outcome, detail } = await disconnect();
    log(`disconnect: ${outcome}${detail ? ` (${detail})` : ""}`);
    if (outcome !== "revoke-failed") connected.value = false;
  } catch (error) {
    log(`disconnect failed: ${describe(error)}`);
  } finally {
    busy.value = false;
  }
}

async function copyLog() {
  await copyToClipboard(lines.value.join("\n")).catch(() => undefined);
}

onMounted(async () => {
  log(`platform=${platform} native=${native} ua=${navigator.userAgent}`);
  try {
    await preloadGoogleAuth();
    // Android: reuse an existing grant without showing anything.
    if (native) {
      await getAccessToken(false);
      connected.value = true;
      log("already authorized");
    }
  } catch (error) {
    if (!(error instanceof GoogleAuthRequiredError)) {
      log(`auth preload failed: ${describe(error)}`);
    }
  }
});

onBeforeUnmount(() => {
  abort?.abort();
  if (imageUrl.value) URL.revokeObjectURL(imageUrl.value);
});
</script>

<style scoped lang="scss">
.log {
  margin: 0;
  padding: 8px;
  min-height: 160px;
  max-height: 50vh;
  overflow: auto;
  font-size: 12px;
  line-height: 1.4;
  white-space: pre-wrap;
  word-break: break-all;
  background: $grey-2;
  border-radius: 4px;
}

.preview {
  max-width: 100%;
  max-height: 80vh;
  border: 1px solid $grey-4;
}
</style>
