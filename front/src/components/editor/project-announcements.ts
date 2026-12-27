/**
 * What a screen reader is told of an export or a print while it runs.
 *
 * The caption of the progress changes with every page, far faster than it
 * can be said: a live region holding it would queue two hundred sentences
 * for a long document. What is said is the caption of the moment, at the
 * start, when the work goes from one stage to another (waiting, pages, the
 * end of the file), and otherwise for a new page once the last sentence
 * has had the time to be heard.
 */

/** Between two page counts that are said. */
export const ANNOUNCE_INTERVAL_MS = 5000;

/** The progress the last announcement was made for, and when. */
export interface Announced {
  done: number;
  total: number;
  at: number;
}

/**
 * Whether the progress of an output is to be said now. `last` is null when
 * nothing was said yet of this export or print.
 */
export function announcesProgress(
  last: Announced | null,
  progress: { done: number; total: number },
  now: number
): boolean {
  if (last === null) return true;
  // Another stage: the pages start, or they are all made.
  if (last.total > 0 !== progress.total > 0) return true;
  if (progress.total <= 0) return false;
  if (progress.done === last.done && progress.total === last.total) {
    return false;
  }
  return now - last.at >= ANNOUNCE_INTERVAL_MS;
}
