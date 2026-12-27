import { describe, expect, it } from "vitest";
import { createI18n } from "vue-i18n";

import type { Translate } from "@/components/photos/photo-notices";
import messages from "@/i18n";
import type { OutputFailure, ProjectFailure } from "@/stores/project";

import {
  autosaveNotice,
  exportNotice,
  openNotice,
  printNotice,
  restoreNotice,
  saveNotice
} from "./project-notices";

const t = createI18n({ legacy: false, locale: "en-US", messages }).global
  .t as Translate;
const errors = messages["en-US"].editor.project.errors;

const FAILURES: ProjectFailure[] = [
  "not-an-archive",
  "unsupported-version",
  "invalid",
  "too-large",
  "missing-image",
  "unreadable-image",
  "read-failed",
  "write-failed",
  "no-space",
  "unknown"
];

describe("openNotice", () => {
  it("names the document that was opened", () => {
    expect(openNotice({ kind: "opened", name: "Summer.a4p" }, t)).toEqual({
      type: "positive",
      message: "“Summer.a4p” is open."
    });
  });

  it("says nothing when the user backed out or nothing could start", () => {
    expect(openNotice({ kind: "cancelled" }, t)).toBeNull();
    expect(openNotice({ kind: "busy" }, t)).toBeNull();
  });

  it.each<[ProjectFailure, string]>([
    ["not-an-archive", errors.notAnArchive],
    ["unsupported-version", errors.unsupportedVersion],
    ["invalid", errors.invalid],
    ["too-large", errors.tooLarge],
    ["missing-image", errors.missingImage],
    ["unreadable-image", errors.missingImage],
    ["read-failed", errors.readFailed],
    // The device is full, not the file unreadable; and nothing is "saved".
    ["no-space", errors.noSpaceToOpen],
    ["unknown", errors.unknown]
  ])("tells a failure of kind %s in its own words", (reason, message) => {
    expect(openNotice({ kind: "failed", reason }, t)).toEqual({
      type: "negative",
      message
    });
  });

  it("has a sentence for every failure", () => {
    for (const reason of FAILURES) {
      const notice = openNotice({ kind: "failed", reason }, t);
      expect(notice?.message).not.toBe("");
      expect(notice?.message).not.toContain("editor.project");
    }
  });
});

describe("saveNotice", () => {
  it("names the file the document was saved to", () => {
    expect(
      saveNotice({ kind: "saved", name: "Summer.a4p", downloaded: false }, t)
    ).toEqual({ type: "positive", message: "Saved as “Summer.a4p”" });
  });

  it("says a download for what it is", () => {
    expect(
      saveNotice({ kind: "saved", name: "Summer.a4p", downloaded: true }, t)
    ).toEqual({ type: "positive", message: "“Summer.a4p” was downloaded." });
  });

  it("says nothing when the user backed out or nothing could start", () => {
    expect(saveNotice({ kind: "cancelled" }, t)).toBeNull();
    expect(saveNotice({ kind: "busy" }, t)).toBeNull();
  });

  it("tells a full device apart from the other failures", () => {
    expect(saveNotice({ kind: "failed", reason: "no-space" }, t)).toEqual({
      type: "negative",
      message: errors.noSpace
    });
    expect(saveNotice({ kind: "failed", reason: "unknown" }, t)?.message).toBe(
      errors.unknown
    );
  });

  it("never words a failed save as a failed open", () => {
    const others = FAILURES.filter(
      reason => reason !== "no-space" && reason !== "unknown"
    );

    for (const reason of others) {
      expect(saveNotice({ kind: "failed", reason }, t)).toEqual({
        type: "negative",
        message: errors.writeFailed
      });
    }
  });
});

describe("restoreNotice", () => {
  it("says nothing when the work is back, or when there was none", () => {
    expect(
      restoreNotice({ kind: "restored", droppedPhotos: 0 }, false, t)
    ).toBeNull();
    expect(restoreNotice({ kind: "empty" }, false, t)).toBeNull();
  });

  it("counts the photos that were left out", () => {
    expect(
      restoreNotice({ kind: "restored", droppedPhotos: 1 }, false, t)
    ).toEqual({
      type: "warning",
      message: "1 photo could not be restored and was removed from your pages."
    });
    expect(
      restoreNotice({ kind: "restored", droppedPhotos: 3 }, false, t)?.message
    ).toBe("3 photos could not be restored and were removed from your pages.");
  });

  it("says that more than photos is missing, without counting", () => {
    expect(
      restoreNotice(
        { kind: "restored", droppedPhotos: 2, partial: true },
        false,
        t
      )
    ).toEqual({
      type: "warning",
      message: "Part of your previous work could not be restored."
    });
  });

  it("tells a restore that failed", () => {
    expect(restoreNotice({ kind: "failed" }, false, t)).toEqual({
      type: "negative",
      message: errors.restoreFailed
    });
  });

  it("leaves a storage that cannot be read to the notice of the autosave", () => {
    expect(restoreNotice({ kind: "failed" }, true, t)).toBeNull();
  });
});

