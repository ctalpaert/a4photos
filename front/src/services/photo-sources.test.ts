import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import messages from "@/i18n";

import { pickDevicePhoto, pickDevicePhotos } from "./device-photos";
import {
  devicePhotoSource,
  photoSources,
  samplePhotoSource
} from "./photo-sources";

interface FakeFile {
  name: string;
  mimeType: string;
  size: number;
  path?: string;
  webPath?: string;
  blob?: Blob;
}

/** The native side of the device picker, replaced for the tests. */
const device = vi.hoisted(() => ({
  platform: "android",
  pickImages: vi.fn<(options: object) => Promise<{ files: FakeFile[] }>>(),
  pickFiles: vi.fn<(options: object) => Promise<{ files: FakeFile[] }>>(),
  toJpeg: vi.fn<(options: object) => Promise<{ path: string }>>(),
  release: vi.fn<(options: object) => Promise<void>>()
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: {
    isNativePlatform: () => device.platform !== "web",
    getPlatform: () => device.platform,
    convertFileSrc: (path: string) => `https://localhost/_file_${path}`
  },
  registerPlugin: () => ({ toJpeg: device.toJpeg, release: device.release })
}));

vi.mock("@capawesome/capacitor-file-picker", () => ({
  FilePicker: { pickImages: device.pickImages, pickFiles: device.pickFiles }
}));

const HEIC: FakeFile = {
  name: "IMG_0001.heic",
  mimeType: "image/heic",
  size: 5,
  path: "content://media/1",
  webPath: "https://localhost/_web_/1"
};
const JPEG: FakeFile = {
  name: "IMG_0002.jpg",
  mimeType: "image/jpeg",
  size: 5,
  path: "content://media/2",
  webPath: "https://localhost/_web_/2"
};

let fetched: string[];
/** URLs whose content cannot be read. */
let unreadable: Set<string>;

