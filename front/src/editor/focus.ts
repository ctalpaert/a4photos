/**
 * A button clicked with a pointer must not keep the focus: a focused button
 * swallows Enter and Space, so Enter would press it again instead of
 * confirming a crop on the canvas. Keyboard activation keeps the focus.
 *
 * Meant as the click handler of the root element of a bar or a panel.
 */
export function releasePointerFocus(event: MouseEvent): void {
  if (event.detail > 0 && document.activeElement instanceof HTMLElement) {
    document.activeElement.blur();
  }
}
