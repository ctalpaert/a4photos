import { nextTick, watch } from "vue";

/**
 * What gives the control that takes the focus when the action in progress
 * is over. One for the whole panel, whichever of its parts started the
 * action: the last click tells, and a click of the pointer takes back what
 * a key press before it had asked for.
 */
let wanted: (() => HTMLElement | null) | null = null;

/**
 * Keeps the focus of a keyboard user in the photo panel. The control that
 * was pressed may be gone when its action is over ("cancel", "stop"), or
 * have been disabled meanwhile: the focus is then nowhere, and the next Tab
 * starts from the top of the window.
 *
 * Only for an action started from the keyboard: after a pointer click the
 * focus is given up on purpose (see releasePointerFocus).
 *
 * @param idle whether everything the panel started is over; the same for
 * every part of the panel that calls this
 * @returns to be called with the click that starts an action, and with what
 * gives the control that takes the focus when the action is over
 */
export function useKeyboardRefocus(
  idle: () => boolean
): (event: Event, target: () => HTMLElement | null) => void {
  watch(idle, isIdle => {
    if (isIdle) void restoreKeyboardFocus();
  });

  return (event, target) => {
    // A click made with the keyboard has no click count.
    wanted = event instanceof MouseEvent && event.detail === 0 ? target : null;
  };
}

/**
 * Gives the focus to the control the last key press asked for, if the focus
 * is nowhere, and forgets the request. The panel does it by itself when what
 * it started is over; to be called for an action that ended without the
 * panel having been busy at all, and took the pressed control away: nothing
 * changed for the panel to see.
 */
export async function restoreKeyboardFocus(): Promise<void> {
  if (!wanted) return;
  const target = wanted;
  wanted = null;
  // The controls are enabled again once the panel is drawn anew.
  await nextTick();
  const element = target();
  const active = document.activeElement;
  // A focus the user moved elsewhere meanwhile is left where it is.
  if (element?.isConnected && (active === null || active === document.body)) {
    element.focus();
  }
}
