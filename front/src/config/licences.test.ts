import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  androidArtefacts,
  androidClasspathInputs,
  androidInputs,
  androidNotices,
  ASSETS,
  buildLicences,
  licencesGuard,
  NOT_SHIPPED,
  productionDependencies,
  SHIPPED_WITH
} from "../../scripts/licences";
import { licenceText, loadLicences } from "./licences";
import type { LicenceData } from "./licences";
import committed from "./third-party-licences.json";

const HOW_TO_FIX =
  'src/config/third-party-licences.json is stale: run "yarn licences" in front/ and commit the file';

const FRONT_DIR = fileURLToPath(new URL("../..", import.meta.url));
const CAPACITOR_DIR = `${FRONT_DIR}src-capacitor`;
const ANDROID_DIR = `${CAPACITOR_DIR}/android`;

const data: LicenceData = committed;
const byName = new Map(data.components.map(entry => [entry.name, entry]));

function installedVersion(root: string, name: string): string {
  const file = `${root}/node_modules/${name}/package.json`;
  return (JSON.parse(readFileSync(file, "utf8")) as { version: string })
    .version;
}

/** Compares two versions made of numbers and dots; other parts are ignored. */
function compareVersions(a: string, b: string): number {
  const parts = (version: string): number[] =>
    version.split(/[.-]/).map(part => Number.parseInt(part, 10) || 0);
  const [left, right] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

describe("third-party licences", () => {
  it("is what the generator writes from the installed packages", () => {
    expect(data, HOW_TO_FIX).toEqual(buildLicences());
  });

  it("names every production dependency of package.json, at its installed version", () => {
    const dependencies = productionDependencies(FRONT_DIR);
    expect(dependencies.length).toBeGreaterThan(0);
    for (const name of dependencies) {
      const entry = byName.get(name);
      expect(entry, `${name} is missing. ${HOW_TO_FIX}`).toBeDefined();
      expect(entry?.version, `${name}. ${HOW_TO_FIX}`).toBe(
        installedVersion(FRONT_DIR, name)
      );
    }
  });

  it("names every Capacitor package of the Android app, at its installed version, and not the tools of the build", () => {
    for (const name of productionDependencies(CAPACITOR_DIR)) {
      if (name in NOT_SHIPPED) {
        expect(byName.has(name), name).toBe(false);
        continue;
      }
      expect(byName.get(name)?.version, `${name}. ${HOW_TO_FIX}`).toBe(
        installedVersion(CAPACITOR_DIR, name)
      );
    }
  });

  it("names what ships inside a dependency or comes from the build", () => {
    for (const { name } of SHIPPED_WITH) {
      expect(byName.has(name), `${name}. ${HOW_TO_FIX}`).toBe(true);
    }
  });

  it("names the fonts of the text tool under the SIL Open Font License, with their notice", () => {
    for (const name of [
      "@fontsource/roboto",
      "@fontsource/noto-serif",
      "@fontsource/caveat"
    ]) {
      const entry = byName.get(name);
      expect(entry?.licence, name).toBe("OFL-1.1");
      expect(entry?.text, name).toBe("OFL-1.1");
      expect(entry?.copyright.join(" "), name).toMatch(/Project Authors/);
    }
    expect(licenceText(data, "OFL-1.1")).toContain("SIL OPEN FONT LICENSE");
  });

  it("names the fonts of @quasar/extras under the licence and the notice of the font files", () => {
    expect(ASSETS.length).toBeGreaterThan(0);
    for (const asset of ASSETS) {
      const entry = byName.get(asset.name);
      expect(entry?.licence, asset.name).toBe(asset.licence);
      expect(entry?.text, asset.name).toBe(asset.licence);
      expect(entry?.copyright.join(" "), asset.name).toMatch(
        /^Copyright \d{4} /
      );
    }
    // Roboto is the font of Google Fonts, as the one of the text tool is.
    const roboto = byName.get(
      ASSETS.find(asset => asset.extra === "roboto-font")?.name ?? ""
    );
    expect(roboto?.licence).toBe("OFL-1.1");
    expect(roboto?.copyright).toEqual([
      "Copyright 2011 The Roboto Project Authors (https://github.com/googlefonts/roboto-classic)"
    ]);
    expect(byName.get("@fontsource/roboto")?.copyright.join(" ")).toContain(
      roboto?.copyright[0]
    );
    expect(licenceText(data, "Apache-2.0")).toContain(
      "Apache License Version 2.0"
    );
  });

  it("shows the zlib notice of pako beside its MIT licence", () => {
    const pako = byName.get("pako");
    expect(pako?.licence).toBe("MIT AND Zlib");
    expect(pako?.copyright.join(" ")).toContain("Jean-loup Gailly");
    const text = licenceText(data, pako?.text ?? "");
    expect(text).toContain("Permission is hereby granted, free of charge");
    expect(text).toContain("This software is provided 'as-is'");
  });

  it("reproduces the NOTICE of Apache Cordova", () => {
    expect(byName.get("Apache Cordova for Android")?.copyright).toContain(
      "This product includes software developed at The Apache Software Foundation (http://www.apache.org/)."
    );
  });

  it("gives every component a licence, and its text unless it is not open source", () => {
    for (const entry of data.components) {
      expect(entry.name, entry.name).not.toBe("");
      expect(entry.licence, entry.name).not.toBe("");
      if (entry.text === null) {
        expect(entry.licence, entry.name).not.toMatch(/MIT|OFL|Apache|BSD|ISC/);
      } else {
        expect(licenceText(data, entry.text), entry.name).not.toBe("");
      }
      for (const part of entry.embedded) {
        expect(licenceText(data, part.text), part.name).not.toBe("");
      }
      // A version of its own, or those of the artefacts it stands for.
      expect(entry.version === null, entry.name).toBe(
        entry.includes.length > 0
      );
    }
  });

  it("gives a copyright line to everything under a licence that asks for the notice to be kept", () => {
    for (const entry of data.components) {
      if (/MIT|OFL|BSD|ISC/.test(entry.licence)) {
        expect(entry.copyright.length, entry.name).toBeGreaterThan(0);
      }
      // Other lines are the attribution notices that go with them.
      if (entry.copyright.length > 0) {
        expect(entry.copyright.join("\n"), entry.name).toMatch(/copyright/i);
      }
      for (const line of entry.copyright) expect(line.trim()).toBe(line);
    }
  });

  it("stores every text and every paragraph once, and none that nothing uses", () => {
    const texts = Object.values(data.texts).map(text => text.join());
    expect(new Set(texts).size).toBe(texts.length);
    const used = new Set(
      data.components.flatMap(entry => [
        entry.text,
        ...entry.embedded.map(part => part.text)
      ])
    );
    expect(Object.keys(data.texts).filter(key => !used.has(key))).toEqual([]);
    expect(new Set(data.paragraphs).size).toBe(data.paragraphs.length);
    expect(
      new Set(Object.values(data.texts).flat()).size,
      "paragraphs in use"
    ).toBe(data.paragraphs.length);
    // One text for the 29 MIT packages, one for Apache-2.0, one for the OFL.
    for (const licence of ["MIT", "Apache-2.0", "OFL-1.1"]) {
      expect(
        data.components.filter(entry => entry.licence === licence).length,
        licence
      ).toBeGreaterThan(1);
      expect(
        new Set(
          data.components
            .filter(entry => entry.licence === licence)
            .map(entry => entry.text)
        ),
        licence
      ).toEqual(new Set([licence]));
    }
    // What the app itself is built with is 25 kB; the rest is the notices
    // of the software inside Google Play services, the two long ones
    // (J2ObjC, Kotlin) above all. A list that doubles is a mistake.
    expect(JSON.stringify(data).length).toBeLessThan(260_000);
  });

  it("reproduces the notices of the open-source software inside Google Play services", () => {
    const play = byName.get("Google Play services");
    const names = play?.embedded.map(part => part.name) ?? [];
    expect(new Set(names).size).toBe(names.length);
    // Licences that ask for their notice to go with the binary.
    const text = (name: string): string =>
      licenceText(
        data,
        play?.embedded.find(part => part.name === name)?.text ?? ""
      );
    expect(text("Protocol Buffers for Go v2")).toMatch(
      /^Copyright \(c\) 2018 The Go Authors[\s\S]*Redistributions in binary form must reproduce/
    );
    expect(text("Animal Sniffer")).toMatch(
      /Copyright \(c\) 2008 Kohsuke Kawaguchi[\s\S]*Permission is hereby granted/
    );
    expect(text("JSR 305")).toContain("JSR305 expert group");
    // The same Apache text as everything else under that licence.
    expect(play?.embedded.find(part => part.name === "Dagger")?.text).toBe(
      "Apache-2.0"
    );
    for (const entry of data.components) {
      if (entry !== play) expect(entry.embedded, entry.name).toEqual([]);
    }
  });

  it("lists the components once each, in alphabetical order", () => {
    const names = data.components.map(entry => entry.name.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
    expect(names).toEqual(names.toSorted());
  });

  it("is what the app loads", async () => {
    expect(await loadLicences()).toEqual(data);
  });
});

describe("licence guard of the production build", () => {
  function check(moduleIds: string[]): string | null {
    let failure: string | null = null;
    licencesGuard().generateBundle.call(
      {
        error(message: string): never {
          failure = message;
          throw new Error(message);
        }
      },
      {},
      { "assets/a.js": { moduleIds }, "assets/a.css": {} }
    );
    return failure;
  }

  it("accepts a bundle made of the app and of listed packages", () => {
    expect(
      check([
        "\0vite/preload-helper.js",
        "/repo/front/src/pages/index.vue?vue&type=script",
        "\0plugin-vue:export-helper",
        "\0rolldown/runtime.js",
        "/repo/front/node_modules/quasar/src/components/dialog/QDialog.js",
        "/repo/front/node_modules/@vue/shared/dist/shared.esm-bundler.js",
        "/repo/front/src-capacitor/node_modules/@capacitor/core/dist/index.js"
      ])
    ).toBeNull();
  });

  it("refuses a bundle with code of a package that is not listed, and says what to run", () => {
    expect(() =>
      check([
        "/repo/front/node_modules/quasar/dist/quasar.js",
        "/repo/front/node_modules/left-pad/index.js",
        "/repo/front/node_modules/a/node_modules/@scope/nested/index.js"
      ])
    ).toThrow(/@scope\/nested, left-pad.*yarn licences/);
  });
});

describe("Android runtime classpath", () => {
  const artefacts = androidArtefacts();
  const HOW_TO_REFRESH =
    'scripts/android-runtime-classpath.txt is stale: run "yarn licences:android" in front/ (JAVA_HOME and ANDROID_HOME set, see the top of that file) and commit the three files it writes';

  /** `implementation "group:artefact:version"` of the app, variables resolved. */
  function declared(): { group: string; artefact: string; version: string }[] {
    const variables = new Map(
      [
        ...readFileSync(`${ANDROID_DIR}/variables.gradle`, "utf8").matchAll(
          /(\w+)\s*=\s*'([^']+)'/g
        )
      ].map(match => [match[1] ?? "", match[2] ?? ""])
    );
    return [
      ...readFileSync(`${ANDROID_DIR}/app/build.gradle`, "utf8").matchAll(
        /^\s*implementation "([\w.-]+):([\w.-]+):(\$?[\w.-]+)"/gm
      )
    ].map(match => {
      const version = match[3] ?? "";
      return {
        group: match[1] ?? "",
        artefact: match[2] ?? "",
        version: version.startsWith("$")
          ? (variables.get(version.slice(1)) ?? "")
          : version
      };
    });
  }

  it("holds every library the app module declares, at that version or the newer one Gradle chose", () => {
    const libraries = declared();
    expect(libraries.map(library => library.artefact)).toContain(
      "play-services-auth"
    );
    for (const library of libraries) {
      const name = `${library.group}:${library.artefact}`;
      const found = artefacts.find(
        entry =>
          entry.group === library.group && entry.artefact === library.artefact
      );
      expect(found, `${name}. ${HOW_TO_REFRESH}`).toBeDefined();
      expect(library.version, name).not.toBe("");
      expect(
        compareVersions(found?.version ?? "0", library.version),
        `${name} ${library.version}. ${HOW_TO_REFRESH}`
      ).toBeGreaterThanOrEqual(0);
    }
  });

  it("was resolved for the installed Capacitor packages and the versions of variables.gradle", () => {
    expect(androidClasspathInputs(), HOW_TO_REFRESH).toBe(androidInputs());
  });

  it("has had each of its artefacts read for embedded notices, those of Google Play services found", () => {
    const captured = androidNotices();
    const ids = artefacts.map(
      ({ group, artefact, version }) => `${group}:${artefact}:${version}`
    );
    expect(Object.keys(captured.artefacts).toSorted(), HOW_TO_REFRESH).toEqual(
      ids.toSorted()
    );
    const embedded = new Set(
      byName.get("Google Play services")?.embedded.map(part => part.name)
    );
    for (const id of ids.filter(id =>
      id.startsWith("com.google.android.gms:")
    )) {
      const names = Object.keys(captured.artefacts[id] ?? {});
      expect(names.length, `${id}. ${HOW_TO_REFRESH}`).toBeGreaterThan(0);
      for (const name of names) {
        expect(embedded.has(name), `${name} of ${id}. ${HOW_TO_FIX}`).toBe(
          true
        );
      }
    }
  });

  it("is in the list of the app, artefact by artefact", () => {
    const listed = new Set(
      data.components.flatMap(entry => [
        ...entry.includes,
        ...(entry.version === null ? [] : [entry.version])
      ])
    );
    for (const { artefact, version } of artefacts) {
      if (artefact.endsWith("-bom")) continue;
      expect(
        listed.has(`${artefact} ${version}`) || listed.has(version),
        `${artefact} ${version}. ${HOW_TO_FIX}`
      ).toBe(true);
    }
  });
});
