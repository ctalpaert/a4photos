<!--
  What the app is, who publishes it and under which terms: its version, the
  links to the privacy policy, the website and the source code, and the
  licences of the software and fonts it ships. Opened by the last entry of
  the "more" menu of the toolbar; closed by its cross, Escape, a press beside
  it and the Android back button, which is why it must never be persistent.

  Opening it asks nothing of the network: the icon is a file of the app, and
  the licences are a part of the bundle that is read when their list is first
  opened. The links leave the app: in the Android app Capacitor hands an
  address that is not the app's to the browser of the device, and in a
  browser they open in a new tab.
-->
<template>
  <!--
    Full screen on a phone, as the photo dialog is. no-refocus: the entry of
    the menu that opened it is gone with its menu; the toolbar gives the
    focus back to the menu button, for a keyboard user only.
  -->
  <q-dialog
    v-model="editorUi.aboutDialogOpen"
    class="about-dialog"
    :class="{ 'about-dialog--maximized': maximized }"
    :maximized="maximized"
    no-refocus
    :transition-show="maximized ? 'slide-up' : 'scale'"
    :transition-hide="maximized ? 'slide-down' : 'scale'"
    aria-labelledby="about-dialog-title"
  >
    <q-card class="about-dialog__card column no-wrap">
      <q-toolbar class="text-grey-8">
        <q-toolbar-title id="about-dialog-title">{{
          t("about.title")
        }}</q-toolbar-title>
        <q-btn
          flat
          round
          icon="close"
          :aria-label="t('common.close')"
          @click="editorUi.closeAboutDialog()"
        >
          <q-tooltip>{{ t("common.close") }}</q-tooltip>
        </q-btn>
      </q-toolbar>
      <q-separator />

      <!-- Reached with Tab, to be scrolled with the arrow keys. -->
      <div
        class="about-dialog__body col scroll"
        tabindex="0"
        role="region"
        aria-labelledby="about-dialog-title"
      >
        <div class="about-dialog__identity">
          <img
            class="about-dialog__icon"
            src="icons/favicon-128x128.png"
            alt=""
            width="56"
            height="56"
          />
          <div>
            <div class="text-h6">{{ t("app.name") }}</div>
            <div class="text-body2 text-grey-8">{{
              t("about.version", { version })
            }}</div>
          </div>
        </div>

        <p>{{ t("about.description") }}</p>
        <p>{{ t("about.publisher") }}</p>

        <!--
          Enter opens a link when the key goes down, as any link; Quasar
          clicks its items again when the key comes up, which would open the
          address twice: that second one is stopped here, before the item.
          The lists are not lists for a screen reader: their items are links
          and buttons, as in the menu of the toolbar.
        -->
        <nav :aria-label="t('about.links.label')" @keyup.enter.capture.stop>
          <q-list
            class="about-dialog__links"
            bordered
            separator
            role="presentation"
          >
            <q-item
              v-for="link in links"
              :key="link.href"
              :href="link.href"
              target="_blank"
              rel="noopener noreferrer"
              :aria-label="t('about.links.external', { name: link.label })"
            >
              <q-item-section class="text-primary">{{
                link.label
              }}</q-item-section>
              <q-item-section side>
                <q-icon name="open_in_new" size="18px" aria-hidden="true" />
              </q-item-section>
            </q-item>
          </q-list>
        </nav>

        <p class="q-mt-md">{{ t("about.privacy") }}</p>
        <p>{{ t("photos.google.privacy") }}</p>

        <q-expansion-item
          class="about-dialog__licences"
          :label="t('about.licences.title')"
          header-class="text-primary"
          @before-show="loadOnce"
        >
          <div
            v-if="licences === null"
            class="q-pa-md text-body2 text-grey-8"
            role="status"
          >
            <template v-if="failed">
              {{ t("about.licences.failed") }}
              <q-btn
                flat
                dense
                no-caps
                color="primary"
                padding="4px 8px"
                :label="t('about.licences.retry')"
                @click="load"
              />
            </template>
            <template v-else>{{ t("about.licences.loading") }}</template>
          </div>
          <template v-else>
            <p class="q-px-md q-pt-sm text-body2 text-grey-8">{{
              t("about.licences.intro")
            }}</p>
            <q-list separator role="presentation">
              <!-- Names, notices and licences are in English, as written. -->
              <q-expansion-item
                v-for="component in licences.components"
                :key="component.name"
                lang="en"
                :label="component.name"
                :caption="caption(component)"
                @before-show="shown.add(component.name)"
              >
                <!-- Drawn when first opened: forty texts are not, for one read. -->
                <template v-if="shown.has(component.name)">
                  <div class="about-dialog__notice text-caption text-grey-8">
                    <div v-for="line in component.copyright" :key="line">{{
                      line
                    }}</div>
                    <div v-if="component.includes.length > 0">
                      <span :lang="locale">{{
                        t("about.licences.includes")
                      }}</span>
                      <ul class="about-dialog__includes">
                        <li v-for="part in component.includes" :key="part">{{
                          part
                        }}</li>
                      </ul>
                    </div>
                    <pre
                      v-if="component.text !== null"
                      class="about-dialog__text"
                      >{{ licenceText(licences, component.text) }}</pre>
                    <div v-if="component.embedded.length > 0" :lang="locale">{{
                      t("about.licences.embedded")
                    }}</div>
                  </div>
                  <!-- The software inside the artefacts, each with its notice. -->
                  <q-list
                    v-if="component.embedded.length > 0"
                    class="about-dialog__embedded"
                    bordered
                    separator
                    role="presentation"
                  >
                    <q-expansion-item
                      v-for="part in component.embedded"
                      :key="part.name"
                      :label="part.name"
                      @before-show="
                        shown.add(embeddedKey(component, part.name))
                      "
                    >
                      <pre
                        v-if="shown.has(embeddedKey(component, part.name))"
                        class="about-dialog__notice about-dialog__text text-caption text-grey-8"
                        >{{ licenceText(licences, part.text) }}</pre>
                    </q-expansion-item>
                  </q-list>
                </template>
              </q-expansion-item>
            </q-list>
          </template>
        </q-expansion-item>

        <p class="q-mt-md q-mb-none text-caption text-grey-8">{{
          t("about.trademarks")
        }}</p>
      </div>
    </q-card>
  </q-dialog>
