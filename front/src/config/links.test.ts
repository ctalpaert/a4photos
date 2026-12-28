import { describe, expect, it } from "vitest";

import messages from "@/i18n";

import { appLinks, SOURCE_CODE_URL, WEBSITE_URL } from "./links";

describe("appLinks", () => {
  it("links the French interface to the French pages", () => {
    expect(appLinks("fr")).toEqual({
      privacyPolicy: "https://ctalpaert.github.io/a4photos/fr/privacy/",
      website: "https://ctalpaert.github.io/a4photos/fr/",
      sourceCode: "https://github.com/ctalpaert/a4photos"
    });
  });

  it("links the English interface to the English pages", () => {
    expect(appLinks("en-US")).toEqual({
      privacyPolicy: "https://ctalpaert.github.io/a4photos/privacy/",
      website: "https://ctalpaert.github.io/a4photos/",
      sourceCode: "https://github.com/ctalpaert/a4photos"
    });
  });

  it("goes by the language, whatever the region and the way it is written", () => {
    for (const locale of ["fr-CH", "fr-FR", "fr_CA", "FR"]) {
      expect(appLinks(locale).website).toBe(`${WEBSITE_URL}fr/`);
    }
  });

  it("falls back to English for every other language", () => {
    // "fro" (Old French) and "frr" (Northern Frisian) are not French.
    for (const locale of ["en", "en-GB", "de", "de-CH", "fro", "frr", ""]) {
      expect(appLinks(locale).website).toBe(WEBSITE_URL);
      expect(appLinks(locale).privacyPolicy).toBe(`${WEBSITE_URL}privacy/`);
    }
  });

  it("has a set of links for every language of the interface", () => {
    for (const locale of Object.keys(messages)) {
      const links = appLinks(locale);
      const home =
        locale === "en-US" ? WEBSITE_URL : `${WEBSITE_URL}${locale}/`;
      expect(links.website, locale).toBe(home);
      expect(links.privacyPolicy, locale).toBe(`${home}privacy/`);
    }
  });

  it("only gives https addresses without a query, which carry nothing about the user", () => {
    for (const locale of ["en-US", "fr"]) {
      for (const address of Object.values(appLinks(locale))) {
        const url = new URL(address);
        expect(url.protocol).toBe("https:");
        expect(url.search).toBe("");
        expect(url.hash).toBe("");
        expect(url.username).toBe("");
      }
    }
  });

  it("keeps the website and the source code on their two hosts", () => {
    expect(new URL(WEBSITE_URL).host).toBe("ctalpaert.github.io");
    expect(WEBSITE_URL.endsWith("/")).toBe(true);
    expect(new URL(SOURCE_CODE_URL).host).toBe("github.com");
  });
});
