<template>
  <q-toolbar class="editor-toolbar text-grey-8" @click="releasePointerFocus">
    <template v-for="(group, index) in barGroups" :key="index">
      <q-separator v-if="index > 0" vertical inset class="q-mx-xs" />
      <q-btn
        v-for="action in group"
        :key="action.key"
        flat
        round
        :icon="action.icon"
        :color="action.pressed ? 'primary' : undefined"
        :class="{ 'editor-btn--active': action.pressed }"
        :disable="action.disable"
        :loading="action.busy"
        :aria-label="action.label"
        :aria-pressed="action.pressed ?? undefined"
        @click="action.run"
      >
        <q-tooltip>{{ action.label }}</q-tooltip>
      </q-btn>
    </template>

    <template v-if="menuActions.length > 0 || isDev">
      <q-space />
      <q-btn flat round icon="more_vert" :aria-label="t('editor.toolbar.more')">
        <q-tooltip>{{ t("editor.toolbar.more") }}</q-tooltip>
        <!-- no-refocus: see releasePointerFocus. -->
        <q-menu auto-close no-refocus anchor="bottom right" self="top right">
          <q-list>
            <q-item
              v-for="action in menuActions"
              :key="action.key"
              clickable
              :disable="action.disable"
              :active="action.pressed === true"
              @click="action.run"
            >
              <q-item-section avatar>
                <q-icon :name="action.icon" />
              </q-item-section>
              <q-item-section>{{ action.label }}</q-item-section>
            </q-item>
            <q-item v-if="isDev" clickable to="/prototype">
              <q-item-section avatar>
                <q-icon name="build" />
              </q-item-section>
              <q-item-section>{{
                t("editor.toolbar.prototype")
              }}</q-item-section>
            </q-item>
          </q-list>
        </q-menu>
      </q-btn>
    </template>
  </q-toolbar>
</template>

<script setup lang="ts">
import { useQuasar } from "quasar";
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";

import { pickDevicePhoto } from "@/services/device-photos";
import { useAssetStore } from "@/stores/assets";
import { useDocumentStore } from "@/stores/document";
import { useEditorUiStore } from "@/stores/editor-ui";

interface ToolbarAction {
  key: string;
  icon: string;
  label: string;
  disable: boolean;
  /** The action is running and cannot be started again yet. */
  busy: boolean;
  /** State of a toggle; null for a plain action. */
  pressed: boolean | null;
  /** Stays in the bar on narrow screens instead of moving to the "more" menu. */
  primary: boolean;
  run: () => void;
}

const SAMPLE_LONG_SIDE_PX = 1600;
const SAMPLE_SHORT_SIDE_PX = 1200;
const SAMPLE_GRID_STEP_PX = 100;

const isDev = import.meta.env.DEV;

const $q = useQuasar();
const { t } = useI18n();
const documentStore = useDocumentStore();
const assetStore = useAssetStore();
const editorUi = useEditorUiStore();

const addingPhoto = ref(false);
let sampleCount = 0;

/**
 * A button clicked with a pointer must not keep the focus: a focused button
 * swallows Enter and Space, so Enter would press it again instead of
 * confirming a crop on the canvas. Keyboard activation keeps the focus.
 */
function releasePointerFocus(event: MouseEvent): void {
  if (event.detail > 0 && document.activeElement instanceof HTMLElement) {
    document.activeElement.blur();
  }
}

async function pickFromDevice(): Promise<Blob | null> {
  const photo = await pickDevicePhoto();
  return photo?.blob ?? null;
}

/**
 * Development aid: a test image whose grid, arrow and label make rotation
 * and crop easy to judge, so the editor can be tried without a file chooser.
 */
function createSamplePhoto(): Promise<Blob> {
  const landscape = sampleCount++ % 2 === 0;
  const width = landscape ? SAMPLE_LONG_SIDE_PX : SAMPLE_SHORT_SIDE_PX;
  const height = landscape ? SAMPLE_SHORT_SIDE_PX : SAMPLE_LONG_SIDE_PX;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return Promise.reject(new Error("2D canvas is unavailable"));

  const hue = Math.floor(Math.random() * 360);
  const gradient = context.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, `hsl(${hue}, 85%, 60%)`);
  gradient.addColorStop(1, `hsl(${(hue + 120) % 360}, 85%, 45%)`);
  context.fillStyle = gradient;
  context.fillRect(0, 0, width, height);

  context.strokeStyle = "rgba(255, 255, 255, 0.7)";
  context.lineWidth = 3;
  context.beginPath();
  for (let x = 0; x <= width; x += SAMPLE_GRID_STEP_PX) {
    context.moveTo(x, 0);
    context.lineTo(x, height);
  }
  for (let y = 0; y <= height; y += SAMPLE_GRID_STEP_PX) {
    context.moveTo(0, y);
    context.lineTo(width, y);
  }
  context.stroke();

  const centre = width / 2;
  context.fillStyle = "#ffffff";
  context.beginPath();
  context.moveTo(centre, 250);
  context.lineTo(centre + 150, 450);
  context.lineTo(centre + 50, 450);
  context.lineTo(centre + 50, height - 250);
  context.lineTo(centre - 50, height - 250);
  context.lineTo(centre - 50, 450);
  context.lineTo(centre - 150, 450);
  context.closePath();
  context.fill();
  context.font = "bold 160px sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText("TOP", centre, 130);

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      blob => {
        if (blob) resolve(blob);
        else reject(new Error("the sample image could not be encoded"));
      },
      "image/jpeg",
      0.9
    );
  });
}

