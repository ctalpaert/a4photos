<!--
  The page group: delete page, previous, "n / total", next, add page. It ends
  the header bar where that bar has room for it, and is a bar of its own
  under the page elsewhere (`spread`).
-->
<template>
  <div
    class="page-navigator text-grey-8"
    :class="{ 'page-navigator--spread': spread }"
    role="group"
    :aria-label="t('editor.pages.label')"
    @click="releasePointerFocus"
  >
    <template v-for="action in shown" :key="action.key">
      <!-- The count sits between the two buttons that change it. -->
      <div
        v-if="action.key === 'nextPage'"
        class="page-navigator__status"
        :style="{ minWidth: `${PAGE_STATUS_WIDTH_PX}px` }"
        aria-live="polite"
      >
        <span aria-hidden="true"
          >{{ documentStore.currentPageIndex + 1 }} /
          {{ documentStore.pageCount }}</span
        >
        <span class="page-navigator__status-text">{{
          t("editor.pages.status", {
            current: documentStore.currentPageIndex + 1,
            total: documentStore.pageCount
          })
        }}</span>
      </div>
      <!-- Spread out, delete and add are at opposite ends of the bar. -->
      <q-space v-if="spread && action.key === 'addPage'" />
      <q-btn
        flat
        round
        :icon="action.icon"
        :disable="action.disable"
        :aria-label="action.label"
        @click="action.run"
      >
        <q-tooltip>{{ action.label }}</q-tooltip>
      </q-btn>
      <q-space v-if="spread && action.key === 'deletePage'" />
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";

import { useEditorActions } from "@/composables/use-editor-actions";
import { useEditorLayout } from "@/composables/use-editor-layout";
import { releasePointerFocus } from "@/editor/focus";
import { PAGE_STATUS_WIDTH_PX, toolbarPlan } from "@/editor/toolbar";
import { useDocumentStore } from "@/stores/document";

defineProps<{
  /** A full-width bar, instead of a group at the end of the header bar. */
  spread?: boolean;
}>();

const { t } = useI18n();
const documentStore = useDocumentStore();
const layout = useEditorLayout();
const actions = useEditorActions();

const shown = computed(() =>
  toolbarPlan(layout.value).pageNav.map(key => actions.value[key])
);
</script>

<style scoped lang="scss">
.page-navigator {
  display: flex;
  flex: none;
  flex-wrap: nowrap;
  align-items: center;
}

.page-navigator--spread {
  min-height: $toolbar-min-height;
  padding: $toolbar-padding;
}

.page-navigator__status {
  position: relative;
  flex: none;
  text-align: center;
  white-space: nowrap;
  // The label keeps its width from one page to the next.
  font-variant-numeric: tabular-nums;
}

// Read out instead of the bare "1 / 2", and never shown.
.page-navigator__status-text {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
</style>
