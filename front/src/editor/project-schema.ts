import type {
  Asset,
  AssetSource,
  FontFamily,
  Item,
  Orientation,
  Page,
  PhotoItem,
  Rect,
  TextAlign,
  TextItem
} from "./types";

/**
 * The saved document: what `project.json` of a .a4p file holds, and the
 * rules it must follow. A file is untrusted input, so nothing of it reaches
 * the editor without passing `parseProjectFile`.
 */

export const PROJECT_FORMAT = "a4photos";
export const PROJECT_VERSION = 1;
export const PROJECT_EXTENSION = ".a4p";
export const PROJECT_JSON_NAME = "project.json";
export const ASSET_DIR = "assets/";

export const PROJECT_LIMITS = {
  pages: 200,
  itemsPerPage: 500,
  assets: 500,
  /** Uncompressed project.json. */
  jsonBytes: 8 * 2 ** 20,
  /** One image. */
  assetBytes: 64 * 2 ** 20,
  /** The whole file. */
  archiveBytes: 2 ** 30,
  /**
   * The images a file is written with, together: the whole file less room
   * for project.json and for the headers and the directory of every entry,
   * so that what is saved is never over the limit it is opened under.
   */
  imagesBytes: 2 ** 30 - 16 * 2 ** 20,
  textLength: 20_000,
  nameLength: 255,
  sourceIdLength: 512,
  imageSide: 65_535,
  imagePixels: 100_000_000,
  /** |x|, |y|, width, height of an item, in millimetres. */
  lengthMm: 10_000
} as const;

/**
 * MIME type -> extension of the entry. octet-stream is for an image the app
 * decoded but cannot name.
 */
export const ASSET_FILE_TYPES = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
  "image/bmp": "bmp",
  "application/octet-stream": "bin"
} as const;
export type AssetFileType = keyof typeof ASSET_FILE_TYPES;

export interface ProjectAssetEntry {
  id: string;
  file: string;
  type: AssetFileType;
  width: number;
  height: number;
  name: string;
  source: AssetSource;
  sourceId?: string;
}

export interface ProjectFile {
  format: "a4photos";
  version: 1;
  pages: Page[];
  assets: ProjectAssetEntry[];
  currentPageIndex: number;
}

export type ProjectValidationKind =
  | "invalid"
  | "unsupported-version"
  | "too-large";

export class ProjectValidationError extends Error {
  readonly kind: ProjectValidationKind;
  /** Where it failed, for logs only: "pages[2].items[0].crop". */
  readonly path: string;

  constructor(kind: ProjectValidationKind, path: string, message?: string) {
    super(message ?? `Project file: ${kind} at ${path === "" ? "root" : path}`);
    this.name = "ProjectValidationError";
    this.kind = kind;
    this.path = path;
  }
}

const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const MAX_ROTATION = 3600;
const MIN_FONT_SIZE = 1;
const MAX_FONT_SIZE = 2000;
/** Slack of a crop against the image, in pixels: sums of saved floats. */
const CROP_TOLERANCE = 0.01;

// The families are listed here and not taken from fonts.ts, which imports
// CSS and so cannot be loaded by a pure module. The Record type makes the
// compiler refuse this list when a family is added to FontFamily.
const FONT_FAMILIES: Record<FontFamily, true> = {
  Roboto: true,
  "Noto Serif": true,
  Caveat: true
};
const ORIENTATIONS: Record<Orientation, true> = {
  portrait: true,
  landscape: true
};
const TEXT_ALIGNS: Record<TextAlign, true> = {
  left: true,
  center: true,
  right: true
};
const ASSET_SOURCES: Record<AssetSource, true> = {
  device: true,
  google: true,
  sample: true
};

type Fields = Record<string, unknown>;

function fail(path: string, kind: ProjectValidationKind = "invalid"): never {
  throw new ProjectValidationError(kind, path);
}

function at(path: string, key: string): string {
  return path === "" ? key : `${path}.${key}`;
}

function isOwnKey<T extends object>(
  table: T,
  key: string
): key is string & keyof T {
  return Object.hasOwn(table, key);
}

function asObject(value: unknown, path: string): Fields {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    fail(path);
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) fail(path);
  return value as Fields;
}

/**
 * An own field only: nothing inherited is ever read, so a `__proto__` key
 * in a file (an own property after JSON.parse) cannot stand for a field.
 */
function field(object: Fields, key: string): unknown {
  return Object.hasOwn(object, key) ? object[key] : undefined;
}

