/**
 * The public addresses the app links to, from its About dialog: the website
 * (home page and privacy policy, in English and in French) and the source
 * code. The only place where they are written.
 */

/** The home page in English; the other pages are under it. Ends with "/". */
export const WEBSITE_URL = "https://ctalpaert.github.io/a4photos/";

export const SOURCE_CODE_URL = "https://github.com/ctalpaert/a4photos";

/** The languages the website has pages in, besides English. */
const WEBSITE_LANGUAGES: readonly string[] = ["fr"];

export interface AppLinks {
  privacyPolicy: string;
  website: string;
  sourceCode: string;
}

/**
 * The links for a language of the interface ("fr", "fr-CH", "en-US"): the
 * pages of the website in that language where it has them, in English
 * otherwise. The source code has one address.
 */
export function appLinks(locale: string): AppLinks {
  const language = locale.toLowerCase().split(/[-_]/)[0] ?? "";
  const home = WEBSITE_LANGUAGES.includes(language)
    ? `${WEBSITE_URL}${language}/`
    : WEBSITE_URL;
  return {
    privacyPolicy: `${home}privacy/`,
    website: home,
    sourceCode: SOURCE_CODE_URL
  };
}
