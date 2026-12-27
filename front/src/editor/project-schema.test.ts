import { describe, expect, it } from "vitest";

import {
  ASSET_FILE_TYPES,
  assetFileName,
  assetFileType,
  buildProjectFile,
  parseProjectFile,
  PROJECT_LIMITS,
  ProjectValidationError,
  removeAssetItems,
  salvageProject,
  suggestedProjectName,
  type ProjectAssetInput,
  type ProjectValidationKind
} from "./project-schema";
import type { Page } from "./types";

/* A loose view of a project.json, to break it one field at a time. */
type Loose = Record<string, unknown>;
interface LooseFile {
  [key: string]: unknown;
  pages: (Loose & { items: (Loose & { crop?: Loose })[] })[];
  assets: Loose[];
}

/** Three pages of mixed orientations, two assets (one only in the tray). */
function validFile(): LooseFile {
  return {
    format: "a4photos",
    version: 1,
    currentPageIndex: 1,
    assets: [
      {
        id: "asset-1",
        file: "assets/asset-1.jpg",
        type: "image/jpeg",
        width: 4000,
        height: 3000,
        name: "IMG_0001.jpg",
        source: "google",
        sourceId: "media-item-1"
      },
      {
        id: "asset_2",
        file: "assets/asset_2.png",
        type: "image/png",
        width: 16,
        height: 9,
        name: "",
        source: "device"
      }
    ],
    pages: [
      {
        id: "page-1",
        orientation: "portrait",
        items: [
          {
            id: "item-1",
            type: "photo",
            x: 105,
            y: 148.5,
            width: 120,
            height: 90,
            rotation: -12.5,
            assetId: "asset-1",
            crop: { x: 0, y: 0, width: 4000, height: 3000 }
          },
          {
            id: "item-2",
            type: "text",
            x: 105,
            y: 20,
            width: 150,
            height: 12,
            rotation: 0,
            text: "Été 2026\nLine two",
            fontFamily: "Noto Serif",
            fontSize: 24,
            color: "#1A2b3C",
            align: "center",
            bold: true,
            italic: false
          }
        ]
      },
      { id: "page-2", orientation: "landscape", items: [] },
      {
        id: "page-3",
        orientation: "portrait",
        items: [
          {
            id: "item-3",
            type: "photo",
            x: -5,
            y: 300,
            width: 40,
            height: 40,
            rotation: 370,
            assetId: "asset-1",
            crop: { x: 500.25, y: 0.5, width: 2999.5, height: 2999.5 }
          }
        ]
      }
    ]
  };
}

function failure(run: () => unknown): ProjectValidationError {
  try {
    run();
  } catch (error) {
    if (error instanceof ProjectValidationError) return error;
    throw error;
  }
  throw new Error("Expected a ProjectValidationError");
}

/** Breaks a valid file and tells how it is refused. */
function refusal(mutate: (file: LooseFile) => void): {
  kind: ProjectValidationKind;
  path: string;
} {
  const file = validFile();
  mutate(file);
  const { kind, path } = failure(() => parseProjectFile(file));
  return { kind, path };
}

function accepts(mutate: (file: LooseFile) => void): void {
  const file = validFile();
  mutate(file);
  expect(() => parseProjectFile(file)).not.toThrow();
}

const photo = (file: LooseFile): Loose & { crop?: Loose } =>
  file.pages[0]!.items[0]!;
const text = (file: LooseFile): Loose => file.pages[0]!.items[1]!;
const crop = (file: LooseFile): Loose => photo(file).crop!;

