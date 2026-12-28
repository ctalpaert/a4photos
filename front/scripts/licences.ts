/**
 * Builds the list of the third-party software and fonts that ship in the app,
 * shown by "Open-source licenses" in the About dialog, and writes it to
 * src/config/third-party-licences.json. Run it as "yarn licences" after any
 * change of a dependency; src/config/licences.test.ts fails while the file is
 * stale, and the release build fails when a package is in the bundle
 * without being in the file (licencesGuard below, used by quasar.config.ts).
 *
 * Read from the installed packages, never typed: the versions, the licence
 * identifiers, the copyright lines and the licence texts; for the fonts of
 * @quasar/extras, the copyright notice that the font files themselves carry.
 * Kept by hand, in this file: which packages ship without being a dependency
 * of package.json (SHIPPED_WITH), the fonts of @quasar/extras (ASSETS), and
 * what the Gradle groups of the Android app are (ANDROID_GROUPS).
 *
 * The Android side is read from Gradle by "yarn licences:android", which
 * needs JAVA_HOME (JDK 21) and ANDROID_HOME and writes two files before the
 * list: scripts/android-runtime-classpath.txt, the artefacts packaged in the
 * app with the versions Gradle resolved, and
 * scripts/android-embedded-notices.json, the notices of the open-source
 * software that those artefacts carry inside them (Google Play services).
 * "yarn licences" reads those two files and needs neither Gradle nor Java.
 *
 * No import but Node's own: Node runs this file as it is.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliDecompressSync, inflateRawSync } from "node:zlib";

export interface LicenceComponent {
  /** The npm package, or a name given here for what is not one. */
  name: string;
  /** Null for a group of artefacts, which have theirs in `includes`. */
  version: string | null;
  /** An SPDX identifier or expression, or the name of the licence. */
  licence: string;
  /** The copyright and attribution lines, as their authors wrote them. */
  copyright: string[];
  /** Key of the licence text in `texts`; null when none has to be shown. */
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

/** What "yarn licences:android" reads in the artefacts of the classpath. */
export interface AndroidNotices {
  /**
   * The notices found in each artefact, by "group:artefact:version": their
   * names, each with the index of its text in `notices`. Every artefact of
   * the classpath is here, most of them with none.
   */
  artefacts: Record<string, Record<string, number>>;
  /** The distinct texts found under each name, as indexes in `paragraphs`. */
  notices: Record<string, number[][]>;
  paragraphs: string[];
}

const FRONT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CAPACITOR_DIR = join(FRONT_DIR, "src-capacitor");
const ANDROID_DIR = join(CAPACITOR_DIR, "android");
export const LICENCES_FILE = join(
  FRONT_DIR,
  "src/config/third-party-licences.json"
);
export const ANDROID_CLASSPATH_FILE = join(
  FRONT_DIR,
  "scripts/android-runtime-classpath.txt"
);
export const ANDROID_NOTICES_FILE = join(
  FRONT_DIR,
  "scripts/android-embedded-notices.json"
);

/** Dependencies that are tools of the build: none of their code ships. */
export const NOT_SHIPPED: Readonly<Record<string, string>> = {
  "@capacitor/cli": "the command line of Capacitor, used to build the app"
};

/**
 * Packages whose code is in the app without being a dependency of
 * package.json: the parts a dependency is made of, and the few lines the
 * build tools add to the bundle. `inside` names the dependency whose
 * published file already contains the package: the guard of the build cannot
 * see those, they are known by reading that file.
 */
export const SHIPPED_WITH: readonly {
  name: string;
  from: string;
  inside?: true;
}[] = [
  { name: "@vue/reactivity", from: "vue" },
  { name: "@vue/runtime-core", from: "vue" },
  { name: "@vue/runtime-dom", from: "vue" },
  { name: "@vue/shared", from: "vue" },
  { name: "@intlify/core-base", from: "vue-i18n" },
  { name: "@intlify/message-compiler", from: "vue-i18n" },
  { name: "@intlify/shared", from: "vue-i18n" },
  // dist/jszip.min.js: its own header names pako; lie (promises), immediate
  // and setimmediate are in it too. readable-stream is not: package.json
  // replaces it with an empty module for browsers.
  { name: "pako", from: "jszip", inside: true },
  { name: "lie", from: "jszip", inside: true },
  { name: "immediate", from: "jszip", inside: true },
  { name: "setimmediate", from: "jszip", inside: true },
  // Helpers written into the bundle: component wrappers, module preload,
  // the module runtime.
  { name: "@quasar/app-vite", from: "the build" },
  { name: "@vitejs/plugin-vue", from: "the build" },
  { name: "vite", from: "the build" },
  { name: "rolldown", from: "the build" }
];