/**
 * Adding an item selects it, which ends whatever was being edited. That is
 * ended first, so that it is an undo step of its own and not part of the
 * addition, or lost: a photo arrives when its file has been read and
 * decoded, which can be seconds after it was asked for, while a text or a
 * font size is being typed. Leaving the field applies what it holds.
 *
 * Only a field is left: a toolbar button pressed with the keyboard, or the
 * control reached with Tab while a photo was on its way, keeps the focus.
 */
function addToPage(add: () => void): void {
  const active = document.activeElement;
  if (active instanceof HTMLElement && active.matches("input, textarea")) {
    active.blur();
  }
  editorUi.stopCrop();
  add();
}

/** Adds the image given by `source` to the page; a null image is a silent cancel. */
async function addPhotoFrom(source: () => Promise<Blob | null>): Promise<void> {
  if (addingPhoto.value) return;
  addingPhoto.value = true;
  try {
    const blob = await source();
    if (!blob) return;
    const asset = await assetStore.add(blob);
    addToPage(() =>
      documentStore.addPhoto(asset.id, asset.width, asset.height)
    );
  } catch {
    $q.notify({ type: "negative", message: t("editor.errors.addPhoto") });
  } finally {
    addingPhoto.value = false;
  }
}

function onSelection(run: (id: string) => void): () => void {
  return () => {
    const id = documentStore.selectedId;
    if (id !== null) run(id);
  };
}

function toggleCrop(id: string): void {
  if (editorUi.cropItemId === id) editorUi.stopCrop();
  else editorUi.startCrop(id);
}

const groups = computed<ToolbarAction[][]>(() => {
  const selected = documentStore.selectedItem;
  const noSelection = selected === null;
  const landscape = documentStore.currentPage.orientation === "landscape";

  const samplePhoto: ToolbarAction = {
    key: "samplePhoto",
    icon: "image",
    label: t("editor.toolbar.samplePhoto"),
    disable: addingPhoto.value,
    busy: false,
    pressed: null,
    primary: false,
    run: () => void addPhotoFrom(createSamplePhoto)
  };

  return [
    [
      {
        key: "addPhoto",
        icon: "add_photo_alternate",
        label: t("editor.toolbar.addPhoto"),
        // Busy, not disabled: a photo is on its way, whatever asked for it.
        disable: false,
        busy: addingPhoto.value,
        pressed: null,
        primary: true,
        run: () => void addPhotoFrom(pickFromDevice)
      },
      {
        key: "addText",
        icon: "text_fields",
        label: t("editor.toolbar.addText"),
        disable: false,
        busy: false,
        pressed: null,
        primary: true,
        run: () =>
          addToPage(() => documentStore.addText(t("editor.text.defaultText")))
      },
      ...(isDev ? [samplePhoto] : [])
    ],
    [
      {
        key: "undo",
        icon: "undo",
        label: t("editor.toolbar.undo"),
        disable: !documentStore.canUndo,
        busy: false,
        pressed: null,
        primary: true,
        run: documentStore.undo
      },
      {
        key: "redo",
        icon: "redo",
        label: t("editor.toolbar.redo"),
        disable: !documentStore.canRedo,
        busy: false,
        pressed: null,
        primary: true,
        run: documentStore.redo
      }
    ],
    [
      {
        key: "bringToFront",
        icon: "flip_to_front",
        label: t("editor.toolbar.bringToFront"),
        disable: noSelection,
        busy: false,
        pressed: null,
        primary: false,
        run: onSelection(documentStore.bringToFront)
      },
      {
        key: "rotate",
        icon: "rotate_right",
        label: t("editor.toolbar.rotate"),
        disable: noSelection,
        busy: false,
        pressed: null,
        primary: false,
        run: onSelection(id => documentStore.rotateBy(id, 90))
      },
      {
        key: "crop",
        icon: "crop",
        label: t("editor.toolbar.crop"),
        disable: selected?.type !== "photo",
        busy: false,
        pressed: !noSelection && editorUi.cropItemId === selected.id,
        primary: false,
        run: onSelection(toggleCrop)
      },
      {
        key: "delete",
        icon: "delete",
        label: t("editor.toolbar.delete"),
        disable: noSelection,
        busy: false,
        pressed: null,
        primary: true,
        run: onSelection(documentStore.removeItem)
      }
    ],
    [
      {
        key: "grid",
        icon: "grid_on",
        label: t("editor.toolbar.grid"),
        disable: false,
        busy: false,
        pressed: editorUi.gridEnabled,
        primary: false,
        run: editorUi.toggleGrid
      },
      {
        // The icon and the label show the orientation the page switches to.
        key: "orientation",
        icon: landscape ? "crop_portrait" : "crop_landscape",
        label: landscape
          ? t("editor.toolbar.portrait")
          : t("editor.toolbar.landscape"),
        disable: false,
        busy: false,
        pressed: null,
        primary: false,
        run: () =>
          documentStore.setOrientation(landscape ? "portrait" : "landscape")
      }
    ]
  ];
});

const narrow = computed(() => $q.screen.lt.sm);

const barGroups = computed(() =>
  narrow.value
    ? groups.value
        .map(group => group.filter(action => action.primary))
        .filter(group => group.length > 0)
    : groups.value
);

const menuActions = computed(() =>
  narrow.value ? groups.value.flat().filter(action => !action.primary) : []
);
</script>
