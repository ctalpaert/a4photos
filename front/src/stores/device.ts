import { defineStore } from "pinia";
import { ref } from "vue";

import {
  DEFAULT_DEVICE_INFO,
  detectDevice,
  type DeviceKind
} from "@/services/device-kind";

/**
 * What the app runs on. The device is asked once, when the app starts
 * (boot/device.ts); until it has answered, it is the default one.
 */
export const useDeviceStore = defineStore("device", () => {
  const kind = ref<DeviceKind>(DEFAULT_DEVICE_INFO.kind);
  /** See DeviceInfo: null until the device has answered, and off Android. */
  const androidApiLevel = ref<number | null>(
    DEFAULT_DEVICE_INFO.androidApiLevel
  );

  async function detect(): Promise<void> {
    const info = await detectDevice();
    kind.value = info.kind;
    androidApiLevel.value = info.androidApiLevel;
  }

  return { kind, androidApiLevel, detect };
});
