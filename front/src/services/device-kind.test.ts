import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_DEVICE_INFO,
  DEFAULT_DEVICE_KIND,
  detectDevice
} from "./device-kind";

/** The native side, replaced for the tests. */
const native = vi.hoisted(() => ({
  platform: "android",
  get: vi.fn<() => Promise<{ chromeOs?: unknown; sdkInt?: unknown }>>()
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: { getPlatform: () => native.platform },
  registerPlugin: (name: string) => {
    if (name !== "DeviceKind") throw new Error(`unexpected plugin: ${name}`);
    return { get: native.get };
  }
}));

beforeEach(() => {
  native.platform = "android";
  native.get.mockReset();
});

describe("detectDevice", () => {
  it("is not ChromeOS by default, on an Android it knows nothing of", () => {
    expect(DEFAULT_DEVICE_KIND).toBe("other");
    expect(DEFAULT_DEVICE_INFO).toEqual({
      kind: "other",
      androidApiLevel: null
    });
  });

  it("tells a Chromebook from what Android says", async () => {
    native.get.mockResolvedValue({ chromeOs: true, sdkInt: 33 });
    expect(await detectDevice()).toEqual({
      kind: "chromeos",
      androidApiLevel: 33
    });
  });

  it("takes a phone or a tablet for what they are", async () => {
    native.get.mockResolvedValue({ chromeOs: false, sdkInt: 36 });
    expect(await detectDevice()).toEqual({
      kind: "other",
      androidApiLevel: 36
    });
  });

  it("does not ask in a browser, which cannot answer", async () => {
    native.platform = "web";

    expect(await detectDevice()).toEqual(DEFAULT_DEVICE_INFO);
    expect(native.get).not.toHaveBeenCalled();
  });

  it("falls back on the default when the device cannot be asked", async () => {
    native.get.mockRejectedValue(new Error("plugin not implemented"));
    expect(await detectDevice()).toEqual(DEFAULT_DEVICE_INFO);
  });

  it("falls back on the default for an answer it does not understand", async () => {
    native.get.mockResolvedValue({});
    expect(await detectDevice()).toEqual(DEFAULT_DEVICE_INFO);

    native.get.mockResolvedValue({ chromeOs: "yes", sdkInt: "34" });
    expect(await detectDevice()).toEqual(DEFAULT_DEVICE_INFO);
  });

  it("does not know the version of an Android that does not give it", async () => {
    // The native part of an app built before the version was asked for.
    native.get.mockResolvedValue({ chromeOs: true });
    expect(await detectDevice()).toEqual({
      kind: "chromeos",
      androidApiLevel: null
    });

    for (const sdkInt of [0, -1, 34.5, Number.NaN]) {
      native.get.mockResolvedValue({ chromeOs: false, sdkInt });
      expect((await detectDevice()).androidApiLevel).toBeNull();
    }
  });
});
