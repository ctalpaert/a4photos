import { describe, expect, it } from "vitest";
import { createI18n } from "vue-i18n";

import messages from ".";

type Locale = keyof typeof messages;
type MessageTree = { [key: string]: string | MessageTree };

const LOCALES = Object.keys(messages) as Locale[];

/** Every message of a locale, by its dotted key. */
function flatten(tree: MessageTree, prefix = ""): Map<string, string> {
  const flat = new Map<string, string>();
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") flat.set(path, value);
    else for (const entry of flatten(value, path)) flat.set(...entry);
  }
  return flat;
}

function tokens(message: string): string[] {
  return [...new Set(message.match(/\{\w+\}/g))].toSorted();
}

function pluralForms(message: string): number {
  return message.split(" | ").length;
}

const reference = flatten(messages["en-US"]);

function translator(locale: Locale) {
  return createI18n({ legacy: false, locale, messages }).global.t;
}

describe("messages", () => {
  it.each(LOCALES)("%s has every key of en-US and no other", locale => {
    expect([...flatten(messages[locale]).keys()].toSorted()).toEqual(
      [...reference.keys()].toSorted()
    );
  });

  it.each(LOCALES)(
    "%s uses the tokens and the plural forms of en-US",
    locale => {
      const flat = flatten(messages[locale]);
      for (const [key, english] of reference) {
        const message = flat.get(key) ?? "";
        expect(tokens(message), key).toEqual(tokens(english));
        expect(pluralForms(message), key).toBe(pluralForms(english));
      }
    }
  );

  it.each(LOCALES)(
    "%s leaves no token or plural separator in a rendered message",
    locale => {
      const t = translator(locale);
      for (const [key, english] of reference) {
        const named = Object.fromEntries(
          tokens(english).map(token => [token.slice(1, -1), "7"])
        );
        for (const count of [1, 3]) {
          const rendered = t(key, { ...named, count }, count);
          expect(rendered, key).not.toMatch(/[{}|]/);
          expect(rendered, key).not.toBe(key);
        }
      }
    }
  );

  it("fills the tokens of a message", () => {
    const values = { current: 2, total: 5 };
    expect(translator("en-US")("editor.pages.status", values)).toBe(
      "Page 2 of 5"
    );
    expect(translator("fr")("editor.pages.status", values)).toBe(
      "Page 2 sur 5"
    );
    expect(translator("fr")("editor.zoom.level", { percent: 150 })).toBe(
      "150 %"
    );
  });

  it("picks the plural form from the count", () => {
    const english = translator("en-US");
    expect(english("photos.import.added", 1)).toBe("1 photo added");
    expect(english("photos.import.added", 3)).toBe("3 photos added");

    const french = translator("fr");
    expect(french("photos.import.added", 1)).toBe("1 photo ajoutée");
    expect(french("photos.import.added", 3)).toBe("3 photos ajoutées");
    expect(french("photos.import.skipped", { max: 100 }, 2)).toBe(
      "Le bac est plein (100 photos) : 2 photos laissées de côté"
    );
    expect(french("photos.tile.used", 1)).toBe("Utilisée 1 fois");
    expect(french("photos.tile.used", 4)).toBe("Utilisée 4 fois");
  });
});
