import { defineBoot } from "#q-app";
import { Lang } from "quasar";
import type { QuasarLanguage } from "quasar";
import quasarEnUS from "quasar/lang/en-US";
import quasarFr from "quasar/lang/fr";
import { createI18n } from "vue-i18n";

import messages from "@/i18n";
import { detectLocale } from "@/i18n/detect-locale";

export type MessageLanguages = keyof typeof messages;
// 'en-US' is the master schema: every other locale must match its shape.
export type MessageSchema = (typeof messages)["en-US"];

/* eslint-disable @typescript-eslint/no-empty-object-type */
declare module "vue-i18n" {
  export interface DefineLocaleMessage extends MessageSchema {}
  export interface DefineDateTimeFormat {}
  export interface DefineNumberFormat {}
}
/* eslint-enable @typescript-eslint/no-empty-object-type */

/** Quasar's own texts (the buttons of its dialogs, its pickers), by locale. */
const QUASAR_PACKS: Record<MessageLanguages, QuasarLanguage> = {
  "en-US": quasarEnUS,
  fr: quasarFr
};

export default defineBoot(({ app }) => {
  const i18n = createI18n<{ message: MessageSchema }, MessageLanguages, false>({
    locale: detectLocale(),
    fallbackLocale: "en-US",
    legacy: false,
    messages
  });

  app.use(i18n);

  /**
   * One detection for the texts of the app, the texts of Quasar and the
   * language of the page: Lang.set also writes <html lang>, which screen
   * readers follow.
   */
  const apply = (): void => {
    const locale = detectLocale();
    if (i18n.global.locale.value !== locale) i18n.global.locale.value = locale;
    if (Lang.props.isoName !== QUASAR_PACKS[locale].isoName) {
      // Quasar types the same pack twice, and its two `formatNumber` differ.
      Lang.set(QUASAR_PACKS[locale] as Parameters<typeof Lang.set>[0]);
    }
  };

  apply();

  // The Android activity is not recreated when the language of the device
  // changes: configChanges in AndroidManifest.xml contains locale and
  // layoutDirection, and both are needed, as Android reports the two
  // together even between two left-to-right languages. The page reads the
  // language again when told, and when it comes back to the front.
  window.addEventListener("languagechange", apply);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") apply();
  });
});