function asArray(value: unknown, path: string, max: number): unknown[] {
  if (!Array.isArray(value)) fail(path);
  // Before anything is read from it: a hostile length is not walked.
  if (value.length > max) fail(path, "too-large");
  return value as unknown[];
}

function asNumber(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) fail(path);
  return value;
}

function asInteger(value: unknown, path: string): number {
  const number = asNumber(value, path);
  if (!Number.isInteger(number)) fail(path);
  return number;
}

function asString(value: unknown, path: string, maxLength: number): string {
  if (typeof value !== "string" || value.length > maxLength) fail(path);
  return value;
}

function asBoolean(value: unknown, path: string): boolean {
  if (typeof value !== "boolean") fail(path);
  return value;
}

function asId(value: unknown, path: string): string {
  if (typeof value !== "string" || !ID_PATTERN.test(value)) fail(path);
  return value;
}

function asEnum<T extends string>(
  value: unknown,
  table: Record<T, true>,
  path: string
): T {
  if (typeof value !== "string" || !isOwnKey(table, value)) fail(path);
  return value;
}

function parseAsset(value: unknown, path: string): ProjectAssetEntry {
  const input = asObject(value, path);
  const id = asId(field(input, "id"), at(path, "id"));

  const rawType = field(input, "type");
  if (typeof rawType !== "string" || !isOwnKey(ASSET_FILE_TYPES, rawType)) {
    fail(at(path, "type"));
  }
  const type: AssetFileType = rawType;

  // The name is not free: an entry can only be read from "assets/", under
  // the name its id gives it, whatever the file claims.
  if (field(input, "file") !== assetFileName(id, type)) fail(at(path, "file"));

  const width = asInteger(field(input, "width"), at(path, "width"));
  const height = asInteger(field(input, "height"), at(path, "height"));
  if (width < 1 || width > PROJECT_LIMITS.imageSide) fail(at(path, "width"));
  if (height < 1 || height > PROJECT_LIMITS.imageSide) fail(at(path, "height"));
  if (width * height > PROJECT_LIMITS.imagePixels) fail(path);

  const entry: ProjectAssetEntry = {
    id,
    file: assetFileName(id, type),
    type,
    width,
    height,
    name: asString(
      field(input, "name"),
      at(path, "name"),
      PROJECT_LIMITS.nameLength
    ),
    source: asEnum(field(input, "source"), ASSET_SOURCES, at(path, "source"))
  };

  const sourceId = field(input, "sourceId");
  if (sourceId !== undefined) {
    const text = asString(
      sourceId,
      at(path, "sourceId"),
      PROJECT_LIMITS.sourceIdLength
    );
    if (text.length === 0) fail(at(path, "sourceId"));
    entry.sourceId = text;
  }
  return entry;
}

function parseCrop(
  value: unknown,
  asset: ProjectAssetEntry,
  path: string
): Rect {
  const input = asObject(value, path);
  const x = asNumber(field(input, "x"), at(path, "x"));
  const y = asNumber(field(input, "y"), at(path, "y"));
  const width = asNumber(field(input, "width"), at(path, "width"));
  const height = asNumber(field(input, "height"), at(path, "height"));
  // The same slack on both sides: a crop brought back to the edge of the
  // image is a difference of floats, which can end a hair under zero.
  if (x < -CROP_TOLERANCE) fail(at(path, "x"));
  if (y < -CROP_TOLERANCE) fail(at(path, "y"));
  if (width <= 0) fail(at(path, "width"));
  if (height <= 0) fail(at(path, "height"));
  if (x + width > asset.width + CROP_TOLERANCE) fail(path);
  if (y + height > asset.height + CROP_TOLERANCE) fail(path);
  // What is given out is inside the image, exactly.
  const left = Math.max(x, 0);
  const top = Math.max(y, 0);
  const clamped: Rect = {
    x: left,
    y: top,
    width: Math.min(width, asset.width - left),
    height: Math.min(height, asset.height - top)
  };
  // A crop that starts on the far edge, or within the slack after it, has
  // nothing of the image in it.
  if (clamped.width <= 0) fail(at(path, "x"));
  if (clamped.height <= 0) fail(at(path, "y"));
  return clamped;
}

