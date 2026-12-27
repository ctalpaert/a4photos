/**
 * What the Android back button does on the editor, once the dialogs and
 * menus have had their turn (Quasar closes the one in front by itself).
 */

export interface BackContext {
  /** A dialog or a menu is on the screen, or on its way out. */
  overlayOpen: boolean;
  /** A photo is being cropped, or a text typed. */
  editing: boolean;
  /** A document is being opened, saved or restored. */
  busy: boolean;
}

export type BackAction =
  /** Something else answers the button, or nothing must. */
  | "ignore"
  /** The crop or the text being typed is applied: one step back. */
  | "end-edit"
  /** The work is written to the autosave, then the app closes. */
  | "exit";

export function backAction(context: BackContext): BackAction {
  if (context.overlayOpen) return "ignore";
  if (context.editing) return "end-edit";
  // Closing in the middle of a save could leave the file half written.
  if (context.busy) return "ignore";
  return "exit";
}
