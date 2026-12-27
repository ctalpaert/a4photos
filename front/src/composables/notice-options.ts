import type { Notice } from "@/components/photos/photo-notices";

/** A button a notice brings. */
export interface NoticeButton {
  label: string;
  handler: () => void;
  color?: string;
}

export interface NoticeExtra {
  /** In milliseconds, instead of the usual one; 0 stays until closed. */
  timeout?: number;
  actions?: NoticeButton[];
}

/** What `$q.notify` is given for a notice. */
export interface NoticeOptions {
  type: Notice["type"];
  message: string;
  timeout?: number;
  closeBtn?: string;
  actions?: {
    label: string;
    noCaps: true;
    handler: () => void;
    color?: string;
  }[];
}

/** A warning or an error stays at least this long. */
const MIN_PROBLEM_MS = 8_000;
/** And no longer than this by itself: it can be closed. */
const MAX_PROBLEM_MS = 20_000;
/** The time a slow reader takes, by character of the message. */
const READING_MS_PER_CHARACTER = 70;

/**
 * How a notice is shown. Good news and plain information go by in Quasar's
 * own time (5 s). A warning or an error asks the user to do something: it
 * stays for as long as its sentence takes to be read, and can be closed.
 *
 * @param closeLabel the name of the button that closes the notice, given
 * here so that it never depends on the language pack of Quasar
 */
export function noticeOptions(
  notice: Notice,
  closeLabel: string,
  extra: NoticeExtra = {}
): NoticeOptions {
  const problem = notice.type === "warning" || notice.type === "negative";
  const timeout =
    extra.timeout ??
    (problem
      ? Math.min(
          MAX_PROBLEM_MS,
          Math.max(
            MIN_PROBLEM_MS,
            READING_MS_PER_CHARACTER * notice.message.length
          )
        )
      : undefined);
  return {
    type: notice.type,
    message: notice.message,
    ...(timeout !== undefined && { timeout }),
    // A notice that never leaves by itself must have a way out.
    ...((problem || timeout === 0) && { closeBtn: closeLabel }),
    ...(extra.actions && {
      actions: extra.actions.map(({ label, handler, color }) => ({
        label,
        noCaps: true as const,
        handler,
        ...(color !== undefined && { color })
      }))
    })
  };
}
