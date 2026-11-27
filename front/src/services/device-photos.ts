import { Capacitor } from "@capacitor/core";
import { FilePicker } from "@capawesome/capacitor-file-picker";

export interface DevicePhoto {
  blob: Blob;
  name: string;
  mimeType: string;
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

  let blob = file.blob;
  if (!blob) {
    // Android: read the content right away; access to the URI is temporary.
    const source =
      file.webPath ??
      (file.path ? Capacitor.convertFileSrc(file.path) : undefined);
    if (!source) throw new Error("picked file has no readable path");
    const response = await fetch(source);
    if (!response.ok) {
      throw new Error(`cannot read picked file: HTTP ${response.status}`);
    }
    blob = await response.blob();
    if (blob.size === 0) throw new Error("picked file is empty or unreadable");
  }
  return { blob, name: file.name, mimeType: file.mimeType };
}
