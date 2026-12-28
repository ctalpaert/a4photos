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
        :aria-label="described(action)"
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
        <!-- A dot; what it means is in the label and the tooltip. -->
        <q-badge
          v-else-if="action.attention"
          class="editor-toolbar__dot"
          floating
          rounded
          color="primary"
          aria-hidden="true"
        />
        <q-tooltip>{{ described(action) }}</q-tooltip>
      </q-btn>
    </template>

    <q-space />

    <PageNavigator v-if="plan.pageNavPlace === 'header'" />

    <!-- Always there: its last entry, About, is in no bar. -->
    <q-btn
      ref="moreButton"
      flat
      round
      icon="more_vert"
      :aria-label="moreLabel"
      :aria-busy="menuBusy || undefined"
    >
      <!-- What Save shows in the bar, where Save is in the menu. -->
      <q-badge v-if="menuBusy" floating rounded color="primary">
        <q-spinner size="10px" />
      </q-badge>
      <q-badge
        v-else-if="menuAttention"
        class="editor-toolbar__dot"
        floating
        rounded
        color="primary"
        aria-hidden="true"
      />
      <q-tooltip>{{ moreLabel }}</q-tooltip>
      <!--
        no-refocus: see releasePointerFocus. The role is on the menu itself:
        the canvas leaves the keys typed in a menu to that menu.

        Taller than Quasar's 65 % of the window: the eleven entries of a
        phone held upright are all shown, Print and About included, without
        scrolling the menu.
      -->
      <q-menu
        auto-close
        no-refocus
        max-height="90vh"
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
              @click="runFromMenu(action, $event)"
            >
              <q-item-section avatar>
                <q-icon :name="action.icon" />
              </q-item-section>
              <q-item-section>
                <q-item-label>{{ action.label }}</q-item-label>
                <q-item-label v-if="action.attention" caption>{{
                  t("editor.project.unsavedChanges")
                }}</q-item-label>
              </q-item-section>
            </q-item>
          </template>
        </q-list>
      </q-menu>
    </q-btn>
  </q-toolbar>
</template>

<script setup lang="ts">
import type { QBtn } from "quasar";
import { computed, nextTick, useTemplateRef, watch } from "vue";
import { useI18n } from "vue-i18n";

import PageNavigator from "@/components/editor/PageNavigator.vue";
import { useEditorActions } from "@/composables/use-editor-actions";
import type { ToolbarAction } from "@/composables/use-editor-actions";
import { useEditorLayout } from "@/composables/use-editor-layout";
import { releasePointerFocus } from "@/editor/focus";
import { toolbarPlan } from "@/editor/toolbar";
import type { ToolbarActionKey } from "@/editor/toolbar";
import { useEditorUiStore } from "@/stores/editor-ui";

const { t } = useI18n();
const layout = useEditorLayout();
const actions = useEditorActions();
const editorUi = useEditorUiStore();

const plan = computed(() => toolbarPlan(layout.value));

function resolve(groups: ToolbarActionKey[][]): ToolbarAction[][] {
  return groups.map(group => group.map(key => actions.value[key]));
}

const barGroups = computed(() => resolve(plan.value.bar));
const menuGroups = computed(() => resolve(plan.value.menu));

const moreButton = useTemplateRef<QBtn>("moreButton");
/** The About dialog was opened with the keyboard, from the menu. */
let aboutFromKeyboard = false;

function runFromMenu(action: ToolbarAction, event: Event): void {
  if (action.key === "about") {
    // A click made with the keyboard has no click count.
    aboutFromKeyboard = event instanceof MouseEvent && event.detail === 0;
  }
  action.run();
}

// The entry that opened the About dialog is gone with the menu: once the
// dialog is closed, the focus of a keyboard user goes back to the button of
// the menu instead of the top of the window. After a pointer click the
// focus is given up on purpose (see releasePointerFocus).
watch(
  () => editorUi.aboutDialogOpen,
  async open => {
    if (open || !aboutFromKeyboard) return;
    aboutFromKeyboard = false;
    await nextTick();
    const button: unknown = moreButton.value?.$el;
    const active = document.activeElement;
    // The focus is still in the dialog, which is on its way out, or nowhere.
    // A focus the user moved elsewhere meanwhile is left where it is.
    if (
      button instanceof HTMLElement &&
      (active === null ||
        active === document.body ||
        active.closest(".about-dialog") !== null)
    ) {
      button.focus();
    }
  }
);

/** The label of an action, with what its dot stands for. */
function described(action: ToolbarAction): string {
  return action.attention
    ? `${action.label} – ${t("editor.project.unsavedChanges")}`
    : action.label;
}

// The photos button is always in the bar, and About does nothing that
// lasts: only the document actions of the menu can be busy or have
// something waiting.
const menuBusy = computed(() =>
  menuGroups.value.flat().some(action => action.busy)
);
const menuAttention = computed(() =>
  menuGroups.value.flat().some(action => action.attention)
);
const moreLabel = computed(() =>
  menuAttention.value
    ? `${t("editor.toolbar.more")} – ${t("editor.project.unsavedChanges")}`
    : t("editor.toolbar.more")
);
</script>

<style scoped lang="scss">
// An empty badge is a pill: made a dot, small enough not to hide the icon.
// On the corner of the icon, inside the round button: the offsets of a
// floating badge are those of a pill that overhangs a square button, and
// leave the dot at the top edge of the bar, away from its button.
.editor-toolbar__dot {
  top: 6px;
  right: 6px;
  min-width: 10px;
  min-height: 10px;
  padding: 0;
}
</style>
