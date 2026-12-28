/**
 * The third-party software and fonts that ship in the app, with their
 * licences, for "Open-source licenses" in the About dialog. The data is
 * written by scripts/licences.ts ("yarn licences") and loaded when the list
 * is first opened: it is in a file of its own, which the start of the app
 * does not read.
 */

export interface LicenceComponent {
  /** The npm package, or the name of what is not one. */
  name: string;
  /** Null for a group of artefacts, which have theirs in `includes`. */
  version: string | null;
  /** An SPDX identifier or expression, or the name of the licence. */
  licence: string;
  /** The copyright and attribution lines, as their authors wrote them. */
  copyright: string[];
  /** Key of the licence text in `texts`; null when there is none to show. */
  text: string | null;
  /** The artefacts of a group, each with its version. */
  includes: string[];
  /**
   * The open-source software that the artefacts carry inside them, each
   * with the key of its notice in `texts`.
   */
  embedded: { name: string; text: string }[];
}

export interface LicenceData {
  components: LicenceComponent[];
  /**
   * The licence texts and notices, each a list of indexes in `paragraphs`:
   * a text is stored once whatever the number of its users, and so is a
   * paragraph that several texts have in common.
   */
  texts: Record<string, number[]>;
  paragraphs: string[];
}

export async function loadLicences(): Promise<LicenceData> {
  const module = await import("./third-party-licences.json");
  return module.default;
}

/** The text stored under a key, its paragraphs an empty line apart. */
export function licenceText(data: LicenceData, key: string): string {
  return (data.texts[key] ?? [])
    .map(paragraph => data.paragraphs[paragraph] ?? "")
    .join("\n\n");
}