function parseItem(
  value: unknown,
  assets: ReadonlyMap<string, ProjectAssetEntry>,
  itemIds: Set<string>,
  path: string
): Item {
  const input = asObject(value, path);
  const id = asId(field(input, "id"), at(path, "id"));
  if (itemIds.has(id)) fail(at(path, "id"));
  itemIds.add(id);

  // Geometry is loose on purpose: whatever the editor let the user do, a
  // file the app saved must open. Only what could not be drawn is refused.
  const x = asNumber(field(input, "x"), at(path, "x"));
  const y = asNumber(field(input, "y"), at(path, "y"));
  const width = asNumber(field(input, "width"), at(path, "width"));
  const height = asNumber(field(input, "height"), at(path, "height"));
  const rotation = asNumber(field(input, "rotation"), at(path, "rotation"));
  if (Math.abs(x) > PROJECT_LIMITS.lengthMm) fail(at(path, "x"));
  if (Math.abs(y) > PROJECT_LIMITS.lengthMm) fail(at(path, "y"));
  if (width <= 0 || width > PROJECT_LIMITS.lengthMm) fail(at(path, "width"));
  if (height <= 0 || height > PROJECT_LIMITS.lengthMm) fail(at(path, "height"));
  if (Math.abs(rotation) > MAX_ROTATION) fail(at(path, "rotation"));

  const type = field(input, "type");
  if (type === "photo") {
    const assetId = field(input, "assetId");
    const asset = typeof assetId === "string" ? assets.get(assetId) : undefined;
    if (!asset) fail(at(path, "assetId"));
    const photo: PhotoItem = {
      id,
      type: "photo",
      x,
      y,
      width,
      height,
      rotation,
      assetId: asset.id,
      crop: parseCrop(field(input, "crop"), asset, at(path, "crop"))
    };
    return photo;
  }
  if (type === "text") {
    const fontSize = asNumber(field(input, "fontSize"), at(path, "fontSize"));
    if (fontSize < MIN_FONT_SIZE || fontSize > MAX_FONT_SIZE) {
      fail(at(path, "fontSize"));
    }
    const color = field(input, "color");
    if (typeof color !== "string" || !COLOR_PATTERN.test(color)) {
      fail(at(path, "color"));
    }
    const text: TextItem = {
      id,
      type: "text",
      x,
      y,
      width,
      height,
      rotation,
      text: asString(
        field(input, "text"),
        at(path, "text"),
        PROJECT_LIMITS.textLength
      ),
      fontFamily: asEnum(
        field(input, "fontFamily"),
        FONT_FAMILIES,
        at(path, "fontFamily")
      ),
      fontSize,
      color,
      align: asEnum(field(input, "align"), TEXT_ALIGNS, at(path, "align")),
      bold: asBoolean(field(input, "bold"), at(path, "bold")),
      italic: asBoolean(field(input, "italic"), at(path, "italic"))
    };
    return text;
  }
  return fail(at(path, "type"));
}

function parsePage(
  value: unknown,
  assets: ReadonlyMap<string, ProjectAssetEntry>,
  pageIds: Set<string>,
  itemIds: Set<string>,
  path: string
): Page {
  const input = asObject(value, path);
  const id = asId(field(input, "id"), at(path, "id"));
  if (pageIds.has(id)) fail(at(path, "id"));
  pageIds.add(id);
  const orientation = asEnum(
    field(input, "orientation"),
    ORIENTATIONS,
    at(path, "orientation")
  );
  const itemsPath = at(path, "items");
  const items = asArray(
    field(input, "items"),
    itemsPath,
    PROJECT_LIMITS.itemsPerPage
  ).map((item, index) =>
    parseItem(item, assets, itemIds, `${itemsPath}[${index}]`)
  );
  return { id, orientation, items };
}

/**
 * Validates parsed JSON. Returns fresh objects holding the known keys only:
 * unknown keys are the one thing dropped without a word, so that a later
 * version may add fields an older app can live without.
 * Throws ProjectValidationError.
 */
export function parseProjectFile(value: unknown): ProjectFile {
  const input = asObject(value, "");
  if (field(input, "format") !== PROJECT_FORMAT) fail("format");

  const version = asInteger(field(input, "version"), "version");
  if (version < 1) fail("version");
  // Nothing else of a newer file is looked at: its rules are not known.
  if (version > PROJECT_VERSION) fail("version", "unsupported-version");

  // Assets first: a photo item is checked against the image it shows.
  const assetsById = new Map<string, ProjectAssetEntry>();
  const assets = asArray(
    field(input, "assets"),
    "assets",
    PROJECT_LIMITS.assets
  ).map((raw, index) => {
    const entry = parseAsset(raw, `assets[${index}]`);
    if (assetsById.has(entry.id)) fail(`assets[${index}].id`);
    assetsById.set(entry.id, entry);
    return entry;
  });

  const rawPages = asArray(
    field(input, "pages"),
    "pages",
    PROJECT_LIMITS.pages
  );
  if (rawPages.length === 0) fail("pages");
  const pageIds = new Set<string>();
  const itemIds = new Set<string>();
  const pages = rawPages.map((raw, index) =>
    parsePage(raw, assetsById, pageIds, itemIds, `pages[${index}]`)
  );

  const currentPageIndex = asInteger(
    field(input, "currentPageIndex"),
    "currentPageIndex"
  );
  if (currentPageIndex < 0 || currentPageIndex >= pages.length) {
    fail("currentPageIndex");
  }

  return {
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    pages,
    assets,
    currentPageIndex
  };
}