describe("parseProjectFile", () => {
  it("accepts a document of several pages and gives it back", () => {
    const file = validFile();
    expect(parseProjectFile(file)).toEqual(file);
  });

  it("returns fresh objects", () => {
    const file = validFile();
    const parsed = parseProjectFile(file);
    expect(parsed.pages).not.toBe(file.pages);
    expect(parsed.pages[0]).not.toBe(file.pages[0]);
    expect(parsed.pages[0]?.items[0]).not.toBe(file.pages[0]?.items[0]);
    expect(parsed.assets[0]).not.toBe(file.assets[0]);
  });

  it("ignores unknown keys at every level and does not carry them over", () => {
    const file = validFile();
    file.extra = 1;
    file.assets[0]!.extra = 1;
    file.pages[0]!.extra = 1;
    photo(file).extra = 1;
    crop(file).extra = 1;
    text(file).assetId = "nowhere";
    expect(parseProjectFile(file)).toEqual(validFile());
  });

  it("does not let __proto__ stand for a field", () => {
    const parsed: unknown = JSON.parse(
      '{"__proto__":{"format":"a4photos","version":1,"pages":[{"id":"p","orientation":"portrait","items":[]}],"assets":[],"currentPageIndex":0}}'
    );
    expect(failure(() => parseProjectFile(parsed)).path).toBe("format");

    const polluted: unknown = JSON.parse(
      JSON.stringify(validFile()).replace(
        '"format":',
        '"__proto__":{"polluted":true},"format":'
      )
    );
    const result = parseProjectFile(polluted);
    expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
    expect("polluted" in result).toBe(false);
    expect(({} as Loose).polluted).toBeUndefined();
  });

  describe("root", () => {
    it.each([null, undefined, 1, "a4photos", [], [validFile()], new Date()])(
      "refuses a root that is not a plain object (%#)",
      value => {
        expect(failure(() => parseProjectFile(value)).kind).toBe("invalid");
      }
    );

    it("refuses another format", () => {
      expect(refusal(f => (f.format = "a4photo"))).toEqual({
        kind: "invalid",
        path: "format"
      });
      expect(refusal(f => delete f.format).path).toBe("format");
    });
  });

  describe("version", () => {
    it.each([undefined, "1", 0, -1, 1.5, Number.NaN, Infinity])(
      "refuses version %s as invalid",
      version => {
        expect(refusal(f => (f.version = version))).toEqual({
          kind: "invalid",
          path: "version"
        });
      }
    );

    it("refuses a newer version with its own kind, whatever else it holds", () => {
      expect(refusal(f => (f.version = 2))).toEqual({
        kind: "unsupported-version",
        path: "version"
      });
      expect(
        failure(() => parseProjectFile({ format: "a4photos", version: 99 }))
          .kind
      ).toBe("unsupported-version");
    });
  });

  describe("numbers", () => {
    it.each([Number.NaN, Infinity, -Infinity, "10", null, undefined, true])(
      "refuses %s where a number is expected",
      value => {
        expect(refusal(f => (photo(f).x = value))).toEqual({
          kind: "invalid",
          path: "pages[0].items[0].x"
        });
        expect(refusal(f => (crop(f).width = value)).path).toBe(
          "pages[0].items[0].crop.width"
        );
        expect(refusal(f => (text(f).fontSize = value)).path).toBe(
          "pages[0].items[1].fontSize"
        );
        expect(refusal(f => (f.assets[0]!.width = value)).path).toBe(
          "assets[0].width"
        );
        expect(refusal(f => (f.currentPageIndex = value)).path).toBe(
          "currentPageIndex"
        );
      }
    );
  });

  describe("ids", () => {
    it.each(["", "a b", "a/b", "../x", "é", "a".repeat(65), 12, null])(
      "refuses the id %s",
      id => {
        expect(refusal(f => (f.pages[0]!.id = id)).path).toBe("pages[0].id");
        expect(refusal(f => (photo(f).id = id)).path).toBe(
          "pages[0].items[0].id"
        );
        expect(refusal(f => (f.assets[1]!.id = id)).path).toBe("assets[1].id");
      }
    );

    it("accepts an id of 64 characters", () => {
      accepts(f => (f.pages[0]!.id = "a".repeat(64)));
    });

    it("refuses two pages of the same id", () => {
      expect(refusal(f => (f.pages[2]!.id = "page-1"))).toEqual({
        kind: "invalid",
        path: "pages[2].id"
      });
    });

    it("refuses two items of the same id, even on different pages", () => {
      expect(refusal(f => (text(f).id = "item-1")).path).toBe(
        "pages[0].items[1].id"
      );
      expect(refusal(f => (f.pages[2]!.items[0]!.id = "item-1")).path).toBe(
        "pages[2].items[0].id"
      );
    });

    it("refuses two assets of the same id", () => {
      expect(
        refusal(f => {
          f.assets[1] = { ...f.assets[0] };
        })
      ).toEqual({ kind: "invalid", path: "assets[1].id" });
    });
  });

  describe("pages", () => {
    it("refuses a document without pages", () => {
      expect(refusal(f => (f.pages = []))).toEqual({
        kind: "invalid",
        path: "pages"
      });
      expect(refusal(f => delete (f as Loose).pages).path).toBe("pages");
      expect(refusal(f => ((f as Loose).pages = { length: 1 })).path).toBe(
        "pages"
      );
    });

    it("refuses more pages than the limit as too large", () => {
      const pages = (count: number): LooseFile["pages"] =>
        Array.from({ length: count }, (_, index) => ({
          id: `p${index}`,
          orientation: "portrait",
          items: []
        }));
      accepts(f => {
        f.pages = pages(PROJECT_LIMITS.pages);
        f.currentPageIndex = PROJECT_LIMITS.pages - 1;
      });
      expect(refusal(f => (f.pages = pages(PROJECT_LIMITS.pages + 1)))).toEqual(
        { kind: "too-large", path: "pages" }
      );
    });

    it("refuses a page that is not an object", () => {
      expect(refusal(f => ((f.pages as unknown[])[1] = null)).path).toBe(
        "pages[1]"
      );
    });

    it("refuses an unknown orientation", () => {
      expect(refusal(f => (f.pages[1]!.orientation = "square")).path).toBe(
        "pages[1].orientation"
      );
      expect(refusal(f => (f.pages[1]!.orientation = "toString")).path).toBe(
        "pages[1].orientation"
      );
    });

    it("refuses items that are not an array", () => {
      expect(refusal(f => ((f.pages[1] as Loose).items = {})).path).toBe(
        "pages[1].items"
      );
    });

    it("refuses more items on a page than the limit as too large", () => {
      const items = (count: number): Loose[] =>
        Array.from({ length: count }, (_, index) => ({
          ...validFile().pages[0]!.items[1],
          id: `t${index}`
        }));
      accepts(f => (f.pages[1]!.items = items(PROJECT_LIMITS.itemsPerPage)));
      expect(
        refusal(
          f => (f.pages[1]!.items = items(PROJECT_LIMITS.itemsPerPage + 1))
        )
      ).toEqual({ kind: "too-large", path: "pages[1].items" });
    });
  });

  describe("item geometry", () => {
    it.each(["x", "y"])("bounds %s on both sides", key => {
      accepts(f => (photo(f)[key] = PROJECT_LIMITS.lengthMm));
      accepts(f => (photo(f)[key] = -PROJECT_LIMITS.lengthMm));
      expect(
        refusal(f => (photo(f)[key] = PROJECT_LIMITS.lengthMm + 1)).path
      ).toBe(`pages[0].items[0].${key}`);
      expect(
        refusal(f => (photo(f)[key] = -PROJECT_LIMITS.lengthMm - 1)).path
      ).toBe(`pages[0].items[0].${key}`);
    });

    it.each(["width", "height"])("wants %s above 0 and bounded", key => {
      accepts(f => (text(f)[key] = PROJECT_LIMITS.lengthMm));
      accepts(f => (text(f)[key] = 0.001));
      for (const value of [0, -1, PROJECT_LIMITS.lengthMm + 1]) {
        expect(refusal(f => (text(f)[key] = value))).toEqual({
          kind: "invalid",
          path: `pages[0].items[1].${key}`
        });
      }
    });

    it("bounds the rotation", () => {
      accepts(f => (photo(f).rotation = 3600));
      accepts(f => (photo(f).rotation = -3600));
      expect(refusal(f => (photo(f).rotation = 3600.5)).path).toBe(
        "pages[0].items[0].rotation"
      );
      expect(refusal(f => (photo(f).rotation = -3601)).path).toBe(
        "pages[0].items[0].rotation"
      );
    });

    it("keeps the values as they are", () => {
      const parsed = parseProjectFile(validFile());
      expect(parsed.pages[2]?.items[0]).toMatchObject({ x: -5, rotation: 370 });
    });

    it("refuses an unknown kind of item", () => {
      expect(refusal(f => (photo(f).type = "video"))).toEqual({
        kind: "invalid",
        path: "pages[0].items[0].type"
      });
      expect(refusal(f => delete text(f).type).path).toBe(
        "pages[0].items[1].type"
      );
    });

    it("refuses an item that is not an object", () => {
      expect(
        refusal(f => ((f.pages[0]!.items as unknown[])[0] = "x")).path
      ).toBe("pages[0].items[0]");
    });
  });

  describe("photo items", () => {
    it("refuses an assetId that names no asset", () => {
      for (const value of ["asset-9", "", 1, undefined, "toString"]) {
        expect(refusal(f => (photo(f).assetId = value))).toEqual({
          kind: "invalid",
          path: "pages[0].items[0].assetId"
        });
      }
    });

    it("refuses a crop that is not an object", () => {
      expect(refusal(f => delete photo(f).crop).path).toBe(
        "pages[0].items[0].crop"
      );
      expect(refusal(f => ((photo(f) as Loose).crop = [0, 0, 1, 1])).path).toBe(
        "pages[0].items[0].crop"
      );
    });

    it("takes a crop a hair before the image for one that starts on its edge", () => {
      // What the editor is left with when a crop is dragged back to the
      // edge: a difference of floats.
      const file = validFile();
      crop(file).x = -2.2556912246352393e-13;
      crop(file).y = -0.01;
      expect(parseProjectFile(file).pages[0]?.items[0]).toMatchObject({
        crop: { x: 0, y: 0, width: 4000, height: 3000 }
      });
    });

    it("gives out a crop that ends inside the image", () => {
      const file = validFile();
      crop(file).x = 1000;
      crop(file).width = 3000.01;
      crop(file).height = 3000.005;
      expect(parseProjectFile(file).pages[0]?.items[0]).toMatchObject({
        crop: { x: 1000, y: 0, width: 3000, height: 3000 }
      });
    });

    it("refuses a crop that starts on the far edge of the image or after it", () => {
      // Within the slack on every count, and with nothing of the image.
      expect(
        refusal(f => {
          crop(f).x = 4000.005;
          crop(f).width = 0.004;
        }).path
      ).toBe("pages[0].items[0].crop.x");
      expect(
        refusal(f => {
          crop(f).y = 3000;
          crop(f).height = 0.01;
        }).path
      ).toBe("pages[0].items[0].crop.y");
    });

    it("refuses a crop that starts before the image", () => {
      expect(refusal(f => (crop(f).x = -0.5)).path).toBe(
        "pages[0].items[0].crop.x"
      );
      expect(refusal(f => (crop(f).y = -1)).path).toBe(
        "pages[0].items[0].crop.y"
      );
    });

    it("refuses an empty crop", () => {
      expect(refusal(f => (crop(f).width = 0)).path).toBe(
        "pages[0].items[0].crop.width"
      );
      expect(refusal(f => (crop(f).height = -3)).path).toBe(
        "pages[0].items[0].crop.height"
      );
    });

    it("refuses a crop that goes past the image, with a little slack", () => {
      accepts(f => (crop(f).width = 4000.01));
      accepts(f => (crop(f).height = 3000.01));
      expect(refusal(f => (crop(f).width = 4000.02))).toEqual({
        kind: "invalid",
        path: "pages[0].items[0].crop"
      });
      expect(refusal(f => (crop(f).height = 3000.02)).path).toBe(
        "pages[0].items[0].crop"
      );
      expect(
        refusal(f => {
          crop(f).x = 3999;
          crop(f).width = 2;
        }).path
      ).toBe("pages[0].items[0].crop");
    });

    it("checks the crop against the asset the item shows", () => {
      // asset_2 is 16 x 9: the crop of asset-1 does not fit it.
      expect(refusal(f => (photo(f).assetId = "asset_2")).path).toBe(
        "pages[0].items[0].crop"
      );
    });
  });

  describe("text items", () => {
    it("wants a string of bounded length for the text", () => {
      accepts(f => (text(f).text = ""));
      accepts(f => (text(f).text = "x".repeat(PROJECT_LIMITS.textLength)));
      expect(
        refusal(f => (text(f).text = "x".repeat(PROJECT_LIMITS.textLength + 1)))
      ).toEqual({ kind: "invalid", path: "pages[0].items[1].text" });
      expect(refusal(f => (text(f).text = 12)).path).toBe(
        "pages[0].items[1].text"
      );
    });

    it("knows the font families of the app only", () => {
      for (const family of ["Roboto", "Noto Serif", "Caveat"]) {
        accepts(f => (text(f).fontFamily = family));
      }
      for (const family of ["Arial", "roboto", "", "constructor", 1]) {
        expect(refusal(f => (text(f).fontFamily = family)).path).toBe(
          "pages[0].items[1].fontFamily"
        );
      }
    });

    it("bounds the font size", () => {
      accepts(f => (text(f).fontSize = 1));
      accepts(f => (text(f).fontSize = 2000));
      expect(refusal(f => (text(f).fontSize = 0.99)).path).toBe(
        "pages[0].items[1].fontSize"
      );
      expect(refusal(f => (text(f).fontSize = 2000.5)).path).toBe(
        "pages[0].items[1].fontSize"
      );
    });

    it("wants a #rrggbb colour", () => {
      accepts(f => (text(f).color = "#abcdef"));
      for (const color of ["#fff", "red", "#12345g", "#1234567", "123456", 0]) {
        expect(refusal(f => (text(f).color = color)).path).toBe(
          "pages[0].items[1].color"
        );
      }
    });

    it("refuses an unknown alignment", () => {
      for (const align of ["left", "center", "right"]) {
        accepts(f => (text(f).align = align));
      }
      expect(refusal(f => (text(f).align = "justify")).path).toBe(
        "pages[0].items[1].align"
      );
    });

    it.each(["bold", "italic"])("wants a boolean for %s", key => {
      for (const value of [0, "true", null, undefined]) {
        expect(refusal(f => (text(f)[key] = value)).path).toBe(
          `pages[0].items[1].${key}`
        );
      }
    });
  });

  describe("assets", () => {
    it("refuses assets that are not an array", () => {
      expect(refusal(f => delete (f as Loose).assets).path).toBe("assets");
      expect(refusal(f => ((f.assets as unknown[])[0] = "a")).path).toBe(
        "assets[0]"
      );
    });

    it("refuses more assets than the limit as too large", () => {
      const assets = (count: number): Loose[] =>
        Array.from({ length: count }, (_, index) => ({
          id: `a${index}`,
          file: `assets/a${index}.png`,
          type: "image/png",
          width: 1,
          height: 1,
          name: "",
          source: "device"
        }));
      accepts(f => {
        f.assets = assets(PROJECT_LIMITS.assets);
        f.pages = [{ id: "p", orientation: "portrait", items: [] }];
        f.currentPageIndex = 0;
      });
      expect(
        refusal(f => (f.assets = assets(PROJECT_LIMITS.assets + 1)))
      ).toEqual({ kind: "too-large", path: "assets" });
    });

    it("accepts an asset no page shows (a tray photo)", () => {
      accepts(f => {
        f.pages[0]!.items = [];
        f.pages[2]!.items = [];
      });
    });

    it("knows the types of the table only", () => {
      for (const type of ["image/heic", "image/svg+xml", "", "toString", 1]) {
        expect(refusal(f => (f.assets[0]!.type = type)).path).toBe(
          "assets[0].type"
        );
      }
      accepts(f => {
        f.assets[0]!.type = "application/octet-stream";
        f.assets[0]!.file = "assets/asset-1.bin";
      });
    });

    it.each([
      "assets/other.jpg",
      "assets/asset-1.png",
      "assets/../asset-1.jpg",
      "assets/../../etc/passwd",
      "/assets/asset-1.jpg",
      "asset-1.jpg",
      "project.json",
      "ASSETS/asset-1.jpg",
      "assets\\asset-1.jpg",
      "",
      undefined,
      7
    ])("refuses the entry name %s", file => {
      expect(refusal(f => (f.assets[0]!.file = file))).toEqual({
        kind: "invalid",
        path: "assets[0].file"
      });
    });

    it.each(["width", "height"])(
      "wants a whole %s from 1 to the limit",
      key => {
        accepts(f => {
          f.assets[1]!.width = 1;
          f.assets[1]!.height = 1;
          f.assets[1]![key] = PROJECT_LIMITS.imageSide;
        });
        for (const value of [0, -4, 2.5, PROJECT_LIMITS.imageSide + 1]) {
          expect(refusal(f => (f.assets[1]![key] = value))).toEqual({
            kind: "invalid",
            path: `assets[1].${key}`
          });
        }
      }
    );

    it("bounds the number of pixels", () => {
      accepts(f => {
        f.assets[1]!.width = 10_000;
        f.assets[1]!.height = 10_000;
      });
      expect(
        refusal(f => {
          f.assets[1]!.width = 10_001;
          f.assets[1]!.height = 10_000;
        })
      ).toEqual({ kind: "invalid", path: "assets[1]" });
    });

    it("wants a string of bounded length for the name", () => {
      accepts(f => (f.assets[0]!.name = "n".repeat(PROJECT_LIMITS.nameLength)));
      expect(
        refusal(
          f => (f.assets[0]!.name = "n".repeat(PROJECT_LIMITS.nameLength + 1))
        ).path
      ).toBe("assets[0].name");
      expect(refusal(f => delete f.assets[0]!.name).path).toBe(
        "assets[0].name"
      );
    });

    it("refuses an unknown source", () => {
      for (const source of ["device", "google", "sample"]) {
        accepts(f => (f.assets[0]!.source = source));
      }
      expect(refusal(f => (f.assets[0]!.source = "dropbox")).path).toBe(
        "assets[0].source"
      );
    });

    it("takes sourceId as optional, of 1 to the limit characters", () => {
      const parsed = parseProjectFile(validFile());
      expect(parsed.assets[0]?.sourceId).toBe("media-item-1");
      expect(Object.hasOwn(parsed.assets[1]!, "sourceId")).toBe(false);
      accepts(
        f => (f.assets[1]!.sourceId = "s".repeat(PROJECT_LIMITS.sourceIdLength))
      );
      for (const value of [
        "",
        "s".repeat(PROJECT_LIMITS.sourceIdLength + 1),
        null,
        5
      ]) {
        expect(refusal(f => (f.assets[1]!.sourceId = value))).toEqual({
          kind: "invalid",
          path: "assets[1].sourceId"
        });
      }
    });
  });

  describe("currentPageIndex", () => {
    it("is a whole number naming a page", () => {
      accepts(f => (f.currentPageIndex = 0));
      accepts(f => (f.currentPageIndex = 2));
      for (const value of [-1, 3, 0.5]) {
        expect(refusal(f => (f.currentPageIndex = value))).toEqual({
          kind: "invalid",
          path: "currentPageIndex"
        });
      }
      expect(refusal(f => delete f.currentPageIndex).path).toBe(
        "currentPageIndex"
      );
    });
  });
});

