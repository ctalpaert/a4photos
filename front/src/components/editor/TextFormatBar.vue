<template>
  <div
    v-if="item"
    class="text-format-bar text-grey-8"
    role="group"
    :aria-label="t('editor.text.label')"
    :class="{ 'text-format-bar--docked': docked }"
    v-bind="{ [TEXT_FORMAT_CONTROLS_ATTRIBUTE]: '' }"
  >
    <div class="row no-wrap items-center">
      <q-select
        ref="fontSelect"
        class="text-format-bar__font"
        :model-value="item.fontFamily"
        :options="fontOptions"
        emit-value
        map-options
        dense
        borderless
        :aria-label="t('editor.text.fontFamily')"
        @update:model-value="setFontFamily"
        @popup-hide="releaseFontFocus"
      >
        <template #selected>
          <span :style="{ fontFamily: cssFamily(item.fontFamily) }">{{
            fontOption?.label ?? item.fontFamily
          }}</span>
        </template>
        <template #option="{ itemProps, opt }">
          <q-item v-bind="itemProps">
            <q-item-section
              class="text-body1"
              :style="{ fontFamily: cssFamily(opt.value) }"
              >{{ opt.label }}</q-item-section
            >
          </q-item>
        </template>
      </q-select>

      <q-separator vertical inset class="q-mx-xs" />

      <q-btn
        flat
        round
        icon="remove"
        :disable="item.fontSize <= MIN_FONT_SIZE_PT"
        :aria-label="t('editor.text.decreaseFontSize')"
        @mousedown.prevent
        @click="stepFontSize(-1)"
      >
        <q-tooltip>{{ t("editor.text.decreaseFontSize") }}</q-tooltip>
      </q-btn>
      <q-input
        :model-value="sizeDraft"
        class="text-format-bar__size"
        type="number"
        dense
        borderless
        :min="MIN_FONT_SIZE_PT"
        :max="MAX_FONT_SIZE_PT"
        step="1"
        :aria-label="t('editor.text.fontSize')"
        @update:model-value="draftFontSize"
        @change="commitFontSize"
        @blur="commitFontSize"
        @keydown.enter="leaveField"
      />
      <q-btn
        flat
        round
        icon="add"
        :disable="item.fontSize >= MAX_FONT_SIZE_PT"
        :aria-label="t('editor.text.increaseFontSize')"
        @mousedown.prevent
        @click="stepFontSize(1)"
      >
        <q-tooltip>{{ t("editor.text.increaseFontSize") }}</q-tooltip>
      </q-btn>
    </div>

    <div class="row no-wrap items-center">
      <q-btn flat round :aria-label="t('editor.text.color')">
        <span
          class="text-format-bar__swatch"
          :style="{ backgroundColor: item.color }"
        />
        <q-tooltip>{{ t("editor.text.color") }}</q-tooltip>
        <!--
          A hex value typed but not validated is still pending when the popup
          closes. before-hide, not hide, which comes after the closing
          animation: the press that closes the popup can start a drag, and
          a commit in the middle of it would cut it into two undo steps.

          The popup owns its keys: as a menu it has no role the canvas could
          tell it by, and the arrows, Page Up and Down, Delete and Escape
          typed in the colour picker would move, delete or deselect the
          text, or change the page. The attribute falls through to the
          element of the popup that takes the focus.
        -->
        <q-popup-proxy
          data-editor-keys="own"
          @before-hide="documentStore.commit()"
        >
          <q-color
            :model-value="item.color"
            format-model="hex"
            no-header-tabs
            @update:model-value="previewColor"
            @change="documentStore.commit()"
          />
        </q-popup-proxy>
      </q-btn>

      <template v-for="(group, index) in toggleGroups" :key="index">
        <q-separator vertical inset class="q-mx-xs" />
        <q-btn
          v-for="toggle in group"
          :key="toggle.key"
          flat
          round
          :icon="toggle.icon"
          :color="toggle.pressed ? 'primary' : undefined"
          :class="{ 'editor-btn--active': toggle.pressed }"
          :disable="toggle.disable"
          :aria-label="toggle.label"
          :aria-pressed="toggle.pressed"
          @mousedown.prevent
          @click="update(toggle.patch)"
        >
          <q-tooltip>{{ toggle.label }}</q-tooltip>
        </q-btn>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { QSelect } from "quasar";
import { computed, ref, useTemplateRef, watch } from "vue";
import { useI18n } from "vue-i18n";

import {
  MAX_FONT_SIZE_PT,
  MIN_FONT_SIZE_PT,
  TEXT_FORMAT_CONTROLS_ATTRIBUTE
} from "@/editor/canvas/constants";
import { fontSizePatch } from "@/editor/canvas/text-layout";
import { FONT_FAMILIES } from "@/editor/fonts";
import type { FontFamily, ItemPatch, TextItem } from "@/editor/types";
import { useDocumentStore } from "@/stores/document";

/*
  The buttons do not take the focus when pressed (mousedown.prevent): the
  text being typed on the canvas keeps the caret while it is formatted, and a
  focused button would take Enter and Space away from the canvas. The font
  list and the size field need the focus; they give it back once used.
*/

interface FormatToggle {
  key: string;
  icon: string;
  label: string;
  pressed: boolean;
  disable: boolean;
  /** Change applied when the button is pressed. */
  patch: ItemPatch;
}

defineProps<{
  /** A full-width bar in the layout, instead of a card over the canvas. */
  docked?: boolean;
}>();

const { t } = useI18n();
const documentStore = useDocumentStore();

const fontSelect = useTemplateRef<QSelect>("fontSelect");

const fontOptions = [...FONT_FAMILIES];