export type ProjectAssetInput = Omit<Asset, "blob"> & { type: string };

/** An asset of the editor as the entry `parseAsset` checks. */
function assetFields(value: unknown, path: string): Fields {
  const asset = asObject(value, path);
  const id = field(asset, "id");
  const rawType = field(asset, "type");
  const type = assetFileType(typeof rawType === "string" ? rawType : "");
  return {
    id,
    // An id that is not one fails on `id`, before the name is compared.
    file: typeof id === "string" ? assetFileName(id, type) : undefined,
    type,
    width: field(asset, "width"),
    height: field(asset, "height"),
    name: field(asset, "name"),
    source: field(asset, "source"),
    sourceId: field(asset, "sourceId")
  };
}

/**
 * Builds what is written. Its arguments are checked at run time with the
 * rules of `parseProjectFile`, so that nothing is saved that would not open
 * again (it is also run over an autosave record, which is no more trusted
 * than a file). A `type` outside the table is written as octet-stream.
 * Throws ProjectValidationError.
 */
export function buildProjectFile(input: {
  pages: unknown;
  currentPageIndex: unknown;
  assets: readonly ProjectAssetInput[];
}): ProjectFile {
  const assets = asArray(input.assets, "assets", PROJECT_LIMITS.assets).map(
    (value, index) => assetFields(value, `assets[${index}]`)
  );
  return parseProjectFile({
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    pages: input.pages,
    assets,
    currentPageIndex: input.currentPageIndex
  });
}

export interface SalvagedProject {
  /** What could be kept; empty when nothing could. */
  pages: Page[];
  /** The assets that can be written to a file; the others cannot be kept. */
  assetIds: Set<string>;
  /** Photo items left out: their image is missing, or they are not valid. */
  droppedPhotos: number;
  /** Something else was lost: a page, a text item, the end of a long text. */
  partial: boolean;
}

/**
 * What can be kept of a work in progress that `buildProjectFile` refuses,
 * with the same rules applied page by page and item by item: only what
 * fails is left out, a text or a name that is too long is cut, and what is
 * over a limit of the format is dropped. For the autosave only: a file that
 * does not validate is never opened in part. Never throws.
 */
export function salvageProject(input: {
  pages: unknown;
  assets: readonly ProjectAssetInput[];
}): SalvagedProject {
  let droppedPhotos = 0;
  let partial = false;

  const assets = new Map<string, ProjectAssetEntry>();
  const rawAssets: readonly unknown[] = Array.isArray(input.assets)
    ? input.assets
    : [];
  for (const [index, raw] of rawAssets
    .slice(0, PROJECT_LIMITS.assets)
    .entries()) {
    try {
      const path = `assets[${index}]`;
      const fields = assetFields(raw, path);
      const { name } = fields;
      if (typeof name === "string") {
        fields.name = name.slice(0, PROJECT_LIMITS.nameLength);
      }
      const entry = parseAsset(fields, path);
      if (!assets.has(entry.id)) assets.set(entry.id, entry);
    } catch {
      // Left out, with the items that show it.
    }
  }

  const lost = (item: unknown): void => {
    const isPhoto =
      typeof item === "object" &&
      item !== null &&
      (item as { type?: unknown }).type === "photo";
    if (isPhoto) droppedPhotos++;
    else partial = true;
  };
  /** A text over the limit is cut, not lost. */
  const shortened = (item: unknown): unknown => {
    if (typeof item !== "object" || item === null) return item;
    const { type, text } = item as { type?: unknown; text?: unknown };
    if (
      type !== "text" ||
      typeof text !== "string" ||
      text.length <= PROJECT_LIMITS.textLength
    ) {
      return item;
    }
    partial = true;
    return { ...item, text: text.slice(0, PROJECT_LIMITS.textLength) };
  };

  const pages: Page[] = [];
  const pageIds = new Set<string>();
  const itemIds = new Set<string>();
  const rawPages: unknown[] = Array.isArray(input.pages)
    ? (input.pages as unknown[])
    : [];
  if (rawPages.length > PROJECT_LIMITS.pages) partial = true;
  for (const [index, raw] of rawPages
    .slice(0, PROJECT_LIMITS.pages)
    .entries()) {
    const path = `pages[${index}]`;
    try {
      const fields = asObject(raw, path);
      const page = parsePage(
        {
          id: field(fields, "id"),
          orientation: field(fields, "orientation"),
          items: []
        },
        assets,
        pageIds,
        itemIds,
        path
      );
      const rawItems = field(fields, "items");
      const items: unknown[] = Array.isArray(rawItems)
        ? (rawItems as unknown[])
        : [];
      for (const [position, item] of items.entries()) {
        if (page.items.length >= PROJECT_LIMITS.itemsPerPage) {
          lost(item);
          continue;
        }
        try {
          page.items.push(
            parseItem(
              shortened(item),
              assets,
              itemIds,
              `${path}.items[${position}]`
            )
          );
        } catch {
          lost(item);
        }
      }
      pages.push(page);
    } catch {
      partial = true;
    }
  }
  return { pages, assetIds: new Set(assets.keys()), droppedPhotos, partial };
}

