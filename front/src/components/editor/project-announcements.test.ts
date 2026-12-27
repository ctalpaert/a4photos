import { describe, expect, it } from "vitest";

import {
  ANNOUNCE_INTERVAL_MS,
  announcesProgress
} from "./project-announcements";
import type { Announced } from "./project-announcements";

describe("announcesProgress", () => {
  it("says the start", () => {
    expect(announcesProgress(null, { done: 0, total: 0 }, 0)).toBe(true);
  });

  it("says the first page as soon as the pages start", () => {
    const last: Announced = { done: 0, total: 0, at: 1000 };
    expect(announcesProgress(last, { done: 1, total: 40 }, 1001)).toBe(true);
  });

  it("says the end of the pages at once", () => {
    const last: Announced = { done: 39, total: 40, at: 1000 };
    expect(announcesProgress(last, { done: 0, total: 0 }, 1001)).toBe(true);
  });

  it("does not repeat a stage that has no count", () => {
    const last: Announced = { done: 0, total: 0, at: 0 };
    expect(
      announcesProgress(last, { done: 0, total: 0 }, 10 * ANNOUNCE_INTERVAL_MS)
    ).toBe(false);
  });

  it("keeps quiet for the pages that follow closely", () => {
    const last: Announced = { done: 1, total: 40, at: 1000 };
    expect(
      announcesProgress(
        last,
        { done: 2, total: 40 },
        1000 + ANNOUNCE_INTERVAL_MS - 1
      )
    ).toBe(false);
  });

  it("says the page reached once the interval has passed", () => {
    const last: Announced = { done: 1, total: 40, at: 1000 };
    expect(
      announcesProgress(
        last,
        { done: 21, total: 40 },
        1000 + ANNOUNCE_INTERVAL_MS
      )
    ).toBe(true);
  });

  it("does not say the same page twice, however long it takes", () => {
    const last: Announced = { done: 3, total: 40, at: 1000 };
    expect(
      announcesProgress(
        last,
        { done: 3, total: 40 },
        1000 + 10 * ANNOUNCE_INTERVAL_MS
      )
    ).toBe(false);
  });

  it("says a few sentences only for a long document made fast", () => {
    // 200 pages, one every 250 ms: 50 s of work.
    let last: Announced | null = null;
    let said = 0;
    for (let page = 1; page <= 200; page++) {
      const now = page * 250;
      const progress = { done: page, total: 200 };
      if (announcesProgress(last, progress, now)) {
        said++;
        last = { ...progress, at: now };
      }
    }
    expect(said).toBeGreaterThanOrEqual(9);
    expect(said).toBeLessThanOrEqual(11);
  });
});
