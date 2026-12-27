import { Capacitor, registerPlugin } from "@capacitor/core";
import { FilePicker } from "@capawesome/capacitor-file-picker";
import type { PickedFile } from "@capawesome/capacitor-file-picker";

import { IMPORT_LONG_SIDE_PX } from "@/editor/constants";
import { exceedsImportLimit } from "@/editor/image-renditions";

export interface DevicePhoto {
  blob: Blob;
  name: string;
  mimeType: string;
  /** True when the photo was re-encoded as a JPEG on import. */
  converted: boolean;
}

/** A photo chosen in the system picker, not read yet. */
export interface PickedDevicePhoto {
  /** File name and type as the picker reports them, before any conversion. */
  name: string;
  mimeType: string;
  /**
   * Reads the photo, re-encoding it when the web view cannot decode its
   * format or when it is too large to be decoded in full. Reading is left
   * to the caller so that many photos are read one at a time, and never all
   * held in memory before they are needed.
   */
  load(signal?: AbortSignal): Promise<DevicePhoto>;
}

interface ImageConvertPlugin {
  /**
   * Decodes any image Android can read and writes it as a JPEG in the app
   * cache: halved as often as leaves its long side at `minLongSide` or more,
   * or, with `maxLongSide`, scaled down to that long side when it is larger.
   * Its transparent parts come out white.
   */
  toJpeg(options: {
    uri: string;
    minLongSide?: number;
    maxLongSide?: number;
  }): Promise<{ path: string; width: number; height: number }>;
  release(options: { path: string }): Promise<void>;
}

const ImageConvert = registerPlugin<ImageConvertPlugin>("ImageConvert");

/** Formats every WebView and browser the app targets can decode. */
const WEB_DECODABLE = /^image\/(jpeg|png|webp|gif)$/;

async function readBlob(url: string, signal?: AbortSignal): Promise<Blob> {
  const response = await fetch(url, signal ? { signal } : undefined);
  if (!response.ok) {
    throw new Error(`cannot read picked file: HTTP ${response.status}`);
  }
  const blob = await response.blob();
  if (blob.size === 0) throw new Error("picked file is empty or unreadable");
  return blob;
}

/**
 * Lets Android decode and re-encode: HEIC (the iPhone default) and similar,
 * and, with `reduce`, a photo with too many pixels, which comes out with the
 * long side a Google Photos download is capped to.
 */
async function convertToJpeg(
  uri: string,
  reduce: boolean,
  signal?: AbortSignal
): Promise<Blob> {
  const { path } = await ImageConvert.toJpeg({
    uri,
    ...(reduce
      ? { maxLongSide: IMPORT_LONG_SIDE_PX }
      : { minLongSide: IMPORT_LONG_SIDE_PX })
  });
  try {
    const blob = await readBlob(Capacitor.convertFileSrc(path), signal);
    return new Blob([blob], { type: "image/jpeg" });
  } finally {
    await ImageConvert.release({ path }).catch(() => undefined);
  }
}

async function loadFile(
  file: PickedFile,
  signal?: AbortSignal
): Promise<DevicePhoto> {
  const decodable = WEB_DECODABLE.test(file.mimeType);
  const tooLarge = exceedsImportLimit(file.width, file.height);
  if (
    Capacitor.getPlatform() === "android" &&
    file.path &&
    (!decodable || tooLarge)
  ) {
    try {
      return {
        blob: await convertToJpeg(file.path, tooLarge, signal),
        name: file.name.replace(/\.[^.]+$/, "") + ".jpg",
        mimeType: "image/jpeg",
        converted: true
      };
    } catch (error) {
      // Android could not reduce it (before Android 9 it does not, and a
      // huge photo may not fit in memory): a photo the web view can decode
      // is still tried as it is.
      if (!decodable || signal?.aborted) throw error;
    }
  }

  let blob = file.blob;
  if (!blob) {
    const source =
      file.webPath ??
      (file.path ? Capacitor.convertFileSrc(file.path) : undefined);
    if (!source) throw new Error("picked file has no readable path");
    blob = await readBlob(source, signal);
  }
  return { blob, name: file.name, mimeType: file.mimeType, converted: false };
}

/**
 * Lets the user choose photos with the system picker. On Android this is the
 * Photo Picker, which needs no permission and no Google account. Returns
 * null when the user backs out.
 *
 * The picker only knows "one" and "as many as the system allows".
 */
export async function pickDevicePhotos(options: {
  multiple: boolean;
}): Promise<PickedDevicePhoto[] | null> {
  const limit = options.multiple ? 0 : 1;
  let files: PickedFile[];
  try {
    const result = Capacitor.isNativePlatform()
      ? await FilePicker.pickImages({ limit })
      : await FilePicker.pickFiles({ types: ["image/*"], limit });
    files = result.files;
  } catch (error) {
    // The plugin rejects when the user backs out of the picker.
    if (error instanceof Error && /cancel/i.test(error.message)) return null;
    throw error;
  }
  if (files.length === 0) return null;

  return files.map(file => {
    // In a browser the plugin hands over the file itself and, with it, an
    // object URL nobody reads: left alone, it would keep the file in memory
    // after its photo has been removed from the tray.
    if (file.blob && file.webPath?.startsWith("blob:")) {
      URL.revokeObjectURL(file.webPath);
    }
    return {
      name: file.name,
      mimeType: file.mimeType,
      load: signal => loadFile(file, signal)
    };
  });
}