</template>

<script setup lang="ts">
import { computed, reactive, ref, shallowRef } from "vue";
import { useI18n } from "vue-i18n";

import { useEditorLayout } from "@/composables/use-editor-layout";
import { APP_VERSION, formatAppVersion } from "@/config/app-version";
import { licenceText, loadLicences } from "@/config/licences";
import type { LicenceComponent, LicenceData } from "@/config/licences";
import { appLinks } from "@/config/links";
import { useEditorUiStore } from "@/stores/editor-ui";

const { t, locale } = useI18n();
const editorUi = useEditorUiStore();
const layout = useEditorLayout();

/** Where the toolbar is the compact one of a phone. */
const maximized = computed(() => layout.value.compactToolbar);

const version = formatAppVersion(APP_VERSION);

const links = computed(() => {
  const addresses = appLinks(locale.value);
  return [
    { label: t("about.links.privacyPolicy"), href: addresses.privacyPolicy },
    { label: t("about.links.website"), href: addresses.website },
    { label: t("about.links.sourceCode"), href: addresses.sourceCode }
  ];
});

// Kept once read: the dialog can be opened again.
const licences = shallowRef<LicenceData | null>(null);
const failed = ref(false);
/** The components, and the software inside them, whose notice was opened. */
const shown = reactive(new Set<string>());

/** No name of a component has a line break in it. */
function embeddedKey(component: LicenceComponent, part: string): string {
  return `${component.name}\n${part}`;
}

async function load(): Promise<void> {
  failed.value = false;
  try {
    licences.value = await loadLicences();
  } catch {
    failed.value = true;
  }
}

function loadOnce(): void {
  if (licences.value === null) void load();
}

/** "3.5.22 · MIT", or the licence alone for a group of artefacts. */
function caption(component: LicenceComponent): string {
  return component.version === null
    ? component.licence
    : `${component.version} · ${component.licence}`;
}
</script>

<style scoped lang="scss">
.about-dialog__card {
  width: 520px;
  max-width: 100%;
}

// Full screen: clear of what a screen held in landscape has on its sides,
// as the photo dialog is.
.about-dialog--maximized .about-dialog__card {
  padding-right: var(--editor-safe-right, 0px);
  padding-left: var(--editor-safe-left, 0px);
}

.about-dialog__body {
  padding: 16px;

  p {
    margin-bottom: 12px;
  }

  // The ring of the buttons, drawn inside: the card clips what is outside.
  &:focus-visible {
    outline: 2px solid $primary;
    outline-offset: -2px;
  }
}

.about-dialog__identity {
  display: flex;
  gap: 16px;
  align-items: center;
  margin-bottom: 16px;
}

.about-dialog__icon {
  flex: none;
  border-radius: 12px;
}

.about-dialog__links,
.about-dialog__licences {
  border-radius: 4px;
}

.about-dialog__licences {
  border: 1px solid rgba(0, 0, 0, 0.12);
}

.about-dialog__notice {
  padding: 4px 16px 12px;
}

.about-dialog__embedded {
  margin: 0 16px 12px;
  border-radius: 4px;

  .about-dialog__text {
    margin: 0;
  }
}

.about-dialog__includes {
  padding-left: 20px;
  margin: 4px 0;
}

// The text of a licence, in the font of the app: its lines are paragraphs,
// folded to the width of the dialog.
.about-dialog__text {
  margin: 8px 0 0;
  font-family: inherit;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
</style>
