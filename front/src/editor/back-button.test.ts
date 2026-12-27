import { describe, expect, it } from "vitest";

import { backAction } from "./back-button";

const IDLE = { overlayOpen: false, editing: false, busy: false };

describe("backAction", () => {
  it("closes the app when nothing else is going on", () => {
    expect(backAction(IDLE)).toBe("exit");
  });

  it("leaves the button to a dialog or a menu", () => {
    expect(backAction({ ...IDLE, overlayOpen: true })).toBe("ignore");
    expect(backAction({ overlayOpen: true, editing: true, busy: true })).toBe(
      "ignore"
    );
  });

  it("ends a crop or a text being typed before anything else", () => {
    expect(backAction({ ...IDLE, editing: true })).toBe("end-edit");
    expect(backAction({ ...IDLE, editing: true, busy: true })).toBe("end-edit");
  });

  it("does not close while a document is opened or saved", () => {
    expect(backAction({ ...IDLE, busy: true })).toBe("ignore");
  });
});
