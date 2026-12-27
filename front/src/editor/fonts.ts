import "@fontsource/roboto/400.css";
import "@fontsource/roboto/400-italic.css";
import "@fontsource/roboto/700.css";
import "@fontsource/roboto/700-italic.css";
import "@fontsource/noto-serif/400.css";
import "@fontsource/noto-serif/400-italic.css";
import "@fontsource/noto-serif/700.css";
import "@fontsource/noto-serif/700-italic.css";
import "@fontsource/caveat/400.css";
import "@fontsource/caveat/700.css";

import type { FontFamily, TextItem } from "./types";

export interface FontFamilyOption {
  value: FontFamily;
  /** Display name. Font names are proper nouns: they are not translated. */
  label: string;
  /** False when the family ships no italic face. */
  italic: boolean;
}

export const FONT_FAMILIES: readonly FontFamilyOption[] = [
  { value: "Roboto", label: "Roboto", italic: true },
  { value: "Noto Serif", label: "Noto Serif", italic: true },
  { value: "Caveat", label: "Caveat", italic: false }
];

const WEIGHTS = [400, 700] as const;

let loading: Promise<void> | undefined;

/**
 * Resolves once every bundled face is usable. Canvas text is measured with
 * whatever font is available at that moment, so text must not be laid out
 * before this settles.
 */
export function ensureFontsLoaded(): Promise<void> {
  loading ??= Promise.allSettled(
    FONT_FAMILIES.flatMap(({ value, italic }) =>
      WEIGHTS.flatMap(weight =>
        (italic ? ["normal", "italic"] : ["normal"]).map(style =>
          document.fonts.load(`${style} ${weight} 16px "${value}"`)
        )
      )
    )
    // A face that fails to load falls back to a system font: the editor must
    // still start, so failures are not propagated.
  ).then(() => undefined);
  return loading;
}

/** CSS font shorthand of the face a text item is drawn with, at a nominal size. */
export function fontSpec(
  item: Pick<TextItem, "fontFamily" | "bold" | "italic">
): string {
  return `${item.italic ? "italic" : "normal"} ${item.bold ? 700 : 400} 16px "${item.fontFamily}"`;
}

/**
 * Resolves once the faces this text needs are usable, including the
 * unicode-range subsets for its own characters: a font ships as one file per
 * script, and ensureFontsLoaded only brings the one that covers Latin. The
 * editor lays a text out again when another file arrives; a page rendered
 * off screen is drawn once, so it has to wait for them. Never rejects: a
 * face that cannot be loaded falls back to a system font.
 */
export async function loadFontsFor(
  item: Pick<TextItem, "fontFamily" | "bold" | "italic" | "text">
): Promise<void> {
  await ensureFontsLoaded();
  await document.fonts.load(fontSpec(item), item.text).catch(() => []);
}
