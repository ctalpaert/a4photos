import { describe, expect, it } from "vitest";

import { detectLocale } from "./detect-locale";

describe("language of the app", () => {
  it.each([
    [["fr"], "fr"],
    [["fr-CA"], "fr"],
    [["fr-CH", "de-CH"], "fr"],
    [["FR-fr"], "fr"],
    [["fr_FR"], "fr"],
    // The first language the app speaks, not the first of the list.
    [["de-DE", "fr-FR"], "fr"],
    [["nl-BE", "fr-BE", "en"], "fr"],
    [["de", "en-GB", "fr"], "en-US"],
    [["en-US", "fr"], "en-US"],
    [["de"], "en-US"],
    [[], "en-US"],
    // Northern Frisian, not French.
    [["frr"], "en-US"]
  ] as const)("%j is %s", (languages, locale) => {
    expect(detectLocale(languages)).toBe(locale);
  });
});
