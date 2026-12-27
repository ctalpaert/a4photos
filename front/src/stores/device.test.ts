import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DeviceInfo } from "@/services/device-kind";

import { useDeviceStore } from "./device";

const detect = vi.hoisted(() => vi.fn<() => Promise<DeviceInfo>>());

vi.mock("@/services/device-kind", () => ({
  DEFAULT_DEVICE_INFO: { kind: "other", androidApiLevel: null },
  detectDevice: detect
}));

beforeEach(() => {
  setActivePinia(createPinia());
  detect.mockReset();
});

describe("device store", () => {
  it("is not ChromeOS until the device has answered", async () => {
    let answer: (info: DeviceInfo) => void = () => undefined;
    detect.mockReturnValue(
      new Promise(resolve => {
        answer = resolve;
      })
    );
    const device = useDeviceStore();

    expect(device.kind).toBe("other");
    expect(device.androidApiLevel).toBeNull();
    const detecting = device.detect();
    expect(device.kind).toBe("other");
    expect(device.androidApiLevel).toBeNull();

    answer({ kind: "chromeos", androidApiLevel: 33 });
    await detecting;
    expect(device.kind).toBe("chromeos");
    expect(device.androidApiLevel).toBe(33);
  });

  it("keeps what the device answered", async () => {
    detect.mockResolvedValue({ kind: "other", androidApiLevel: 36 });
    const device = useDeviceStore();

    await device.detect();

    expect(device.kind).toBe("other");
    expect(device.androidApiLevel).toBe(36);
    expect(detect).toHaveBeenCalledOnce();
  });
});