describe("autosaveNotice", () => {
  it("says nothing while the autosave works", () => {
    expect(autosaveNotice(null, false, t)).toBeNull();
    expect(autosaveNotice(null, true, t)).toBeNull();
  });

  it.each(["unavailable", "blocked", "quota", "failed"] as const)(
    "warns once the autosave is %s, with what to do",
    failure => {
      expect(autosaveNotice(failure, false, t)).toEqual({
        type: "warning",
        message: errors.autosave
      });
    }
  );

  it("says that work kept on the device may not be shown, when it could not be read", () => {
    const notice = autosaveNotice("failed", true, t);
    expect(notice).toEqual({ type: "warning", message: errors.autosaveUnread });
    // Whether there was any work is not known: nothing claims it.
    expect(notice?.message).toContain("If you had work in progress");
  });
});

const OUTPUT_FAILURES: OutputFailure[] = [
  "photo-unreadable",
  "render-failed",
  "no-space",
  "write-failed",
  "no-print-service",
  "print-failed",
  "unknown"
];

describe("exportNotice", () => {
  it("names the file the PDF was written to", () => {
    expect(
      exportNotice(
        { kind: "exported", name: "Summer.pdf", downloaded: false },
        t
      )
    ).toEqual({ type: "positive", message: "PDF saved as “Summer.pdf”" });
  });

  it("says a download for what it is", () => {
    expect(
      exportNotice(
        { kind: "exported", name: "Summer.pdf", downloaded: true },
        t
      )
    ).toEqual({ type: "positive", message: "“Summer.pdf” was downloaded." });
  });

  it("says nothing when the user backed out or nothing could start", () => {
    expect(exportNotice({ kind: "cancelled" }, t)).toBeNull();
    expect(exportNotice({ kind: "busy" }, t)).toBeNull();
  });

  it("names the page whose photo could not be read", () => {
    expect(
      exportNotice({ kind: "failed", reason: "photo-unreadable", page: 3 }, t)
    ).toEqual({
      type: "negative",
      message:
        "A photo on page 3 could not be read. Delete it or add it again, then try again."
    });
  });

  it("names the page that could not be prepared", () => {
    expect(
      exportNotice({ kind: "failed", reason: "render-failed", page: 12 }, t)
        ?.message
    ).toBe("Page 12 could not be prepared. Close other apps and try again.");
  });

  it.each<[OutputFailure, string]>([
    ["no-space", errors.exportNoSpace],
    ["write-failed", errors.exportFailed],
    // No page to name: all that can be said is that there is no PDF.
    ["render-failed", errors.exportFailed],
    ["photo-unreadable", errors.exportFailed],
    // Not of an export; kept for the type to be whole.
    ["no-print-service", errors.printNoService],
    ["print-failed", errors.printFailed],
    ["unknown", errors.unknown]
  ])("tells a failure of kind %s in its own words", (reason, message) => {
    expect(exportNotice({ kind: "failed", reason }, t)).toEqual({
      type: "negative",
      message
    });
  });
});

describe("printNotice", () => {
  it("says nothing once the print dialog is there, nor when nothing was printed by choice", () => {
    expect(printNotice({ kind: "started" }, t)).toBeNull();
    expect(printNotice({ kind: "cancelled" }, t)).toBeNull();
    expect(printNotice({ kind: "busy" }, t)).toBeNull();
  });

  it("says the PDF is ready when the browser did not print it by itself", () => {
    expect(printNotice({ kind: "manual", open: () => true }, t)).toEqual({
      type: "info",
      message: "The PDF is ready to print."
    });
  });

  it.each<[OutputFailure, string]>([
    // The room that lacks is the device's, where the print is prepared.
    ["no-space", errors.printNoSpace],
    ["write-failed", errors.printFailed],
    ["no-print-service", errors.printNoService],
    ["print-failed", errors.printFailed],
    ["render-failed", errors.printFailed],
    ["unknown", errors.unknown]
  ])("tells a failure of kind %s in its own words", (reason, message) => {
    expect(printNotice({ kind: "failed", reason }, t)).toEqual({
      type: "negative",
      message
    });
  });

  it("names the page, as an export does", () => {
    expect(
      printNotice({ kind: "failed", reason: "photo-unreadable", page: 2 }, t)
        ?.message
    ).toContain("page 2");
    expect(
      printNotice({ kind: "failed", reason: "render-failed", page: 2 }, t)
        ?.message
    ).toBe("Page 2 could not be prepared. Close other apps and try again.");
  });
});

describe("the notices of an export and of a print", () => {
  it.each(["en-US", "fr"] as const)(
    "have a sentence of their own for every failure in %s",
    locale => {
      const translate = createI18n({ legacy: false, locale, messages }).global
        .t as Translate;
      for (const reason of OUTPUT_FAILURES) {
        for (const page of [undefined, 4]) {
          const result = {
            kind: "failed" as const,
            reason,
            ...(page !== undefined && { page })
          };
          for (const notice of [
            exportNotice(result, translate),
            printNotice(result, translate)
          ]) {
            expect(notice?.message).not.toBe("");
            expect(notice?.message).not.toContain("editor.project");
            expect(notice?.message).not.toContain("{");
          }
        }
      }
    }
  );
});