/**
 * Where a package offers a choice of licences, the one the app takes.
 * jszip: "(MIT OR GPL-3.0-or-later)".
 */
const LICENCE_CHOICE: Readonly<Record<string, string>> = { jszip: "MIT" };

/**
 * Notices that a package carries in its source files and not in its licence
 * file. pako is "MIT AND Zlib": lib/zlib is a port of zlib, under the zlib
 * licence, whose notice is at the top of each of its files.
 */
const SOURCE_NOTICES: Readonly<
  Record<string, { file: string; heading: string }>
> = {
  pako: { file: "lib/zlib/adler32.js", heading: "lib/zlib (zlib License):" }
};

/**
 * The fonts of @quasar/extras that quasar.config.ts turns on ("extras"):
 * each has a licence of its own, which is not the one of the package.
 *
 * The font files are the authority, not the LICENSE file beside them: the
 * copyright lines are read in the fonts (name table), and a font that names
 * its licence must name the one declared here, or the script fails. That
 * file of roboto-font is still the Apache licence Roboto had before 2020;
 * the fonts it ships are the ones of Google Fonts, under the SIL Open Font
 * License, whose text is taken from @fontsource/roboto (the same font).
 */
export const ASSETS: readonly {
  extra: string;
  name: string;
  licence: string;
  /** The folder of the font files, in @quasar/extras. */
  fonts: string;
  /** The file of the licence text, in node_modules. */
  text: string;
}[] = [
  {
    extra: "roboto-font",
    name: "Roboto (font of the interface, from @quasar/extras)",
    licence: "OFL-1.1",
    fonts: "exports/roboto-font/web-font",
    text: "@fontsource/roboto/LICENSE"
  },
  {
    extra: "material-icons",
    name: "Material Icons (icon font, from @quasar/extras)",
    licence: "Apache-2.0",
    fonts: "exports/material-icons/web-font",
    text: "@quasar/extras/exports/material-icons/LICENSE"
  }
];

/** How a font names each licence, in its licence text or address. */
const FONT_LICENCE: Readonly<Record<string, RegExp>> = {
  "OFL-1.1":
    /open font licen[cs]e|openfontlicense\.org|scripts\.sil\.org\/OFL/i,
  "Apache-2.0": /apache licen[cs]e|apache\.org\/licenses/i
};

/**
 * The Gradle artefacts of the Android app, by group. None publishes its
 * licence file in a place this script can read: the licence is the one each
 * project declares (in its POM), the text of Apache-2.0 is taken from an
 * installed package, and the copyright lines are those of the projects'
 * source headers, without their years. The open-source software inside
 * Google Play services is not typed: see ANDROID_NOTICES_FILE.
 */
const ANDROID_GROUPS: readonly {
  groups: RegExp;
  name: string;
  licence: string;
  copyright: string[];
  /** False for what is not open source: listed, without a licence text. */
  text: boolean;
}[] = [
  {
    groups: /^androidx\./,
    name: "AndroidX (Android Jetpack) libraries",
    licence: "Apache-2.0",
    copyright: ["Copyright The Android Open Source Project"],
    text: true
  },
  {
    groups: /^org\.apache\.cordova$/,
    name: "Apache Cordova for Android",
    licence: "Apache-2.0",
    // The NOTICE file of cordova-android at its tag rel/14.0.1, which
    // Apache-2.0 (4.d) asks to reproduce; the published archive has none.
    copyright: [
      "Apache Cordova",
      "Copyright 2015-2020 The Apache Software Foundation",
      "This product includes software developed at The Apache Software Foundation (http://www.apache.org/)."
    ],
    text: true
  },
  {
    groups: /^com\.google\.android\.gms$/,
    name: "Google Play services",
    licence: "Android Software Development Kit License",
    copyright: ["Copyright Google LLC"],
    text: false
  },
  {
    groups: /^com\.google\.guava$/,
    name: "Guava ListenableFuture",
    licence: "Apache-2.0",
    copyright: ["Copyright The Guava Authors"],
    text: true
  },
  {
    groups: /^org\.jetbrains$/,
    name: "JetBrains annotations",
    licence: "Apache-2.0",
    copyright: ["Copyright JetBrains s.r.o."],
    text: true
  },
  {
    groups: /^org\.jspecify$/,
    name: "JSpecify",
    licence: "Apache-2.0",
    copyright: ["Copyright The JSpecify Authors"],
    text: true
  },
  {
    groups: /^org\.jetbrains\.kotlinx?$/,
    name: "Kotlin standard library and kotlinx.coroutines",
    licence: "Apache-2.0",
    copyright: [
      "Copyright JetBrains s.r.o. and Kotlin Programming Language contributors"
    ],
    text: true
  }
];

