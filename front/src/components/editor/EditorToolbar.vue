<!--
  The header bar of the editor. What it shows at each width is decided by
  toolbarPlan: the tools that fit, the others in the "more" menu, and the
  page group at its end where there is room for it.
-->
<template>
  <q-toolbar
    class="editor-toolbar text-grey-8"
    :aria-label="t('editor.toolbar.label')"
    @click="releasePointerFocus"
  >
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
        :aria-label="action.label"
        :aria-pressed="action.pressed ?? undefined"
        :aria-busy="action.busy || undefined"
        @click="action.run"
      >
        <!--
          Not the loading state of the button, which makes it inert: the
          Photos button is the only way to the tray on a narrow screen, and
          must open it while an import that takes minutes goes on.
        -->
        <q-badge v-if="action.busy" floating rounded color="primary">
          <q-spinner size="10px" />
        </q-badge>
        <q-tooltip>{{ action.label }}</q-tooltip>
      </q-btn>
    </template>

    <q-space />

    <PageNavigator v-if="plan.pageNavPlace === 'header'" />

    <q-btn
      v-if="menuGroups.length > 0"
      flat
      round
      icon="more_vert"
      :aria-label="t('editor.toolbar.more')"
    >
      <q-tooltip>{{ t("editor.toolbar.more") }}</q-tooltip>
      <!--
        no-refocus: see releasePointerFocus. The role is on the menu itself:
        the canvas leaves the keys typed in a menu to that menu.
      -->
      <q-menu
        auto-close
        no-refocus
        anchor="bottom right"
        self="top right"
        role="menu"
        :aria-label="t('editor.toolbar.more')"
      >
        <q-list role="presentation">
          <template v-for="(group, index) in menuGroups" :key="index">
            <q-separator v-if="index > 0" />
            <q-item
              v-for="action in group"
              :key="action.key"
              clickable
              :role="action.pressed === null ? 'menuitem' : 'menuitemcheckbox'"
              :aria-checked="action.pressed ?? undefined"
              :disable="action.disable"
              :active="action.pressed === true"
              @click="action.run"
            >
              <q-item-section avatar>
                <q-icon :name="action.icon" />
              </q-item-section>
              <q-item-section>{{ action.label }}</q-item-section>
            </q-item>
          </template>
        </q-list>
      </q-menu>
    </q-btn>
  </q-toolbar>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";

import PageNavigator from "@/components/editor/PageNavigator.vue";
import { useEditorActions } from "@/composables/use-editor-actions";
import type { ToolbarAction } from "@/composables/use-editor-actions";
import { useEditorLayout } from "@/composables/use-editor-layout";
import { releasePointerFocus } from "@/editor/focus";
import { toolbarPlan } from "@/editor/toolbar";
import type { ToolbarActionKey } from "@/editor/toolbar";

const { t } = useI18n();
const layout = useEditorLayout();
const actions = useEditorActions();

const plan = computed(() => toolbarPlan(layout.value));

function resolve(groups: ToolbarActionKey[][]): ToolbarAction[][] {
  return groups.map(group => group.map(key => actions.value[key]));
}

const barGroups = computed(() => resolve(plan.value.bar));
const menuGroups = computed(() => resolve(plan.value.menu));
</script>
