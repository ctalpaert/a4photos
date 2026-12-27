/**
 * The version of the app, as the About dialog shows it. The single source is
 * package.json: "version" is the name (MAJOR.MINOR.PATCH), and
 * "a4photos.versionCode" the build number, raised for every upload to Google
 * Play. quasar.config.ts hands both to the web code; Gradle reads the same two
 * fields for the Android versionName and versionCode.
 */
export interface AppVersion {
  /** The version users see, for example "1.0.0". */
  name: string;
  /** The build number: a positive integer. */
  code: number;
}

const VERSION_NAME_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

/** Checks the two values of the build; throws when one is missing or malformed. */
export function parseAppVersion(name: unknown, code: unknown): AppVersion {
  if (typeof name !== "string" || !VERSION_NAME_PATTERN.test(name)) {
    throw new Error(
      `the app version name must be MAJOR.MINOR.PATCH, found: ${String(name)}`
    );
  }
  if (typeof code !== "number" || !Number.isInteger(code) || code < 1) {
    throw new Error(
      `the app version code must be a positive integer, found: ${String(code)}`
    );
  }
  return { name, code };
}

/** "1.0.0 (1)": the name, then the build number. */
export function formatAppVersion(version: AppVersion): string {
  return `${version.name} (${version.code})`;
}

export const APP_VERSION: AppVersion = parseAppVersion(
  __APP_VERSION_NAME__,
  __APP_VERSION_CODE__
);