interface PackageJson {
  name: string;
  version: string;
  license?: unknown;
  dependencies?: Record<string, string>;
}

function readJson(file: string): PackageJson {
  return JSON.parse(readFileSync(file, "utf8")) as PackageJson;
}

/** The production dependencies of a package.json, by name. */
export function productionDependencies(root: string): string[] {
  return Object.keys(readJson(join(root, "package.json")).dependencies ?? {});
}

/** The folder of an installed package, looked for from the app first. */
function packageDir(name: string): string {
  for (const root of [FRONT_DIR, CAPACITOR_DIR]) {
    const dir = join(root, "node_modules", name);
    if (existsSync(join(dir, "package.json"))) return dir;
  }
  throw new Error(`licences: the package ${name} is not installed`);
}

/** Paragraphs on one line each, separated by an empty line. */
function paragraphs(text: string): string[] {
  return text
    .replaceAll("\r\n", "\n")
    .split(/\n[ \t]*\n/)
    .map(paragraph => paragraph.replaceAll(/\s+/g, " ").trim())
    .filter(paragraph => paragraph !== "");
}

/**
 * "Copyright (c) 2014 Someone", "Copyright 2011 Someone", "Original work
 * Copyright (C) 2011 by Someone": not the sentences of a licence that speak
 * of copyright.
 */
const COPYRIGHT_LINE = /copyright\s*(\(c\)|©|\d{4})/i;