const item = computed<TextItem | null>(() => {
  const selected = documentStore.selectedItem;
  return selected?.type === "text" ? selected : null;
});

const fontOption = computed(() =>
  FONT_FAMILIES.find(candidate => candidate.value === item.value?.fontFamily)
);

/** Size shown for the selected text when nothing is being typed. */
function shownFontSize(): number | null {
  // Resizing on the canvas leaves fractional sizes: one decimal is enough here.
  return item.value ? Math.round(item.value.fontSize * 10) / 10 : null;
}

/** Text of the size field: it differs from the item while the user types. */
const sizeDraft = ref<string | number | null>(shownFontSize());

/**
 * A size typed in the field and not applied yet, with the text it was typed
 * for. The field is applied when it loses the focus, and by then another
 * text may be the selected one: the size is not for that one.
 */
let pendingSize: { id: string; value: string | number | null } | null = null;

watch(
  [() => item.value?.id, () => item.value?.fontSize],
  ([id], [previousId]) => {
    // The selection moved on while the field still held a size.
    if (id !== previousId) commitFontSize();
    sizeDraft.value = shownFontSize();
  }
);

const toggleGroups = computed<FormatToggle[][]>(() => {
  const text = item.value;
  if (!text) return [];
  return [
    [
      {
        key: "left",
        icon: "format_align_left",
        label: t("editor.text.alignLeft"),
        pressed: text.align === "left",
        disable: false,
        patch: { align: "left" }
      },
      {
        key: "center",
        icon: "format_align_center",
        label: t("editor.text.alignCenter"),
        pressed: text.align === "center",
        disable: false,
        patch: { align: "center" }
      },
      {
        key: "right",
        icon: "format_align_right",
        label: t("editor.text.alignRight"),
        pressed: text.align === "right",
        disable: false,
        patch: { align: "right" }
      }
    ],
    [
      {
        key: "bold",
        icon: "format_bold",
        label: t("editor.text.bold"),
        pressed: text.bold,
        disable: false,
        patch: { bold: !text.bold }
      },
      {
        key: "italic",
        icon: "format_italic",
        label: t("editor.text.italic"),
        pressed: text.italic,
        disable: fontOption.value?.italic === false,
        patch: { italic: !text.italic }
      }
    ]
  ];
});

function cssFamily(family: string): string {
  return `"${family}"`;
}

function update(patch: ItemPatch): void {
  if (item.value) documentStore.updateItem(item.value.id, patch);
}

function setFontFamily(family: FontFamily): void {
  const option = FONT_FAMILIES.find(candidate => candidate.value === family);
  if (!option) return;
  // A family without an italic face cannot keep the italic style switched on.
  update(
    option.italic
      ? { fontFamily: family }
      : { fontFamily: family, italic: false }
  );
}

/**
 * QSelect keeps or takes back the focus when its list closes, and the canvas
 * leaves the editing keys (undo, delete, arrows) to a focused field. Later,
 * not now: the list reports that it closes before QSelect focuses its field.
 */
function releaseFontFocus(): void {
  setTimeout(() => fontSelect.value?.blur(), 0);
}

function stepFontSize(direction: 1 | -1): void {
  // A size typed in the field comes first: the step starts from it.
  commitFontSize();
  if (!item.value) return;
  const { fontSize } = item.value;
  // A fractional size first lands on the next whole point in that direction.
  const next =
    direction > 0 ? Math.floor(fontSize) + 1 : Math.ceil(fontSize) - 1;
  update(fontSizePatch(item.value, next));
}

function draftFontSize(value: string | number | null): void {
  sizeDraft.value = value;
  pendingSize = item.value ? { id: item.value.id, value } : null;
}

function commitFontSize(): void {
  const pending = pendingSize;
  if (!pending) return;
  pendingSize = null;
  const target = documentStore.currentPage.items.find(
    candidate => candidate.id === pending.id
  );
  const typed =
    pending.value === null || pending.value === ""
      ? Number.NaN
      : Number(pending.value);
  if (target?.type === "text" && Number.isFinite(typed)) {
    documentStore.updateItem(target.id, fontSizePatch(target, typed));
  }
  // Also rewrites the field when the typed value was out of range or empty.
  sizeDraft.value = shownFontSize();
}

/** Enter validates the field and gives the keys back to the canvas. */
function leaveField(event: KeyboardEvent): void {
  if (event.target instanceof HTMLElement) event.target.blur();
}

function previewColor(color: string | null): void {
  if (item.value && color) {
    documentStore.updateItem(item.value.id, { color }, { transient: true });
  }
}
</script>

<style scoped lang="scss">
.text-format-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  column-gap: 8px;
  padding: 2px 4px;
  background: #fff;
}

.text-format-bar:not(.text-format-bar--docked) {
  border-radius: 8px;
  box-shadow: $shadow-2;

  // A viewport wider than tall leaves free space beside the page, not above
  // it: two short rows cover less of the page than one long row.
  @media (orientation: landscape) {
    flex-direction: column;
    align-items: flex-start;
  }
}

.text-format-bar--docked {
  justify-content: center;
  box-shadow: $shadow-up-2;
}

.text-format-bar__font {
  min-width: 124px;
  padding-left: 8px;
  font-size: 16px;
}

.text-format-bar__size {
  width: 52px;

  // The − and + buttons replace the native spin buttons.
  :deep(input) {
    text-align: center;
    appearance: textfield;
  }

  :deep(input::-webkit-outer-spin-button),
  :deep(input::-webkit-inner-spin-button) {
    appearance: none;
    margin: 0;
  }
}

.text-format-bar__swatch {
  width: 22px;
  height: 22px;
  border: 1px solid rgba(0, 0, 0, 0.3);
  border-radius: 50%;
}
</style>
