import { describe, expect, it } from "vitest";
import { createI18n } from "vue-i18n";

import { MAX_TRAY_PHOTOS } from "@/editor/constants";
import messages from "@/i18n";
import type { GooglePhotosFailure } from "@/services/google-photos-source";
import type {
  GoogleDisconnectResult,
  GooglePhotosResult
} from "@/stores/google-photos";
import type { ImportReport } from "@/stores/library";

import {
  googleDisconnectNotice,
  googlePhotosNotice,
  importNotice
} from "./photo-notices";

type Locale = keyof typeof messages;

const LOCALES = Object.keys(messages) as Locale[];

function translator(locale: Locale) {
  return createI18n({ legacy: false, locale, messages }).global.t;
}

const t = translator("en-US");

function report(changes: Partial<ImportReport> = {}): ImportReport {
  return {
    cancelled: false,
    added: 0,
    duplicates: 0,
    failed: 0,
    skipped: 0,
    stopped: 0,
    placedItemId: null,
    ...changes
  };
}

function imported(
  changes: Partial<ImportReport> = {},
  ignored = 0,
  downloadFailure?: "sign-in-required" | "network"
): GooglePhotosResult {
  return {
    kind: "imported",
    report: report(changes),
    ignored,
    ...(downloadFailure && { downloadFailure })
  };
}

/** A translator that gives the key back: what is said, not how. */
const keys = (key: string): string => key;

const FAILURES: GooglePhotosFailure[] = [
  "sign-in-cancelled",
  "sign-in-required",
  "sign-in-failed",
  "popup-blocked",
  "no-google-photos",
  "too-many-sessions",
  "network",
  "session-expired",
  "unknown"
];

const DISCONNECTIONS: GoogleDisconnectResult[] = [
  "revoked",
  "revoke-failed",
  "nothing-to-revoke",
  "expired",
  "failed"
];

describe("notice of an import", () => {
  it("says nothing when the user backed out", () => {
    expect(importNotice(report({ cancelled: true }), t)).toBeNull();
  });

  it("says nothing when the single photo picked is on the page", () => {
    expect(
      importNotice(report({ added: 1, placedItemId: "item-1" }), t)
    ).toBeNull();
    expect(
      importNotice(report({ duplicates: 1, placedItemId: "item-1" }), t)
    ).toBeNull();
  });

  it("says nothing when nothing was picked", () => {
    expect(importNotice(report(), t)).toBeNull();
  });

  it("counts the photos added", () => {
    expect(importNotice(report({ added: 1 }), t)).toEqual({
      type: "positive",
      message: "1 photo added"
    });
    expect(importNotice(report({ added: 3 }), t)).toEqual({
      type: "positive",
      message: "3 photos added"
    });
  });

  it("only informs when every photo was there already", () => {
    expect(importNotice(report({ duplicates: 2 }), t)).toEqual({
      type: "info",
      message: "2 photos were already there"
    });
  });

  it("warns when some photos did not make it", () => {
    expect(
      importNotice(report({ added: 2, duplicates: 1, failed: 1 }), t)
    ).toEqual({
      type: "warning",
      message:
        "2 photos added · 1 photo was already there · 1 photo could not be read"
    });
    expect(importNotice(report({ added: 4, skipped: 2 }), t)).toEqual({
      type: "warning",
      message: `4 photos added · Your photo list is full (${MAX_TRAY_PHOTOS} photos): 2 photos were not added`
    });
  });

  it("reports a failure when no photo made it", () => {
    expect(importNotice(report({ failed: 2 }), t)).toEqual({
      type: "negative",
      message: "2 photos could not be read"
    });
    expect(importNotice(report({ skipped: 1 }), t)?.type).toBe("negative");
  });

  it("does not hold a stopped import against the user", () => {
    expect(importNotice(report({ added: 2, stopped: 3 }), t)).toEqual({
      type: "positive",
      message: "2 photos added · Stopped: 3 photos were not added"
    });
    expect(importNotice(report({ stopped: 1 }), t)).toEqual({
      type: "info",
      message: "Stopped: 1 photo was not added"
    });
  });

  it("still warns about a photo that failed before the import was stopped", () => {
    expect(
      importNotice(report({ added: 1, failed: 1, stopped: 2 }), t)?.type
    ).toBe("warning");
  });
});