describe("buildProjectFile", () => {
  function input(): {
    pages: Page[];
    currentPageIndex: number;
    assets: ProjectAssetInput[];
  } {
    const file = parseProjectFile(validFile());
    return {
      pages: file.pages,
      currentPageIndex: file.currentPageIndex,
      assets: file.assets.map(({ file: _file, ...asset }) => asset)
    };
  }

  it("builds the file, with the entry name of each asset", () => {
    expect(buildProjectFile(input())).toEqual(validFile());
  });

  it("survives the round trip through JSON", () => {
    const built = buildProjectFile(input());
    const read = parseProjectFile(JSON.parse(JSON.stringify(built)));
    expect(read).toEqual(built);
    expect(read.pages.map(page => page.orientation)).toEqual([
      "portrait",
      "landscape",
      "portrait"
    ]);
    expect(read.currentPageIndex).toBe(1);
  });

  it("writes a type outside the table as octet-stream", () => {
    const { pages, currentPageIndex, assets } = input();
    assets[0]!.type = "image/heic";
    assets[1]!.type = "";
    const built = buildProjectFile({ pages, currentPageIndex, assets });
    expect(built.assets.map(asset => [asset.type, asset.file])).toEqual([
      ["application/octet-stream", "assets/asset-1.bin"],
      ["application/octet-stream", "assets/asset_2.bin"]
    ]);
  });

  it("leaves out what is not part of the file", () => {
    const { pages, currentPageIndex, assets } = input();
    const withBlob = assets.map(asset => ({ ...asset, blob: new Blob(["x"]) }));
    const built = buildProjectFile({
      pages,
      currentPageIndex,
      assets: withBlob
    });
    expect(built.assets.every(asset => !("blob" in asset))).toBe(true);
  });

  it("checks its arguments with the rules of the reader", () => {
    const base = input();
    expect(
      failure(() => buildProjectFile({ ...base, currentPageIndex: 3 })).path
    ).toBe("currentPageIndex");
    expect(failure(() => buildProjectFile({ ...base, pages: [] })).path).toBe(
      "pages"
    );
    expect(
      failure(() => buildProjectFile({ ...base, pages: "pages" })).path
    ).toBe("pages");
    // The photo items of the pages lose their asset.
    expect(failure(() => buildProjectFile({ ...base, assets: [] })).path).toBe(
      "pages[0].items[0].assetId"
    );
    const badId = input();
    badId.assets[1]!.id = "../evil";
    expect(failure(() => buildProjectFile(badId)).path).toBe("assets[1].id");
    const badSize = input();
    badSize.assets[1]!.width = Number.NaN;
    expect(failure(() => buildProjectFile(badSize)).path).toBe(
      "assets[1].width"
    );
    const nan = input();
    nan.pages[0]!.items[0]!.x = Number.NaN;
    expect(failure(() => buildProjectFile(nan))).toMatchObject({
      kind: "invalid",
      path: "pages[0].items[0].x"
    });
  });
});

