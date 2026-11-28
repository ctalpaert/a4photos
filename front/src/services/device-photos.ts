import { Capacitor, registerPlugin } from "@capacitor/core";
import { FilePicker } from "@capawesome/capacitor-file-picker";

export interface DevicePhoto {
  blob: Blob;
  name: string;
  mimeType: string;
  /** True when the original format was converted to JPEG on import. */
  converted: boolean;
}

interface ImageConvertPlugin {
  /** Decodes any image Android can read and writes it as a JPEG in the app cache. */
  toJpeg(options: {
    uri: string;
    minLongSide?: number;
  }): Promise<{ path: string; width: number; height: number }>;
  release(options: { path: string }): Promise<void>;
}

const ImageConvert = registerPlugin<ImageConvertPlugin>("ImageConvert");

/** Formats every WebView and browser the app targets can decode. */
const WEB_DECODABLE = /^image\/(jpeg|png|webp|gif)$/;

/** Long side of an A4 page at 300 dpi: converted photos are not kept larger than needed. */
const MIN_LONG_SIDE_PX = 3508;

async function readBlob(url: string): Promise<Blob> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`cannot read picked file: HTTP ${response.status}`);
  }
  const blob = await response.blob();
  if (blob.size === 0) throw new Error("picked file is empty or unreadable");
  return blob;
}

/** HEIC (the iPhone default) and similar: let Android decode and re-encode. */
async function convertToJpeg(uri: string): Promise<Blob> {
  const { path } = await ImageConvert.toJpeg({
    uri,
    minLongSide: MIN_LONG_SIDE_PX
  });
  try {
    const blob = await readBlob(Capacitor.convertFileSrc(path));
    return new Blob([blob], { type: "image/jpeg" });
  } finally {
    await ImageConvert.release({ path }).catch(() => undefined);
  }
}

/**
 * Picks one photo with the system picker. On Android this is the Photo Picker,
 * which needs no permission and no Google account. Returns null on cancel.
 */
export async function pickDevicePhoto(): Promise<DevicePhoto | null> {
  let file;
  try {
    const result = Capacitor.isNativePlatform()
      ? await FilePicker.pickImages({ limit: 1 })
      : await FilePicker.pickFiles({ types: ["image/*"], limit: 1 });
    file = result.files[0];
  } catch (error) {
    // The plugin rejects when the user backs out of the picker.
    if (error instanceof Error && /cancel/i.test(error.message)) return null;
    throw error;
  }
  if (!file) return null;

  if (
    Capacitor.getPlatform() === "android" &&
    file.path &&
    !WEB_DECODABLE.test(file.mimeType)
  ) {
    return {
      blob: await convertToJpeg(file.path),
      name: file.name.replace(/\.[^.]+$/, "") + ".jpg",
      mimeType: "image/jpeg",
      converted: true
    };
  }

  let blob = file.blob;
  if (!blob) {
    // Android: read the content right away; access to the URI is temporary.
    const source =
      file.webPath ??
      (file.path ? Capacitor.convertFileSrc(file.path) : undefined);
    if (!source) throw new Error("picked file has no readable path");
    blob = await readBlob(source);
  }
  return { blob, name: file.name, mimeType: file.mimeType, converted: false };
}
