/** What a key press means to the document as a whole. */
export interface ProjectShortcut {
  key: "s" | "o" | "p";
  /**
   * False for a combination the app has no action for, and only takes from
   * the browser.
   */
  run: boolean;
}

/**
 * The shortcut of the document a key press is, null when it is none: Ctrl
 * or Cmd with S (save), O (open) or P (print), and nothing else held.
 *
 * Browsers have a second shortcut that prints the page shown, through the
 * print dialog of the system: Ctrl+Shift+P, and Cmd+Alt+P on a Mac. The
 * page shown is the editor, with its grid and its handles, never what the
 * user means to print: every Ctrl or Cmd with P is taken from the browser,
 * and only the plain one prints.
 */
export function projectShortcut(event: {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}): ProjectShortcut | null {
  if (!(event.ctrlKey || event.metaKey)) return null;
  const key = event.key.toLowerCase();
  const plain = !event.shiftKey && !event.altKey;
  // With Alt, a Mac gives the character the keyboard types for the key
  // ("π"), not the letter: the key is then known by its place. With Cmd
  // only: Ctrl with Alt is how Windows says AltGr, and the character that
  // types there ("ö" on a US-International keyboard) is the user's text.
  if (key === "p" || (event.metaKey && event.altKey && event.code === "KeyP")) {
    return { key: "p", run: plain };
  }
  if ((key === "s" || key === "o") && plain) return { key, run: true };
  return null;
}
