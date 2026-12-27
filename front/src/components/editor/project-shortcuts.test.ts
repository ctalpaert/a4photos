import { describe, expect, it } from "vitest";

import { projectShortcut } from "./project-shortcuts";

function press(
  key: string,
  held: Partial<Record<"ctrl" | "meta" | "shift" | "alt", boolean>> = {},
  code?: string
) {
  return {
    key,
    ...(code !== undefined && { code }),
    ctrlKey: held.ctrl === true,
    metaKey: held.meta === true,
    shiftKey: held.shift === true,
    altKey: held.alt === true
  };
}

describe("projectShortcut", () => {
  it.each(["s", "o", "p"] as const)("is Ctrl or Cmd with %s", key => {
    expect(projectShortcut(press(key, { ctrl: true }))).toEqual({
      key,
      run: true
    });
    expect(projectShortcut(press(key, { meta: true }))).toEqual({
      key,
      run: true
    });
  });

  it("knows the key whatever its case", () => {
    // Caps Lock: the key comes as a capital without Shift being held.
    expect(projectShortcut(press("P", { ctrl: true }))).toEqual({
      key: "p",
      run: true
    });
  });

  it("is nothing without Ctrl or Cmd", () => {
    expect(projectShortcut(press("p"))).toBeNull();
    expect(projectShortcut(press("s", { alt: true }))).toBeNull();
    expect(projectShortcut(press("p", { shift: true }))).toBeNull();
  });

  it("is nothing for another key", () => {
    expect(projectShortcut(press("a", { ctrl: true }))).toBeNull();
    expect(projectShortcut(press("Enter", { meta: true }))).toBeNull();
  });

  it("leaves the other combinations of S and O to the browser", () => {
    expect(projectShortcut(press("S", { ctrl: true, shift: true }))).toBeNull();
    expect(projectShortcut(press("o", { meta: true, alt: true }))).toBeNull();
  });

  it("takes every print shortcut from the browser, and prints for the plain one only", () => {
    // "Print using the system dialog" of Chromium: it would print the editor.
    expect(projectShortcut(press("P", { ctrl: true, shift: true }))).toEqual({
      key: "p",
      run: false
    });
    expect(projectShortcut(press("p", { meta: true, alt: true }))).toEqual({
      key: "p",
      run: false
    });
    // What a Mac gives for Cmd+Alt+P: the character Alt types on that key.
    expect(
      projectShortcut(press("π", { meta: true, alt: true }, "KeyP"))
    ).toEqual({ key: "p", run: false });
    // Without Alt, the key is the letter the keyboard has there, whatever
    // its place.
    expect(projectShortcut(press("r", { ctrl: true }, "KeyP"))).toBeNull();
  });

  it("leaves the character AltGr types on the P key to the text", () => {
    // Windows says AltGr as Ctrl with Alt: "ö" on a US-International keyboard.
    expect(
      projectShortcut(press("ö", { ctrl: true, alt: true }, "KeyP"))
    ).toBeNull();
    // A layout that still gives the letter: the browser must not print.
    expect(
      projectShortcut(press("p", { ctrl: true, alt: true }, "KeyP"))
    ).toEqual({ key: "p", run: false });
  });
});
