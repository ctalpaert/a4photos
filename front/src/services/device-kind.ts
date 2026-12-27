import { Capacitor, registerPlugin } from "@capacitor/core";

/**
 * What the app runs on, as far as it changes what it offers: on ChromeOS the
 * system photo picker only shows local files, so Google Photos is the main
 * way to add photos there. A phone, a tablet and a browser are all "other".
 */
export type DeviceKind = "chromeos" | "other";

/** What is assumed until the device has answered, and when it cannot. */
export const DEFAULT_DEVICE_KIND: DeviceKind = "other";

/** What the device says of itself. */
export interface DeviceInfo {
  kind: DeviceKind;
  /**
   * The API level of Android (34 for Android 14); null where there is no
   * Android, and when the device did not say. Taken from the system and not
   * from the user agent, which a web view may be told to change.
   */
  androidApiLevel: number | null;
}

export const DEFAULT_DEVICE_INFO: DeviceInfo = {
  kind: DEFAULT_DEVICE_KIND,
  androidApiLevel: null
};

interface DeviceKindPlugin {
  /** `sdkInt` is Build.VERSION.SDK_INT. */
  get(): Promise<{ chromeOs: boolean; sdkInt?: number }>;
}

const DeviceKindNative = registerPlugin<DeviceKindPlugin>("DeviceKind");

/**
 * Asks the device what it is. Only Android can tell (DeviceKindPlugin.java);
 * anywhere else, and whenever the question fails, the answer is the default.
 */
export async function detectDevice(): Promise<DeviceInfo> {
  if (Capacitor.getPlatform() !== "android") return DEFAULT_DEVICE_INFO;
  try {
    const { chromeOs, sdkInt } = await DeviceKindNative.get();
    return {
      kind: chromeOs === true ? "chromeos" : DEFAULT_DEVICE_KIND,
      androidApiLevel:
        typeof sdkInt === "number" && Number.isInteger(sdkInt) && sdkInt > 0
          ? sdkInt
          : null
    };
  } catch {
    return DEFAULT_DEVICE_INFO;
  }
}
