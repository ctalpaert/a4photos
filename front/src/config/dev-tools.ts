/**
 * Aids for development and device tests (the sample photo): on with
 * `quasar dev` and in a debug build, which is what gets installed on a test
 * device; off in a release build.
 */
export const DEV_TOOLS: boolean = import.meta.env.QUASAR_DEBUG;
