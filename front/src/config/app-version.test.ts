import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { APP_VERSION, formatAppVersion, parseAppVersion } from "./app-version";

describe("parseAppVersion", () => {
  it("accepts a MAJOR.MINOR.PATCH name and a positive integer code", () => {
    expect(parseAppVersion("1.0.0", 1)).toEqual({ name: "1.0.0", code: 1 });
    expect(parseAppVersion("12.3.40", 217)).toEqual({
      name: "12.3.40",
      code: 217
    });
  });

  it.each([
    undefined,
    null,
    "",
    "1.0",
    "1.0.0.0",
    "v1.0.0",
    "1.0.0-beta",
    "01.0.0",
    1
  ])("refuses the name %j", name => {
    expect(() => parseAppVersion(name, 1)).toThrow(/version name/);
  });

  it.each([undefined, null, 0, -1, 1.5, Number.NaN, "1"])(
    "refuses the code %j",
    code => {
      expect(() => parseAppVersion("1.0.0", code)).toThrow(/version code/);
    }
  );
});

describe("formatAppVersion", () => {
  it("shows the name, then the build number", () => {
    expect(formatAppVersion({ name: "1.2.3", code: 45 })).toBe("1.2.3 (45)");
  });
});

describe("APP_VERSION", () => {
  it("is the version of package.json", () => {
    const packageJson = JSON.parse(
      readFileSync(new URL("../../package.json", import.meta.url), "utf8")
    ) as { version: string; a4photos: { versionCode: number } };

    expect(APP_VERSION).toEqual({
      name: packageJson.version,
      code: packageJson.a4photos.versionCode
    });
  });
});
