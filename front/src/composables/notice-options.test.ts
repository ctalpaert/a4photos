import { describe, expect, it } from "vitest";

import type { Notice } from "@/components/photos/photo-notices";

import { noticeOptions } from "./notice-options";

function notice(type: Notice["type"], length = 20): Notice {
  return { type, message: "x".repeat(length) };
}

describe("options of a notice", () => {
  it.each(["positive", "info"] as const)(
    "leaves a notice of type %s to the time of Quasar, with no button",
    type => {
      const shown = notice(type, 300);

      expect(noticeOptions(shown, "Close")).toEqual({
        type,
        message: shown.message
      });
    }
  );

  it.each(["warning", "negative"] as const)(
    "keeps a notice of type %s long enough to be read, with the way to close it",
    type => {
      // Short: at least eight seconds.
      expect(noticeOptions(notice(type, 20), "Close")).toEqual({
        type,
        message: "x".repeat(20),
        timeout: 8000,
        closeBtn: "Close"
      });
      expect(noticeOptions(notice(type, 114), "Close").timeout).toBe(8000);
      // Then 70 ms for each character.
      expect(noticeOptions(notice(type, 115), "Close").timeout).toBe(8050);
      expect(noticeOptions(notice(type, 200), "Close").timeout).toBe(14_000);
      // And never more than twenty seconds.
      expect(noticeOptions(notice(type, 285), "Close").timeout).toBe(19_950);
      expect(noticeOptions(notice(type, 286), "Close").timeout).toBe(20_000);
      expect(noticeOptions(notice(type, 1000), "Close").timeout).toBe(20_000);
    }
  );

  it("names the close button as it is told, in the language of the app", () => {
    expect(noticeOptions(notice("warning"), "Fermer").closeBtn).toBe("Fermer");
  });

  it("takes the time it is given instead of its own", () => {
    expect(
      noticeOptions(notice("warning", 300), "Close", { timeout: 15_000 })
    ).toMatchObject({ timeout: 15_000, closeBtn: "Close" });

    const info = noticeOptions(notice("info"), "Close", { timeout: 30_000 });
    expect(info.timeout).toBe(30_000);
    expect(info).not.toHaveProperty("closeBtn");
  });

  it.each(["positive", "info", "warning", "negative"] as const)(
    "gives a notice of type %s that stays the way to close it",
    type => {
      expect(
        noticeOptions(notice(type), "Close", { timeout: 0 })
      ).toMatchObject({ timeout: 0, closeBtn: "Close" });
    }
  );

  it("brings the buttons it is given, written as their labels are", () => {
    const save = (): void => undefined;
    const open = (): void => undefined;

    expect(
      noticeOptions(notice("info"), "Close", {
        actions: [
          { label: "Save", handler: save },
          { label: "Open", handler: open, color: "white" }
        ]
      })
    ).toEqual({
      type: "info",
      message: "x".repeat(20),
      actions: [
        { label: "Save", noCaps: true, handler: save },
        { label: "Open", noCaps: true, handler: open, color: "white" }
      ]
    });
  });

  it("has no actions when none are given", () => {
    expect(noticeOptions(notice("negative"), "Close")).not.toHaveProperty(
      "actions"
    );
  });

  it("leaves out what a notice says of its own button", () => {
    // `action` is for the caller, which makes the button: not for Quasar.
    expect(
      noticeOptions({ ...notice("warning"), action: "reconnect" }, "Close")
    ).not.toHaveProperty("action");
  });
});