beforeEach(() => {
  device.platform = "android";
  device.pickImages.mockReset();
  device.pickFiles.mockReset();
  device.toJpeg.mockReset().mockResolvedValue({ path: "/cache/converted.jpg" });
  device.release.mockReset().mockResolvedValue();
  fetched = [];
  unreadable = new Set();
  vi.stubGlobal("fetch", (url: string) => {
    fetched.push(url);
    return Promise.resolve(
      unreadable.has(url)
        ? new Response(null, { status: 404 })
        : new Response(new Blob([`bytes of ${url}`]))
    );
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("device picker", () => {
  it("asks the system picker for any number of photos", async () => {
    device.pickImages.mockResolvedValue({ files: [HEIC, JPEG] });

    const picked = await pickDevicePhotos({ multiple: true });

    expect(device.pickImages).toHaveBeenCalledExactlyOnceWith({ limit: 0 });
    expect(device.pickFiles).not.toHaveBeenCalled();
    expect(picked?.map(photo => [photo.name, photo.mimeType])).toEqual([
      ["IMG_0001.heic", "image/heic"],
      ["IMG_0002.jpg", "image/jpeg"]
    ]);
  });

  it("asks for a single photo", async () => {
    device.pickImages.mockResolvedValue({ files: [JPEG] });

    await pickDevicePhotos({ multiple: false });

    expect(device.pickImages).toHaveBeenCalledExactlyOnceWith({ limit: 1 });
  });

  it("uses the file chooser in a browser", async () => {
    device.platform = "web";
    device.pickFiles.mockResolvedValue({ files: [] });

    await pickDevicePhotos({ multiple: true });

    expect(device.pickFiles).toHaveBeenCalledExactlyOnceWith({
      types: ["image/*"],
      limit: 0
    });
    expect(device.pickImages).not.toHaveBeenCalled();
  });

  it("returns null when the user backs out", async () => {
    device.pickImages.mockRejectedValue(new Error("pickFiles canceled."));
    expect(await pickDevicePhotos({ multiple: true })).toBeNull();

    device.pickImages.mockResolvedValue({ files: [] });
    expect(await pickDevicePhotos({ multiple: true })).toBeNull();
  });

  it("rethrows a picker failure", async () => {
    device.pickImages.mockRejectedValue(new Error("no activity found"));
    await expect(pickDevicePhotos({ multiple: true })).rejects.toThrow(
      "no activity found"
    );
  });

  it("reads nothing until a photo is loaded", async () => {
    device.pickImages.mockResolvedValue({ files: [HEIC, JPEG] });

    await pickDevicePhotos({ multiple: true });

    expect(fetched).toEqual([]);
    expect(device.toJpeg).not.toHaveBeenCalled();
  });

  it("converts a format the web view cannot decode, on Android", async () => {
    device.pickImages.mockResolvedValue({ files: [HEIC] });

    const picked = await pickDevicePhotos({ multiple: true });
    const photo = await picked?.[0]?.load();

    expect(device.toJpeg).toHaveBeenCalledExactlyOnceWith({
      uri: "content://media/1",
      minLongSide: 3508
    });
    expect(fetched).toEqual(["https://localhost/_file_/cache/converted.jpg"]);
    expect(photo).toMatchObject({
      name: "IMG_0001.jpg",
      mimeType: "image/jpeg",
      converted: true
    });
    expect(photo?.blob.type).toBe("image/jpeg");
    expect(device.release).toHaveBeenCalledExactlyOnceWith({
      path: "/cache/converted.jpg"
    });
  });

  it("releases the converted file when it cannot be read", async () => {
    device.pickImages.mockResolvedValue({ files: [HEIC] });
    unreadable.add("https://localhost/_file_/cache/converted.jpg");

    const picked = await pickDevicePhotos({ multiple: true });

    await expect(picked?.[0]?.load()).rejects.toThrow("HTTP 404");
    expect(device.release).toHaveBeenCalledOnce();
  });

  it("reads a decodable photo as it is", async () => {
    device.pickImages.mockResolvedValue({ files: [JPEG] });

    const picked = await pickDevicePhotos({ multiple: true });
    const photo = await picked?.[0]?.load();

    expect(device.toJpeg).not.toHaveBeenCalled();
    expect(fetched).toEqual(["https://localhost/_web_/2"]);
    expect(photo).toMatchObject({
      name: "IMG_0002.jpg",
      mimeType: "image/jpeg",
      converted: false
    });
    expect(await photo?.blob.text()).toBe("bytes of https://localhost/_web_/2");
  });

  it("falls back on the file path when there is no web path", async () => {
    device.pickImages.mockResolvedValue({
      files: [{ name: "a.png", mimeType: "image/png", size: 5, path: "/a.png" }]
    });

    const picked = await pickDevicePhotos({ multiple: true });
    await picked?.[0]?.load();

    expect(fetched).toEqual(["https://localhost/_file_/a.png"]);
  });

  it("fails to load a photo that cannot be read", async () => {
    device.pickImages.mockResolvedValue({ files: [JPEG] });
    unreadable.add("https://localhost/_web_/2");

    const picked = await pickDevicePhotos({ multiple: true });

    await expect(picked?.[0]?.load()).rejects.toThrow("HTTP 404");
  });

  it("takes the file a browser hands over, whatever its format", async () => {
    device.platform = "web";
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockReturnValue();
    const blob = new Blob(["heic bytes"], { type: "image/heic" });
    device.pickFiles.mockResolvedValue({
      files: [
        {
          name: "IMG_0003.heic",
          mimeType: "image/heic",
          size: blob.size,
          webPath: "blob:http://localhost/3",
          blob
        }
      ]
    });

    const picked = await pickDevicePhotos({ multiple: true });
    const photo = await picked?.[0]?.load();

    expect(photo?.blob).toBe(blob);
    expect(photo?.converted).toBe(false);
    expect(fetched).toEqual([]);
    // The object URL the plugin made for the file is not kept alive.
    expect(revoke).toHaveBeenCalledExactlyOnceWith("blob:http://localhost/3");
  });

  it("picks and reads one photo for the prototype page", async () => {
    device.pickImages.mockResolvedValue({ files: [JPEG] });

    const photo = await pickDevicePhoto();

    expect(device.pickImages).toHaveBeenCalledExactlyOnceWith({ limit: 1 });
    expect(photo?.name).toBe("IMG_0002.jpg");

    device.pickImages.mockRejectedValue(new Error("pickFiles canceled."));
    expect(await pickDevicePhoto()).toBeNull();
  });
});

describe("device photo source", () => {
  it("picks several photos and reads each one when asked", async () => {
    device.pickImages.mockResolvedValue({ files: [HEIC, JPEG] });

    const candidates = await devicePhotoSource.pick();

    expect(devicePhotoSource.id).toBe("device");
    expect(device.pickImages).toHaveBeenCalledExactlyOnceWith({ limit: 0 });
    // The name at the source, even for a photo that will be converted.
    expect(candidates?.map(candidate => candidate.name)).toEqual([
      "IMG_0001.heic",
      "IMG_0002.jpg"
    ]);
    expect(fetched).toEqual([]);

    const blob = await candidates?.[0]?.load();
    expect(blob?.type).toBe("image/jpeg");
    expect(device.toJpeg).toHaveBeenCalledOnce();
  });

  it("gives null when the user backs out", async () => {
    device.pickImages.mockRejectedValue(new Error("pickFiles canceled."));
    expect(await devicePhotoSource.pick()).toBeNull();
  });
});

describe("sample photo source", () => {
  it("gives one photo at a time, each under its own name", async () => {
    const first = await samplePhotoSource.pick();
    const second = await samplePhotoSource.pick();

    expect(samplePhotoSource.id).toBe("sample");
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(1);
    expect(first?.[0]?.name).not.toBe(second?.[0]?.name);
  });
});

describe("photo sources", () => {
  it("offers the device first, as the main source", () => {
    expect(photoSources[0]).toMatchObject({
      source: devicePhotoSource,
      primary: true
    });
    expect(photoSources[0]?.devOnly).toBeUndefined();
    expect(photoSources.filter(entry => entry.primary)).toHaveLength(1);
  });

  it("keeps the sample photo for the development aids", () => {
    const sample = photoSources.find(
      entry => entry.source === samplePhotoSource
    );
    expect(sample).toMatchObject({ primary: false, devOnly: true });
  });

  it("labels every source with a message that exists", () => {
    for (const entry of photoSources) {
      const message = entry.labelKey
        .split(".")
        .reduce<unknown>(
          (node, key) =>
            typeof node === "object" && node !== null
              ? (node as Record<string, unknown>)[key]
              : undefined,
          messages["en-US"]
        );
      expect(message, entry.labelKey).toBeTypeOf("string");
      expect(entry.icon).not.toBe("");
    }
  });
});
