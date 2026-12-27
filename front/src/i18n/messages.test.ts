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

  it("names the limit that was reached", () => {
    const english = translator("en-US");
    const french = translator("fr");
    expect(english("editor.limits.pages", { max: 200 })).toBe(
      "A document can have up to 200 pages."
    );
    expect(french("editor.limits.items", { max: 500 })).toBe(
      "Cette page est pleine (500 éléments). Supprimez-en ou utilisez une autre page."
    );
    // The number comes formatted for the language: see TextEditor.
    expect(
      english("editor.limits.text", {
        max: new Intl.NumberFormat("en-US").format(20_000)
      })
    ).toBe("This text has reached its maximum length (20,000 characters).");
    expect(
      french("editor.limits.text", {
        max: new Intl.NumberFormat("fr").format(20_000)
      })
    ).toBe("Ce texte a atteint sa longueur maximale (20\u202f000 caractères).");
  });

  it("picks the plural form from the count", () => {
    const english = translator("en-US");
    expect(english("photos.import.added", 1)).toBe("1 photo added");
    expect(english("photos.import.added", 3)).toBe("3 photos added");
    expect(english("photos.import.duplicates", 1)).toBe(
      "1 photo was already there"
    );

    const french = translator("fr");
    expect(french("photos.import.added", 1)).toBe("1 photo ajoutée");
    expect(french("photos.import.added", 3)).toBe("3 photos ajoutées");
    expect(french("photos.import.skipped", { max: 100 }, 2)).toBe(
      "Votre liste de photos est pleine (100 photos)\u00a0: 2 photos non ajoutées"
    );
    expect(french("photos.tile.used", 1)).toBe("Utilisée 1 fois");
    expect(french("photos.tile.used", 4)).toBe("Utilisée 4 fois");
    expect(french("photos.import.stopped", 1)).toBe(
      "Ajout arrêté\u00a0: 1 photo non ajoutée"
    );
    expect(french("photos.google.ignored", 2)).toBe(
      "2 éléments ne sont pas des photos et n’ont pas été ajoutés"
    );
    expect(french("photos.google.failed", 1)).toBe(
      "1 photo n’a pas pu être téléchargée"
    );
  });

  // Google's rules for the Photos APIs: the control that opens Google Photos
  // says what it does, and names the product in full.
  it("labels the Google Photos button with a verb and the full product name", () => {
    expect(translator("en-US")("photos.sources.google")).toBe(
      "Add from Google Photos"
    );
    expect(translator("fr")("photos.sources.google")).toBe(
      "Ajouter depuis Google Photos"
    );
  });
});

describe("typography", () => {
  const NBSP = "\u00a0";

  it.each(LOCALES)(
    "%s has curved apostrophes, curved quotes and a real ellipsis",
    locale => {
      for (const [key, message] of flatten(messages[locale])) {
        expect(message, key).not.toContain("'");
        expect(message, key).not.toContain("...");
        // English quotes are “ ”, French ones « ».
        expect(message, key).not.toContain('"');
      }
    }
  );

  it("en-US has no French quotes, and fr no English ones", () => {
    for (const [key, message] of flatten(messages["en-US"])) {
      expect(message, key).not.toMatch(/[«»]/);
    }
    for (const [key, message] of flatten(messages.fr)) {
      expect(message, key).not.toMatch(/[“”]/);
    }
  });

  it("fr puts a non-breaking space (U+00A0) before ? ! : ; % » and after «", () => {
    for (const [key, message] of flatten(messages.fr)) {
      for (const match of message.matchAll(/[?!:;%»]/g)) {
        expect(message[match.index - 1], `${key}: ${match[0]}`).toBe(NBSP);
      }
      for (const match of message.matchAll(/«/g)) {
        expect(message[match.index + 1], `${key}: «`).toBe(NBSP);
      }
    }
  });
});