describe("assetFileType", () => {
  const bytes = (...values: (number | string)[]): Uint8Array =>
    Uint8Array.from(
      values.flatMap(value =>
        typeof value === "number"
          ? [value]
          : Array.from(value, character => character.charCodeAt(0))
      )
    );

  it("tells the type from the first bytes, whatever the blob says", () => {
    expect(assetFileType("", bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("image/jpeg");
    expect(
      assetFileType("image/jpeg", bytes(0x89, "PNG", 0x0d, 0x0a, 0x1a, 0x0a))
    ).toBe("image/png");
    expect(assetFileType("", bytes("GIF89a"))).toBe("image/gif");
    expect(assetFileType("", bytes("GIF87a"))).toBe("image/gif");
    expect(assetFileType("", bytes("RIFF", 1, 2, 3, 4, "WEBPVP8 "))).toBe(
      "image/webp"
    );
    expect(
      assetFileType("", bytes(0, 0, 0, 0x1c, "ftypavif", 0, 0, 0, 0))
    ).toBe("image/avif");
    expect(assetFileType("", bytes("BM", 0, 0))).toBe("image/bmp");
  });

  it("falls back on the type of the blob when it is in the table", () => {
    const unknown = bytes(0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11);
    expect(assetFileType("image/webp", unknown)).toBe("image/webp");
    expect(assetFileType("IMAGE/PNG; charset=binary")).toBe("image/png");
    expect(assetFileType("image/jpeg", new Uint8Array())).toBe("image/jpeg");
    // A RIFF file that is not WebP, an ISO file that is not AVIF.
    expect(assetFileType("", bytes("RIFF", 1, 2, 3, 4, "WAVEfmt "))).toBe(
      "application/octet-stream"
    );
    expect(assetFileType("", bytes(0, 0, 0, 0x18, "ftypheic"))).toBe(
      "application/octet-stream"
    );
  });

  it("is octet-stream otherwise", () => {
    expect(assetFileType("")).toBe("application/octet-stream");
    expect(assetFileType("image/heic")).toBe("application/octet-stream");
    expect(assetFileType("toString")).toBe("application/octet-stream");
    expect(assetFileType("image/jpg", bytes(1, 2, 3))).toBe(
      "application/octet-stream"
    );
  });
});

describe("assetFileName", () => {
  it("is assets/<id>.<ext>, with one extension per type", () => {
    expect(assetFileName("abc_1-2", "image/jpeg")).toBe("assets/abc_1-2.jpg");
    expect(assetFileName("a", "application/octet-stream")).toBe("assets/a.bin");
    const extensions = Object.values(ASSET_FILE_TYPES);
    expect(new Set(extensions).size).toBe(extensions.length);
  });
});

describe("suggestedProjectName", () => {
  it("carries the local date", () => {
    expect(suggestedProjectName(new Date(2026, 11, 27, 23, 59))).toBe(
      "A4 Photos 2026-12-27.a4p"
    );
    expect(suggestedProjectName(new Date(2027, 0, 5, 0, 0))).toBe(
      "A4 Photos 2027-01-05.a4p"
    );
  });
});

describe("removeAssetItems", () => {
  it("removes the photo items of the assets, on every page", () => {
    const { pages } = parseProjectFile(validFile());
    const result = removeAssetItems(pages, new Set(["asset-1"]));
    expect(result.removed).toBe(2);
    expect(result.pages.map(page => page.items.map(item => item.id))).toEqual([
      ["item-2"],
      [],
      []
    ]);
    expect(result.pages.map(page => page.orientation)).toEqual([
      "portrait",
      "landscape",
      "portrait"
    ]);
  });

  it("gives fresh pages and leaves the given ones alone", () => {
    const { pages } = parseProjectFile(validFile());
    const before = JSON.stringify(pages);
    const result = removeAssetItems(pages, new Set(["asset_2"]));
    expect(result.removed).toBe(0);
    expect(result.pages).toEqual(pages);
    expect(result.pages[0]).not.toBe(pages[0]);
    expect(result.pages[0]?.items).not.toBe(pages[0]?.items);
    expect(result.pages[0]?.items[0]).not.toBe(pages[0]?.items[0]);
    expect(JSON.stringify(pages)).toBe(before);
  });
});

describe("salvageProject", () => {
  function input(): { pages: Page[]; assets: ProjectAssetInput[] } {
    const file = parseProjectFile(validFile());
    return {
      pages: file.pages,
      assets: file.assets.map(({ file: _file, ...asset }) => asset)
    };
  }
  /** The same pages, free to be broken. */
  function loosePages(): LooseFile["pages"] {
    return validFile().pages;
  }

  it("keeps everything of a document that is valid", () => {
    const { pages, assets } = input();
    expect(salvageProject({ pages, assets })).toEqual({
      pages,
      assetIds: new Set(["asset-1", "asset_2"]),
      droppedPhotos: 0,
      partial: false
    });
  });

  it("cuts a text that is too long and keeps the rest", () => {
    const pages = loosePages();
    pages[0]!.items[1]!.text = "x".repeat(PROJECT_LIMITS.textLength + 1);
    const salvaged = salvageProject({ pages, assets: input().assets });

    expect(salvaged.partial).toBe(true);
    expect(salvaged.droppedPhotos).toBe(0);
    expect(salvaged.pages.map(page => page.items.length)).toEqual([2, 0, 1]);
    const item = salvaged.pages[0]?.items[1];
    expect(item?.type === "text" && item.text.length).toBe(
      PROJECT_LIMITS.textLength
    );
    // What is given out is a document that can be written.
    expect(() =>
      buildProjectFile({
        pages: salvaged.pages,
        currentPageIndex: 0,
        assets: input().assets
      })
    ).not.toThrow();
  });

  it("keeps the first pages of a document that has too many", () => {
    const pages = Array.from(
      { length: PROJECT_LIMITS.pages + 1 },
      (_, index) => ({
        id: `page-${index}`,
        orientation: "portrait",
        items: []
      })
    );
    const salvaged = salvageProject({ pages, assets: [] });
    expect(salvaged.pages).toHaveLength(PROJECT_LIMITS.pages);
    expect(salvaged.pages.at(-1)?.id).toBe(`page-${PROJECT_LIMITS.pages - 1}`);
    expect(salvaged.partial).toBe(true);
  });

  it("keeps the first items of a page that has too many, and counts the photos left out", () => {
    const pages = loosePages();
    const items = Array.from(
      { length: PROJECT_LIMITS.itemsPerPage + 2 },
      (_, index) => ({ ...pages[0]!.items[0]!, id: `item-x${index}` })
    );
    pages[0]!.items = items;
    const salvaged = salvageProject({ pages, assets: input().assets });
    expect(salvaged.pages[0]?.items).toHaveLength(PROJECT_LIMITS.itemsPerPage);
    expect(salvaged.droppedPhotos).toBe(2);
    expect(salvaged.partial).toBe(false);
  });

  it("leaves out only the item that is not valid", () => {
    const pages = loosePages();
    pages[0]!.items[1]!.color = "red";
    pages[2]!.items[0]!.crop = { x: 0, y: 0, width: 9999, height: 1 };
    const salvaged = salvageProject({ pages, assets: input().assets });
    expect(salvaged.pages.map(page => page.items.map(item => item.id))).toEqual(
      [["item-1"], [], []]
    );
    expect(salvaged.droppedPhotos).toBe(1);
    expect(salvaged.partial).toBe(true);
  });

  it("leaves out a page that is not one, and the items of an image that is missing", () => {
    const pages: unknown[] = loosePages();
    pages.push(null, { id: "bad id!", orientation: "portrait", items: [] });
    const [, second] = input().assets;
    const salvaged = salvageProject({ pages, assets: second ? [second] : [] });
    expect(salvaged.pages.map(page => page.items.map(item => item.id))).toEqual(
      [["item-2"], [], []]
    );
    expect(salvaged.droppedPhotos).toBe(2);
    expect(salvaged.partial).toBe(true);
  });

  it("cuts a name that is too long, and leaves out an image no file could hold", () => {
    const { pages, assets } = input();
    assets[0]!.name = "n".repeat(PROJECT_LIMITS.nameLength + 10);
    assets[1]!.width = 0;
    const salvaged = salvageProject({ pages, assets });
    expect(salvaged.assetIds).toEqual(new Set(["asset-1"]));
    expect(salvaged.pages.map(page => page.items.length)).toEqual([2, 0, 1]);
  });

  it("gives no page, and does not throw, for what is not a document at all", () => {
    for (const pages of [null, "pages", 3, {}, [1, "two", null]]) {
      expect(
        salvageProject({ pages, assets: null as unknown as [] }).pages
      ).toEqual([]);
    }
  });
});
