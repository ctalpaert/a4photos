import { defineBoot } from "#q-app";
import { createI18n } from "vue-i18n";

import messages from "@/i18n";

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

/** English unless the device language is French. */
export function detectLocale(
  languages: readonly string[] = navigator.languages
): MessageLanguages {
  const first = languages[0]?.toLowerCase() ?? "";
  return first === "fr" || first.startsWith("fr-") ? "fr" : "en-US";
}

export default defineBoot(({ app }) => {
  const i18n = createI18n<{ message: MessageSchema }, MessageLanguages>({
    locale: detectLocale(),
    fallbackLocale: "en-US",
    legacy: false,
    messages
  });

  app.use(i18n);
});