/** The line without what Markdown puts around it ("#", "**"). */
function plain(line: string): string {
  return line.replaceAll(/^[\s#*>]+|[\s*]+$/g, "");
}

function copyrightLines(text: string): string[] {
  return text
    .split("\n")
    .map(plain)
    .filter(line => COPYRIGHT_LINE.test(line));
}

/**
 * The notice at the top of a source file, in "//" comments, from its first
 * "(C)" line: those lines, and the paragraphs of what follows them.
 */
function sourceNotice(file: string): { copyright: string[]; text: string[] } {
  const lines = readFileSync(file, "utf8").split("\n");
  const start = lines.findIndex(line => line.startsWith("// (C) "));
  const end = lines.findIndex(
    (line, index) => index > start && !line.startsWith("//")
  );
  if (start === -1 || end === -1) {
    throw new Error(`licences: no notice at the top of ${file}`);
  }
  const notice = lines
    .slice(start, end)
    .map(line => line.replace(/^\/\/ ?/, "").trim());
  const isCopyright = (line: string): boolean => line.startsWith("(C) ");
  return {
    copyright: notice.filter(isCopyright),
    text: paragraphs(
      notice
        .filter(line => !isCopyright(line))
        // The numbered conditions, one paragraph each.
        .map(line => (/^\d+\. /.test(line) ? `\n${line}` : line))
        .join("\n")
    )
  };
}

/** The permission notice of MIT, which is all that follows the copyright. */
const MIT_NOTICE =
  /Permission is hereby granted[\s\S]*?DEALINGS\s+IN\s+THE\s+SOFTWARE\.?/;

/**
 * The text to show for a licence file: the permission notice of an MIT
 * licence (the file of jszip also holds the GPL it offers as a choice), and
 * for the others the whole file without its copyright lines, which are shown
 * with each component.
 */
function licenceText(licence: string, raw: string, where: string): string[] {
  if (/\bMIT\b/.test(licence)) {
    const notice = MIT_NOTICE.exec(raw);
    if (!notice) {
      throw new Error(`licences: no MIT permission notice in ${where}`);
    }
    return paragraphs(notice[0]).map(plain);
  }
  return paragraphs(raw).filter(
    paragraph => !COPYRIGHT_LINE.test(plain(paragraph))
  );
}

/** The strings a WOFF2 font carries about itself, by name identifier. */
function fontNames(file: string): Map<number, string> {
  const font = readFileSync(file);
  if (font.toString("latin1", 0, 4) !== "wOF2") {
    throw new Error(`licences: ${file} is not a WOFF2 font`);
  }
  let at = 48;
  const base128 = (): number => {
    let value = 0;
    for (let i = 0; i < 5; i++) {
      const byte = font.readUInt8(at++);
      value = value * 128 + (byte & 127);
      if ((byte & 128) === 0) break;
    }
    return value;
  };
  // The table directory: where the "name" table is in the unpacked data.
  // 5, 10 and 11 are the numbers of "name", "glyf" and "loca".
  let offset = 0;
  let name: { offset: number; length: number } | null = null;
  for (let table = font.readUInt16BE(12); table > 0; table--) {
    const flags = font.readUInt8(at++);
    const tag = flags & 63;
    if (tag === 63) at += 4;
    const version = flags >> 6;
    let length = base128();
    const transformed =
      tag === 10 || tag === 11 ? version === 0 : version !== 0;
    if (transformed) length = base128();
    if (tag === 5) name = { offset, length };
    offset += length;
  }
  if (!name) throw new Error(`licences: no name table in ${file}`);
  const data = brotliDecompressSync(
    font.subarray(at, at + font.readUInt32BE(20))
  ).subarray(name.offset, name.offset + name.length);
  const names = new Map<number, string>();
  const strings = data.readUInt16BE(4);
  for (let record = 0; record < data.readUInt16BE(2); record++) {
    const entry = 6 + record * 12;
    const id = data.readUInt16BE(entry + 6);
    if (names.has(id)) continue;
    const start = strings + data.readUInt16BE(entry + 10);
    const bytes = data.subarray(start, start + data.readUInt16BE(entry + 8));
    // Platform 1 is the old Macintosh one, a byte a letter; the others
    // have two bytes a letter, the high one first.
    names.set(
      id,
      data.readUInt16BE(entry) === 1
        ? bytes.toString("latin1")
        : Buffer.from(bytes).swap16().toString("utf16le")
    );
  }
  return names;
}

/**
 * The copyright lines of the fonts of a folder (name 0), once each. Fails
 * when a font names a licence (names 13 and 14) that is not `licence`.
 */
function fontCopyright(dir: string, licence: string): string[] {
  const lines = new Set<string>();
  const files = readdirSync(dir).filter(file => file.endsWith(".woff2"));
  for (const file of files) {
    const names = fontNames(join(dir, file));
    const copyright = names.get(0)?.trim();
    if (copyright) lines.add(copyright);
    const said = [names.get(13), names.get(14)].filter(Boolean).join(" ");
    if (said !== "" && !FONT_LICENCE[licence]?.test(said)) {
      throw new Error(
        `licences: ${join(dir, file)} names its licence as "${said}", and scripts/licences.ts (ASSETS) says ${licence}`
      );
    }
  }
  if (lines.size === 0) {
    throw new Error(`licences: no font with a copyright notice in ${dir}`);
  }
  return [...lines];
}

function licenceFile(dir: string): string {
  const name = readdirSync(dir).find(file =>
    /^licen[cs]e(\.(md|markdown|txt))?$/i.test(file)
  );
  if (!name) throw new Error(`licences: no licence file in ${dir}`);
  return join(dir, name);
}

function licenceId(pkg: PackageJson): string {
  if (typeof pkg.license !== "string" || pkg.license === "") {
    throw new Error(`licences: ${pkg.name} declares no licence`);
  }
  return LICENCE_CHOICE[pkg.name] ?? pkg.license.replaceAll(/^\(|\)$/g, "");
}

/** The extras turned on in quasar.config.ts, comments left out. */
function quasarExtras(): string[] {
  const config = readFileSync(join(FRONT_DIR, "quasar.config.ts"), "utf8");
  const list = /\n\s*extras: \[([\s\S]*?)\n\s*\]/.exec(config);
  if (!list?.[1]) {
    throw new Error("licences: no extras list found in quasar.config.ts");
  }
  return list[1]
    .split("\n")
    .map(line => /^\s*["']([\w-]+)["']/.exec(line)?.[1])
    .filter(extra => extra !== undefined);
}

/** The lines of the classpath file that are not comments. */
function classpathLines(): string[] {
  return readFileSync(ANDROID_CLASSPATH_FILE, "utf8")
    .split("\n")
    .map(line => line.trim())
    .filter(line => line !== "" && !line.startsWith("#"));
}

/** "group:artifact:version" lines of the Gradle output kept in the repo. */
export function androidArtefacts(): {
  group: string;
  artefact: string;
  version: string;
}[] {
  return classpathLines().map(line => {
    const [group, artefact, version, ...rest] = line.split(":");
    if (!group || !artefact || !version || rest.length > 0) {
      throw new Error(`licences: unreadable line in the classpath: ${line}`);
    }
    return { group, artefact, version };
  });
}

/**
 * What decides the classpath besides app/build.gradle: the installed
 * versions of Capacitor and of its plugins, which bring most of the
 * artefacts, and the versions set in variables.gradle. Written in the
 * classpath file when it is captured; src/config/licences.test.ts fails when
 * it is no longer what is installed.
 */
export function androidInputs(): string {
  const versions = productionDependencies(CAPACITOR_DIR)
    .filter(name => !(name in NOT_SHIPPED))
    .toSorted()
    .map(name => {
      const file = join(CAPACITOR_DIR, "node_modules", name, "package.json");
      return `${name} ${readJson(file).version}`;
    });
  const variables = [
    ...readFileSync(join(ANDROID_DIR, "variables.gradle"), "utf8").matchAll(
      /^\s*(\w+)\s*=\s*(\S+)\s*$/gm
    )
  ]
    .map(match => `${match[1] ?? ""}=${match[2] ?? ""}`)
    .toSorted()
    .join(";");
  const hash = createHash("sha256").update(variables).digest("hex");
  return `${versions.join(", ")}, variables.gradle ${hash.slice(0, 12)}`;
}

const INPUTS_LINE = "# for: ";

/** The inputs the classpath file was captured for, as it says itself. */
export function androidClasspathInputs(): string | null {
  const line = readFileSync(ANDROID_CLASSPATH_FILE, "utf8")
    .split("\n")
    .find(entry => entry.startsWith(INPUTS_LINE));
  return line === undefined ? null : line.slice(INPUTS_LINE.length).trim();
}

export function androidNotices(): AndroidNotices {
  return JSON.parse(
    readFileSync(ANDROID_NOTICES_FILE, "utf8")
  ) as AndroidNotices;
}

/** JSON on lines, with each list of numbers on one line. */
function stringify(data: unknown): string {
  return `${JSON.stringify(data, null, 2).replaceAll(/\[[\d,\s]+\]/g, list =>
    list.replaceAll(/\s+/g, "").replaceAll(",", ", ")
  )}\n`;
}

/** The files of a zip archive (a .jar, an .aar), by name. */
function zipEntries(zip: Buffer): Map<string, () => Buffer> {
  // The end record is the last thing of the file, before a comment if any.
  let end = zip.length - 22;
  while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error("licences: not a zip archive");
  const entries = new Map<string, () => Buffer>();
  let at = zip.readUInt32LE(end + 16);
  for (let count = zip.readUInt16LE(end + 10); count > 0; count--) {
    const method = zip.readUInt16LE(at + 10);
    const size = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    const local = zip.readUInt32LE(at + 42);
    const name = zip.toString("utf8", at + 46, at + 46 + nameLength);
    entries.set(name, () => {
      const start =
        local +
        30 +
        zip.readUInt16LE(local + 26) +
        zip.readUInt16LE(local + 28);
      const data = zip.subarray(start, start + size);
      return method === 0 ? data : inflateRawSync(data);
    });
    at +=
      46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return entries;
}

/** The archive Gradle downloaded for an artefact; null when it has none. */
function gradleArchive(
  group: string,
  artefact: string,
  version: string
): Buffer | null {
  const home = process.env.GRADLE_USER_HOME ?? join(homedir(), ".gradle");
  const dir = join(
    home,
    "caches/modules-2/files-2.1",
    group,
    artefact,
    version
  );
  const files = existsSync(dir)
    ? readdirSync(dir).flatMap(hash =>
        readdirSync(join(dir, hash)).map(file => join(dir, hash, file))
      )
    : [];
  if (!files.some(file => file.endsWith(".pom"))) {
    throw new Error(
      `licences: ${group}:${artefact}:${version} is not in the Gradle cache (${dir}): build the Android app once, then run "yarn licences:android" again`
    );
  }
  // Some artefacts are a description only, which names the real one.
  const archive = files.find(
    file => /\.(aar|jar)$/.test(file) && !/-(sources|javadoc)\.jar$/.test(file)
  );
  return archive === undefined ? null : readFileSync(archive);
}

const CLASSPATH_HEADER = `# The release runtime classpath of the Android app: every Gradle artefact that
# is packaged in it, with the version Gradle resolved. Read by
# scripts/licences.ts for the "Open-source licenses" list of the About dialog.
#
# This file is the output of Gradle, not typed. Write it again after any
# change of a Gradle dependency, of Capacitor, of one of its plugins or of
# src-capacitor/android/variables.gradle: from front/, with JAVA_HOME (JDK 21)
# and ANDROID_HOME set,
#
#   yarn licences:android
#
# which runs "./gradlew -q :app:dependencies --configuration
# releaseRuntimeClasspath" and writes this file,
# scripts/android-embedded-notices.json and the list of the app. The
# Capacitor projects of that classpath (capacitor-android and the plugins)
# are npm packages: the script reads them from src-capacitor/package.json.
#
# The line below says what the classpath was resolved for; a test fails when
# it is no longer what is installed.
`;

/**
 * Asks Gradle for the classpath of the release app and reads, in the
 * artefacts of that classpath, the notices of the open-source software they
 * carry (third_party_licenses.json and .txt, in the archives of Google Play
 * services). Writes ANDROID_CLASSPATH_FILE and ANDROID_NOTICES_FILE.
 */
function captureAndroid(): void {
  const output = execFileSync(
    "./gradlew",
    ["-q", ":app:dependencies", "--configuration", "releaseRuntimeClasspath"],
    {
      cwd: ANDROID_DIR,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["ignore", "pipe", "inherit"]
    }
  );
  // "group:artefact:1.0", or "group:artefact:1.0 -> 1.2" where Gradle chose
  // another version than the one asked for.
  const lines = new Set<string>();
  for (const match of output.matchAll(
    /([\w.-]+:[\w.-]+):(\d[^ \n]*)(?: -> ([^ \n]+))?/g
  )) {
    lines.add(`${match[1] ?? ""}:${match[3] ?? match[2] ?? ""}`);
  }
  if (lines.size === 0) {
    throw new Error("licences: Gradle listed no artefact for the app");
  }
  const classpath = [...lines].toSorted();
  writeFileSync(
    ANDROID_CLASSPATH_FILE,
    `${CLASSPATH_HEADER}${INPUTS_LINE}${androidInputs()}\n${classpath.join("\n")}\n`
  );

  const pool = new Map<string, number>();
  const notices: Record<string, number[][]> = {};
  const artefacts: AndroidNotices["artefacts"] = {};
  const noticeFiles: string[] = [];
  for (const { group, artefact, version } of androidArtefacts()) {
    const id = `${group}:${artefact}:${version}`;
    const found: Record<string, number> = {};
    artefacts[id] = found;
    const archive = gradleArchive(group, artefact, version);
    if (archive === null) continue;
    const entries = zipEntries(archive);
    const classes = entries.get("classes.jar");
    for (const name of [
      ...entries.keys(),
      ...(classes ? zipEntries(classes()).keys() : [])
    ]) {
      if (/(^|\/)NOTICE(\.txt|\.md)?$/i.test(name)) {
        noticeFiles.push(`${id}: ${name}`);
      }
    }
    const index = entries.get("third_party_licenses.json");
    const text = entries.get("third_party_licenses.txt");
    if (!index || !text) continue;
    const bytes = text();
    const places = JSON.parse(index().toString("utf8")) as Record<
      string,
      { start: number; length: number }
    >;
    for (const name of Object.keys(places).toSorted()) {
      const place = places[name];
      if (!place) continue;
      const variant = paragraphs(
        bytes.toString("utf8", place.start, place.start + place.length)
      ).map(paragraph => {
        if (!pool.has(paragraph)) pool.set(paragraph, pool.size);
        return pool.get(paragraph) ?? 0;
      });
      const variants = (notices[name] ??= []);
      let at = variants.findIndex(known => known.join() === variant.join());
      if (at === -1) at = variants.push(variant) - 1;
      found[name] = at;
    }
  }
  const data: AndroidNotices = {
    artefacts,
    notices,
    paragraphs: [...pool.keys()]
  };
  writeFileSync(ANDROID_NOTICES_FILE, stringify(data));
  console.log(
    `${classpath.length} artefacts, ${Object.keys(notices).length} embedded notices: ${ANDROID_CLASSPATH_FILE}, ${ANDROID_NOTICES_FILE}`
  );
  if (noticeFiles.length > 0) {
    console.warn(
      `These artefacts carry a NOTICE file, which Apache-2.0 asks to reproduce: check that scripts/licences.ts (ANDROID_GROUPS) has its lines.\n  ${noticeFiles.join("\n  ")}`
    );
  }
}

const HOW_TO_CAPTURE =
  'run "yarn licences:android" (see the top of scripts/android-runtime-classpath.txt)';

/**
 * The notices of the software inside the artefacts of a group. Of the
 * texts found under one name in several artefacts (a library at several
 * versions), the ones wholly contained in another are left out.
 */
function embeddedNotices(
  captured: AndroidNotices,
  ids: string[]
): { name: string; text: string[] }[] {
  const byName = new Map<string, Set<number>>();
  for (const id of ids) {
    const found = captured.artefacts[id];
    if (!found) {
      throw new Error(
        `licences: scripts/android-embedded-notices.json does not have ${id}: ${HOW_TO_CAPTURE}`
      );
    }
    for (const [name, variant] of Object.entries(found)) {
      byName.set(name, (byName.get(name) ?? new Set()).add(variant));
    }
  }
  const result: { name: string; text: string[] }[] = [];
  const names = [...byName.keys()].toSorted((a, b) => {
    const [left, right] = [a.toLowerCase(), b.toLowerCase()];
    if (left !== right) return left < right ? -1 : 1;
    return a < b ? -1 : 1;
  });
  for (const name of names) {
    const variants = [...(byName.get(name) ?? [])]
      .toSorted((a, b) => a - b)
      .map(variant => captured.notices[name]?.[variant] ?? []);
    const kept = variants.filter(
      (variant, index) =>
        !variants.some((other, otherIndex) => {
          if (otherIndex === index) return false;
          const inOther = variant.every(paragraph => other.includes(paragraph));
          // Two texts made of the same paragraphs: the first one stays.
          const same = inOther && other.every(p => variant.includes(p));
          return same ? otherIndex < index : inOther;
        })
    );
    kept.forEach((variant, index) => {
      result.push({
        name: index === 0 ? name : `${name} (${index + 1})`,
        text: variant.map(paragraph => captured.paragraphs[paragraph] ?? "")
      });
    });
  }
  return result;
}

export function buildLicences(): LicenceData {
  const texts = new Map<string, string[]>();
  const keys = new Map<string, string>();
  /** The key of a text, the same for every component that has that text. */
  function textKey(name: string, text: string[]): string {
    const content = text.join("\n\n");
    const known = keys.get(content);
    if (known !== undefined) return known;
    const base = /\bMIT\b/.test(name) ? "MIT" : name;
    let key = base;
    for (let n = 2; texts.has(key); n++) key = `${base} (${n})`;
    texts.set(key, text);
    keys.set(content, key);
    return key;
  }

  const components: LicenceComponent[] = [];

  const packages = new Set([
    ...productionDependencies(FRONT_DIR),
    ...productionDependencies(CAPACITOR_DIR).filter(
      name => !(name in NOT_SHIPPED)
    ),
    ...SHIPPED_WITH.map(entry => entry.name)
  ]);
  for (const name of packages) {
    const dir = packageDir(name);
    const pkg = readJson(join(dir, "package.json"));
    const licence = licenceId(pkg);
    const file = licenceFile(dir);
    const raw = readFileSync(file, "utf8");
    // Above the permission notice of an MIT licence: the file of Vite goes on
    // with the licences of what Vite itself is built with, which is not in
    // the app.
    const notice = /\bMIT\b/.test(licence) ? MIT_NOTICE.exec(raw) : null;
    const copyright = copyrightLines(notice ? raw.slice(0, notice.index) : raw);
    if (copyright.length === 0) {
      throw new Error(`licences: no copyright line in ${file}`);
    }
    const text = licenceText(licence, raw, file);
    const extra = SOURCE_NOTICES[name];
    if (extra) {
      const source = sourceNotice(join(dir, extra.file));
      copyright.push(...source.copyright);
      text.push(extra.heading, ...source.text);
    }
    components.push({
      name,
      version: pkg.version,
      licence,
      copyright,
      text: textKey(licence, text),
      includes: [],
      embedded: []
    });
  }

  const extrasDir = packageDir("@quasar/extras");
  const extrasVersion = readJson(join(extrasDir, "package.json")).version;
  for (const extra of quasarExtras()) {
    const asset = ASSETS.find(entry => entry.extra === extra);
    if (!asset) {
      throw new Error(
        `licences: quasar.config.ts turns on "${extra}", which scripts/licences.ts (ASSETS) does not know`
      );
    }
    const file = join(FRONT_DIR, "node_modules", asset.text);
    const raw = readFileSync(file, "utf8");
    components.push({
      name: asset.name,
      version: extrasVersion,
      licence: asset.licence,
      copyright: fontCopyright(join(extrasDir, asset.fonts), asset.licence),
      text: textKey(asset.licence, licenceText(asset.licence, raw, file)),
      includes: [],
      embedded: []
    });
  }

  const captured = androidNotices();
  const classpath = androidArtefacts();
  const capturedFor = Object.keys(captured.artefacts).toSorted();
  const wanted = classpath
    .map(({ group, artefact, version }) => `${group}:${artefact}:${version}`)
    .toSorted();
  if (capturedFor.join() !== wanted.join()) {
    throw new Error(
      `licences: scripts/android-embedded-notices.json was not read from the artefacts of scripts/android-runtime-classpath.txt: ${HOW_TO_CAPTURE}`
    );
  }
  const artefacts = classpath
    // A list of versions, without code.
    .filter(({ artefact }) => !artefact.endsWith("-bom"));
  for (const { group } of artefacts) {
    if (!ANDROID_GROUPS.some(entry => entry.groups.test(group))) {
      throw new Error(
        `licences: scripts/licences.ts (ANDROID_GROUPS) does not know the Gradle group ${group}`
      );
    }
  }
  const apache = texts.has("Apache-2.0");
  for (const entry of ANDROID_GROUPS) {
    const members = artefacts.filter(({ group }) => entry.groups.test(group));
    const [first] = members;
    if (!first) continue;
    if (entry.text && (entry.licence !== "Apache-2.0" || !apache)) {
      throw new Error(`licences: no licence text for ${entry.name}`);
    }
    components.push({
      name: entry.name,
      version: members.length === 1 ? first.version : null,
      licence: entry.licence,
      copyright: entry.copyright,
      text: entry.text ? "Apache-2.0" : null,
      includes:
        members.length === 1
          ? []
          : members.map(member => `${member.artefact} ${member.version}`),
      embedded: embeddedNotices(
        captured,
        members.map(
          member => `${member.group}:${member.artefact}:${member.version}`
        )
      ).map(notice => ({
        name: notice.name,
        text: textKey(notice.name, notice.text)
      }))
    });
  }

  components.sort((a, b) =>
    a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1
  );
  const pool = new Map<string, number>();
  return {
    components,
    texts: Object.fromEntries(
      [...texts].map(([key, text]) => [
        key,
        text.map(paragraph => {
          if (!pool.has(paragraph)) pool.set(paragraph, pool.size);
          return pool.get(paragraph) ?? 0;
        })
      ])
    ),
    paragraphs: [...pool.keys()]
  };
}

/**
 * The modules that the build tools write into the bundle under a name of
 * their own, which is not a path: whose code they are.
 */
const BUILD_MODULES: readonly (readonly [string, string])[] = [
  ["\0plugin-vue:", "@vitejs/plugin-vue"],
  ["\0vite/", "vite"],
  ["\0rolldown/", "rolldown"]
];

/** The npm package a module of the bundle comes from, if it comes from one. */
function packageOfModule(id: string): string | null {
  const builder = BUILD_MODULES.find(([prefix]) => id.startsWith(prefix));
  if (builder) return builder[1];
  const path = id.split("?")[0] ?? "";
  const at = path.lastIndexOf("/node_modules/");
  if (at === -1) return null;
  const [scope, name] = path.slice(at + "/node_modules/".length).split("/");
  if (!scope) return null;
  return scope.startsWith("@") ? `${scope}/${name ?? ""}` : scope;
}

/**
 * For the release build: fails it when a package has code in the bundle
 * and no entry in the committed licence list.
 */
export function licencesGuard(): {
  name: string;
  generateBundle(
    this: { error(message: string): never },
    options: unknown,
    bundle: Record<
      string,
      { moduleIds?: string[]; modules?: Record<string, unknown> }
    >
  ): void;
} {
  return {
    name: "a4photos-licences-guard",
    generateBundle(_options, bundle) {
      const listed = new Set(
        (
          JSON.parse(readFileSync(LICENCES_FILE, "utf8")) as LicenceData
        ).components.map(component => component.name)
      );
      const missing = new Set<string>();
      for (const chunk of Object.values(bundle)) {
        const ids = chunk.moduleIds ?? Object.keys(chunk.modules ?? {});
        for (const id of ids) {
          const name = packageOfModule(id);
          if (name !== null && !listed.has(name)) missing.add(name);
        }
      }
      if (missing.size > 0) {
        this.error(
          `A4 Photos: the bundle contains code of ${[...missing].toSorted().join(", ")}, which the licence list does not name. Add what is missing to SHIPPED_WITH in scripts/licences.ts, then run "yarn licences".`
        );
      }
    }
  };
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  if (process.argv.includes("--android")) captureAndroid();
  const data = buildLicences();
  writeFileSync(LICENCES_FILE, stringify(data));
  const size = Buffer.byteLength(JSON.stringify(data));
  console.log(
    `${data.components.length} components, ${Object.keys(data.texts).length} licence texts, ${size} bytes: ${LICENCES_FILE}`
  );
}
