import type messages from ".";

/**
 * The language of the app: the first language of the device's list that the
 * app speaks, English when it speaks none of them.
 *
 * The whole list counts, not its first entry alone: ["de-DE", "fr-FR"] is
 * French, because the user reads it and never asked for English.
 */
export function detectLocale(
  languages: readonly string[] = navigator.languages ?? []
): keyof typeof messages {
  for (const tag of languages) {
    // The language alone, whatever the region and however it is written:
    // "fr-CA", "FR-fr" and "fr_FR" are all French.
    const language = tag.toLowerCase().split(/[-_]/)[0];
    if (language === "fr") return "fr";
    if (language === "en") return "en-US";
  }
  return "en-US";
}