describe("notice of a visit to Google Photos", () => {
  it("reports the photos as any import does", () => {
    expect(googlePhotosNotice(imported({ added: 3 }), t)).toEqual(
      importNotice(report({ added: 3 }), t)
    );
    expect(
      googlePhotosNotice(imported({ added: 1, duplicates: 2, stopped: 4 }), t)
    ).toEqual(importNotice(report({ added: 1, duplicates: 2, stopped: 4 }), t));
  });

  it("says nothing when the single photo picked is on the page", () => {
    expect(
      googlePhotosNotice(imported({ added: 1, placedItemId: "item-1" }), t)
    ).toBeNull();
  });

  it("puts a photo that did not make it as a failed download", () => {
    expect(googlePhotosNotice(imported({ added: 2, failed: 1 }), t)).toEqual({
      type: "warning",
      message: "2 photos added · 1 photo could not be downloaded"
    });
    expect(googlePhotosNotice(imported({ failed: 2 }), t)).toEqual({
      type: "negative",
      message: "2 photos could not be downloaded"
    });
  });

  it("tells how many picked items were not photos", () => {
    expect(googlePhotosNotice(imported({ added: 2 }, 1), t)).toEqual({
      type: "warning",
      message: "2 photos added · 1 item is not a photo and was not added"
    });
  });

  it("tells it on its own when the single photo picked is on the page", () => {
    expect(
      googlePhotosNotice(imported({ added: 1, placedItemId: "item-1" }, 2), t)
    ).toEqual({
      type: "warning",
      message: "2 items are not photos and were not added"
    });
  });

  it("only warns when the photo put on the page was in the tray already", () => {
    expect(
      googlePhotosNotice(
        imported({ duplicates: 1, placedItemId: "item-1" }, 1),
        t
      )
    ).toEqual({
      type: "warning",
      message: "1 item is not a photo and was not added"
    });
  });

  it("reports a failure when nothing picked was a photo", () => {
    expect(googlePhotosNotice(imported({}, 1), t)).toEqual({
      type: "negative",
      message: "1 item is not a photo and was not added"
    });
  });

  it("says nothing when the user backed out", () => {
    expect(googlePhotosNotice({ kind: "cancelled" }, t)).toBeNull();
  });

  it("asks for a second press once connected in a browser", () => {
    expect(googlePhotosNotice({ kind: "connected" }, t)).toEqual({
      type: "positive",
      message:
        "Connected to Google Photos. Press “Add from Google Photos” to choose your photos."
    });
  });

  it("warns when the user did not choose in time", () => {
    expect(googlePhotosNotice({ kind: "timeout" }, t)).toEqual({
      type: "warning",
      message: "No photos were chosen in time. Try again."
    });
  });

  it("warns that the tray is full, with its limit", () => {
    const named: Record<string, unknown>[] = [];
    const keys = (key: string, values?: unknown): string => {
      if (typeof values === "object" && values !== null) {
        named.push(values as Record<string, unknown>);
      }
      return key;
    };
    expect(googlePhotosNotice({ kind: "tray-full" }, keys)?.message).toBe(
      "photos.trayFull"
    );
    expect(named).toEqual([{ max: MAX_TRAY_PHOTOS }]);
    expect(googlePhotosNotice({ kind: "tray-full" }, t)).toEqual({
      type: "warning",
      message: `Your photo list is full (${MAX_TRAY_PHOTOS} photos). To add more, remove photos that are on no page.`
    });
  });

  it("does not treat a sign-in the user gave up as an error", () => {
    expect(
      googlePhotosNotice({ kind: "failed", reason: "sign-in-cancelled" }, t)
    ).toEqual({
      type: "info",
      message: "The connection to Google was canceled."
    });
  });

  it("warns about what the user can put right", () => {
    for (const reason of [
      "sign-in-required",
      "popup-blocked",
      "network",
      "session-expired"
    ] as const) {
      expect(googlePhotosNotice({ kind: "failed", reason }, t)?.type).toBe(
        "warning"
      );
    }
  });

  it("reports the other failures as errors", () => {
    for (const reason of [
      "sign-in-failed",
      "no-google-photos",
      "too-many-sessions",
      "unknown"
    ] as const) {
      expect(googlePhotosNotice({ kind: "failed", reason }, t)?.type).toBe(
        "negative"
      );
    }
  });

  it("names a network problem and a session that ended as such", () => {
    expect(
      googlePhotosNotice({ kind: "failed", reason: "network" }, keys)?.message
    ).toBe("photos.google.errors.network");
    expect(
      googlePhotosNotice({ kind: "failed", reason: "session-expired" }, keys)
        ?.message
    ).toBe("photos.google.errors.sessionExpired");
    expect(
      googlePhotosNotice({ kind: "failed", reason: "session-expired" }, t)
        ?.message
    ).toBe(
      "Your choice in Google Photos has expired. Press “Add from Google Photos” to start again."
    );
  });

  it("brings the way to reconnect only when the access is gone", () => {
    for (const reason of FAILURES) {
      const notice = googlePhotosNotice({ kind: "failed", reason }, t);
      if (reason === "sign-in-required") {
        expect(notice?.action).toBe("reconnect");
      } else {
        expect(notice, reason).not.toHaveProperty("action");
      }
    }
    const others: GooglePhotosResult[] = [
      imported({ added: 2, failed: 1 }),
      imported({ added: 2, failed: 1 }, 0, "network"),
      { kind: "connected" },
      { kind: "timeout" },
      { kind: "tray-full" }
    ];
    for (const result of others) {
      expect(googlePhotosNotice(result, t), result.kind).not.toHaveProperty(
        "action"
      );
    }
  });

  it("says that the downloads failed for want of a network, last of all", () => {
    expect(
      googlePhotosNotice(imported({ added: 2, failed: 3 }, 1, "network"), keys)
    ).toEqual({
      type: "warning",
      message:
        "photos.import.added · photos.google.ignored · photos.google.failedOffline"
    });
    expect(
      googlePhotosNotice(imported({ added: 1, failed: 2 }, 0, "network"), t)
    ).toEqual({
      type: "warning",
      message:
        "1 photo added · 2 photos could not be downloaded: Google Photos could not be reached. Check your internet connection, then choose them again."
    });
    expect(
      googlePhotosNotice(imported({ failed: 1 }, 0, "network"), t)
    ).toEqual({
      type: "negative",
      message:
        "1 photo could not be downloaded: Google Photos could not be reached. Check your internet connection, then choose it again."
    });
  });

  it("says that the downloads failed for want of an access, with the way to reconnect", () => {
    expect(
      googlePhotosNotice(
        imported({ added: 2, duplicates: 1, failed: 3 }, 0, "sign-in-required"),
        keys
      )
    ).toEqual({
      type: "warning",
      message:
        "photos.import.added · photos.import.duplicates · photos.google.failedSignIn",
      action: "reconnect"
    });
    expect(
      googlePhotosNotice(imported({ failed: 2 }, 0, "sign-in-required"), t)
    ).toEqual({
      type: "negative",
      message:
        "2 photos could not be downloaded: A4 Photos no longer has access to Google Photos. Connect again, then choose them again.",
      action: "reconnect"
    });
  });

  it("keeps the plain count, in its place, when the cause is not known", () => {
    expect(
      googlePhotosNotice(imported({ added: 2, failed: 1, stopped: 1 }, 1), keys)
    ).toEqual({
      type: "warning",
      message:
        "photos.import.added · photos.google.failed · photos.import.stopped · photos.google.ignored"
    });
  });

  it.each(LOCALES)(
    "has a message of its own for each failure in %s",
    locale => {
      const told = FAILURES.map(
        reason =>
          googlePhotosNotice({ kind: "failed", reason }, translator(locale))
            ?.message
      );

      for (const message of told) {
        expect(message).toBeTypeOf("string");
        // A missing message comes back as its key.
        expect(message).not.toMatch(/^photos\./);
      }
      expect(new Set(told).size).toBe(FAILURES.length);
    }
  );

  it.each(LOCALES)("names the product in full in %s", locale => {
    const say = translator(locale);
    const results: GooglePhotosResult[] = [
      { kind: "connected" },
      { kind: "failed", reason: "sign-in-required" },
      { kind: "failed", reason: "no-google-photos" },
      { kind: "failed", reason: "too-many-sessions" },
      { kind: "failed", reason: "unknown" }
    ];

    for (const result of results) {
      expect(googlePhotosNotice(result, say)?.message).toContain(
        "Google Photos"
      );
    }
  });
});