function startsWith(
  head: Uint8Array,
  bytes: readonly number[],
  offset = 0
): boolean {
  if (head.length < offset + bytes.length) return false;
  return bytes.every((byte, index) => head[offset + index] === byte);
}

function ascii(text: string): number[] {
  return Array.from(text, character => character.charCodeAt(0));
}

const MAGIC = {
  jpeg: [0xff, 0xd8, 0xff],
  png: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  gif87: ascii("GIF87a"),
  gif89: ascii("GIF89a"),
  riff: ascii("RIFF"),
  webp: ascii("WEBP"),
  ftyp: ascii("ftyp"),
  avif: ascii("avif"),
  avis: ascii("avis"),
  bmp: ascii("BM")
} as const;

function sniff(head: Uint8Array): AssetFileType | null {
  if (startsWith(head, MAGIC.jpeg)) return "image/jpeg";
  if (startsWith(head, MAGIC.png)) return "image/png";
  if (startsWith(head, MAGIC.gif87) || startsWith(head, MAGIC.gif89)) {
    return "image/gif";
  }
  if (startsWith(head, MAGIC.riff) && startsWith(head, MAGIC.webp, 8)) {
    return "image/webp";
  }
  if (
    startsWith(head, MAGIC.ftyp, 4) &&
    (startsWith(head, MAGIC.avif, 8) || startsWith(head, MAGIC.avis, 8))
  ) {
    return "image/avif";
  }
  if (startsWith(head, MAGIC.bmp)) return "image/bmp";
  return null;
}

/**
 * Type an asset is written with: the magic bytes of `head` (the first 16
 * bytes of the image) first, since a source may give no type or a wrong
 * one, then `blobType` if it is in the table, else octet-stream.
 */
export function assetFileType(
  blobType: string,
  head?: Uint8Array
): AssetFileType {
  const sniffed = head ? sniff(head) : null;
  if (sniffed) return sniffed;
  // "image/png; charset=binary" is still a PNG.
  const type = (blobType.split(";")[0] ?? "").trim().toLowerCase();
  return isOwnKey(ASSET_FILE_TYPES, type) ? type : "application/octet-stream";
}

/** "assets/<id>.<ext>" */
export function assetFileName(id: string, type: AssetFileType): string {
  return `${ASSET_DIR}${id}.${ASSET_FILE_TYPES[type]}`;
}

/** "A4 Photos 2026-12-27.a4p", local date. */
export function suggestedProjectName(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `A4 Photos ${year}-${month}-${day}${PROJECT_EXTENSION}`;
}

function cloneItem(item: Item): Item {
  return item.type === "photo"
    ? { ...item, crop: { ...item.crop } }
    : { ...item };
}

/**
 * Pages without the photo items that show one of the assets. Fresh pages;
 * `removed` counts items.
 */
export function removeAssetItems(
  pages: readonly Page[],
  assetIds: ReadonlySet<string>
): { pages: Page[]; removed: number } {
  let removed = 0;
  const kept = pages.map((page): Page => {
    const items = page.items.filter(
      item => item.type !== "photo" || !assetIds.has(item.assetId)
    );
    removed += page.items.length - items.length;
    return {
      id: page.id,
      orientation: page.orientation,
      items: items.map(cloneItem)
    };
  });
  return { pages: kept, removed };
}
