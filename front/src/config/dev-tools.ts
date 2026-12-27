/**
 * Aids for development and device tests (the sample photo): on with
 * `quasar dev` and in a debug build, which is what gets installed on a test
 * device; off in a release build.
 */
export const DEV_TOOLS: boolean = import.meta.env.QUASAR_DEBUG;

/**
 * The mark of a build with the development aids on, written on the root
 * element of the page. The production build removes this block, text
 * included: the release script (scripts/release-android.sh) refuses a web
 * bundle that still contains the text. Keep the two in step.
 */
if (DEV_TOOLS) {
  document.documentElement.dataset.devTools = "a4photos:dev-tools-enabled";
}
