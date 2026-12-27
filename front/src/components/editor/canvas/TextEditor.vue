<!--
  HTML textarea laid exactly over a text item while its content is edited:
  canvas text cannot be typed into. It mirrors the font, size, colour,
  alignment and rotation of the item, at the zoom of the page.
-->
<template>
  <textarea
    ref="field"
    class="text-editor"
    rows="1"
    spellcheck="false"
    :aria-label="t('editor.text.content')"
    :maxlength="PROJECT_LIMITS.textLength"
    :style="style"
    @input="onInput"
    @blur="onBlur"
    @keydown="onKeyDown"
  ></textarea>
</template>

<script setup lang="ts">
import { computed, onMounted, useTemplateRef, watch } from "vue";
import { useI18n } from "vue-i18n";

import { useNotify } from "@/composables/use-notify";
import { TEXT_FORMAT_CONTROLS_ATTRIBUTE } from "@/editor/canvas/constants";
import { pageToStage } from "@/editor/canvas/viewport";
import type { Viewport } from "@/editor/canvas/viewport";
import { TEXT_LINE_HEIGHT } from "@/editor/constants";
import { itemCorners, ptToMm } from "@/editor/geometry";
import { PROJECT_LIMITS } from "@/editor/project-schema";
import type { TextItem } from "@/editor/types";

const props = defineProps<{ item: TextItem; viewport: Viewport }>();

const emit = defineEmits<{
  /** The text typed so far must replace the text of the item. */
  commit: [text: string];
  cancel: [];
}>();

const { t, locale } = useI18n();
const notify = useNotify();

const field = useTemplateRef<HTMLTextAreaElement>("field");

// The parent unmounts the editor on commit and on cancel, and removing a
// focused field can fire a last blur: only the first outcome counts.
let done = false;

// The field is anchored on the top-left corner of the rotated frame and
// turns around that corner, so that it grows downwards along the text, as
// the block will once committed.
const style = computed(() => {
  const { item, viewport } = props;
  const corner = pageToStage(itemCorners(item)[0], viewport);
  return {
    left: `${corner.x}px`,
    top: `${corner.y}px`,
    width: `${item.width * viewport.scale}px`,
    fontFamily: `"${item.fontFamily}"`,
    fontSize: `${ptToMm(item.fontSize) * viewport.scale}px`,
    fontWeight: item.bold ? "700" : "400",
    fontStyle: item.italic ? "italic" : "normal",
    lineHeight: String(TEXT_LINE_HEIGHT),
    color: item.color,
    textAlign: item.align,
    transform: `rotate(${item.rotation}deg)`
  };
});

function fitHeight(): void {
  const element = field.value;
  if (!element) return;
  element.style.height = "auto";
  element.style.height = `${element.scrollHeight}px`;
}

// Said once per edit: the field is mounted for each one.
let lengthLimitSaid = false;

/**
 * The field stops taking characters at the length a file may hold, and cuts
 * what is pasted beyond it: without a word, the text would seem to be lost.
 */
function onInput(): void {
  fitHeight();
  const element = field.value;
  if (
    lengthLimitSaid ||
    !element ||
    element.value.length < PROJECT_LIMITS.textLength
  ) {
    return;
  }
  lengthLimitSaid = true;
  notify({
    type: "info",
    message: t("editor.limits.text", {
      max: new Intl.NumberFormat(locale.value).format(PROJECT_LIMITS.textLength)
    })
  });
}

function commit(): void {
  const element = field.value;
  if (done || !element) return;
  done = true;
  emit("commit", element.value);
}

function cancel(): void {
  if (done) return;
  done = true;
  emit("cancel");
}

function onBlur(event: FocusEvent): void {
  const element = field.value;
  const next = event.relatedTarget;
  // Committing an empty text deletes the block. Someone who cleared the text
  // to choose its format before typing has not asked for that: the block
  // would vanish, with the format bar, under the very control being pressed.
  // The edit is dropped instead, and the block keeps the text it had.
  if (
    element?.value.trim() === "" &&
    next instanceof Element &&
    next.closest(`[${TEXT_FORMAT_CONTROLS_ATTRIBUTE}]`) !== null
  ) {
    cancel();
  } else {
    commit();
  }
}

function onKeyDown(event: KeyboardEvent): void {
  if (event.key === "Escape") {
    cancel();
  } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    commit();
  }
}

onMounted(() => {
  const element = field.value;
  if (!element) return;
  // Set once, not bound: a bound value would overwrite what was typed every
  // time the editor re-renders, for example when the page is resized.
  element.value = props.item.text;
  fitHeight();
  element.focus({ preventScroll: true });
  element.select();
});

watch(style, fitHeight, { flush: "post" });

defineExpose({ commit });
</script>

<style scoped>
.text-editor {
  position: absolute;
  z-index: 1;
  box-sizing: content-box;
  margin: 0;
  padding: 0;
  border: 0;
  outline: 1px dashed var(--q-primary);
  outline-offset: 2px;
  background: transparent;
  resize: none;
  overflow: hidden;
  white-space: pre-wrap;
  overflow-wrap: break-word;
  transform-origin: 0 0;
  /* The canvas around the field turns text selection off. */
  user-select: text;
}
</style>