describe("notice of a disconnection", () => {
  it("confirms an access that is gone", () => {
    for (const result of ["revoked", "nothing-to-revoke"] as const) {
      expect(googleDisconnectNotice(result, t)).toEqual({
        type: "positive",
        message: "Disconnected from Google Photos"
      });
    }
  });

  it("does not claim an access Google did not revoke is gone", () => {
    const notice = googleDisconnectNotice("revoke-failed", t);

    expect(notice?.type).toBe("negative");
    expect(notice?.message).not.toBe(
      googleDisconnectNotice("revoked", t)?.message
    );
  });

  it("does not claim an access is gone when the connection has only expired", () => {
    const notice = googleDisconnectNotice("expired", t);

    expect(notice?.type).toBe("info");
    expect(notice?.message).toContain("no longer connected");
    expect(notice?.message).not.toBe(
      googleDisconnectNotice("revoked", t)?.message
    );
    // Where the access can still be removed.
    expect(notice?.message).toContain("Google account");
  });

  it("reports a disconnection that failed, and what to do about it", () => {
    // The key, not the text: both outcomes share one sentence.
    for (const result of ["failed", "revoke-failed"] as const) {
      expect(googleDisconnectNotice(result, keys)).toEqual({
        type: "negative",
        message: "photos.google.errors.disconnectFailed"
      });
    }
    expect(googleDisconnectNotice("failed", t)?.message).toBe(
      "Could not disconnect from Google Photos. Check your internet connection and try again."
    );
  });

  it("says nothing when something else was running", () => {
    expect(googleDisconnectNotice("busy", t)).toBeNull();
  });

  it.each(LOCALES)("has a message for each outcome in %s", locale => {
    for (const result of DISCONNECTIONS) {
      const message = googleDisconnectNotice(
        result,
        translator(locale)
      )?.message;
      expect(message, result).toBeTypeOf("string");
      expect(message, result).not.toMatch(/^photos\./);
    }
  });
});
