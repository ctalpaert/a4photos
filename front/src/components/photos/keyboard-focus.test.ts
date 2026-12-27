import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { effectScope, nextTick, ref } from "vue";
import type { EffectScope, Ref } from "vue";

import { restoreKeyboardFocus, useKeyboardRefocus } from "./keyboard-focus";

/** The little of a click the helper reads. */
class FakeMouseEvent {
  constructor(readonly detail: number) {}
}

interface FakeElement {
  isConnected: boolean;
  focus: () => void;
}

/** A click of the keyboard, which has no click count, or of the pointer. */
function click(by: "keyboard" | "pointer"): Event {
  return new FakeMouseEvent(by === "keyboard" ? 0 : 1) as unknown as Event;
}

const body = {};
let page: { activeElement: unknown; body: unknown };
let scope: EffectScope;
let idle: Ref<boolean>;

function control(): { element: FakeElement; get: () => HTMLElement } {
  const element: FakeElement = {
    isConnected: true,
    focus: vi.fn<() => void>()
  };
  return { element, get: () => element as unknown as HTMLElement };
}

/** An action of the panel from its start to the moment the panel is drawn. */
async function runAction(): Promise<void> {
  idle.value = false;
  await nextTick();
  idle.value = true;
  await nextTick();
  await nextTick();
}

beforeEach(() => {
  page = { activeElement: body, body };
  vi.stubGlobal("document", page);
  vi.stubGlobal("MouseEvent", FakeMouseEvent);
  scope = effectScope();
  idle = ref(true);
});

afterEach(() => {
  scope.stop();
  vi.unstubAllGlobals();
});

function use(): ReturnType<typeof useKeyboardRefocus> {
  const started = scope.run(() => useKeyboardRefocus(() => idle.value));
  if (!started) throw new Error("the scope is stopped");
  return started;
}

describe("keyboard focus of the photo panel", () => {
  it("gives the focus back after an action started from the keyboard", async () => {
    const started = use();
    const button = control();

    started(click("keyboard"), button.get);
    await runAction();

    expect(button.element.focus).toHaveBeenCalledOnce();
  });

  it("leaves the focus alone after a pointer click", async () => {
    const started = use();
    const button = control();

    started(click("pointer"), button.get);
    await runAction();

    expect(button.element.focus).not.toHaveBeenCalled();
  });

  it("waits for the action to be over", async () => {
    const started = use();
    const button = control();

    started(click("keyboard"), button.get);
    idle.value = false;
    await nextTick();
    await nextTick();

    expect(button.element.focus).not.toHaveBeenCalled();
  });

  it("leaves a focus the user moved elsewhere where it is", async () => {
    const started = use();
    const button = control();
    page.activeElement = {};

    started(click("keyboard"), button.get);
    await runAction();

    expect(button.element.focus).not.toHaveBeenCalled();
  });

  it("does nothing when the control is gone", async () => {
    const started = use();
    const button = control();
    button.element.isConnected = false;

    started(click("keyboard"), button.get);
    await runAction();
    started(click("keyboard"), () => null);
    await runAction();

    expect(button.element.focus).not.toHaveBeenCalled();
  });

  it("gives the focus back once for one action", async () => {
    const started = use();
    const button = control();

    started(click("keyboard"), button.get);
    await runAction();
    await runAction();

    expect(button.element.focus).toHaveBeenCalledOnce();
  });

  it("lets a pointer click take back what a key press asked for, across the panel", async () => {
    const started = use();
    const startedElsewhere = use();
    const button = control();

    started(click("keyboard"), button.get);
    idle.value = false;
    await nextTick();
    startedElsewhere(click("pointer"), () => null);
    idle.value = true;
    await nextTick();
    await nextTick();

    expect(button.element.focus).not.toHaveBeenCalled();
  });

  it("follows the last key press, whichever part of the panel it was in", async () => {
    const started = use();
    const startedElsewhere = use();
    const first = control();
    const last = control();

    started(click("keyboard"), first.get);
    idle.value = false;
    await nextTick();
    startedElsewhere(click("keyboard"), last.get);
    idle.value = true;
    await nextTick();
    await nextTick();

    expect(first.element.focus).not.toHaveBeenCalled();
    expect(last.element.focus).toHaveBeenCalledOnce();
  });

  it("ignores what is not a click", async () => {
    const started = use();
    const button = control();

    started({ detail: 0 } as unknown as Event, button.get);
    await runAction();

    expect(button.element.focus).not.toHaveBeenCalled();
  });

  describe("after an action the panel was never busy with", () => {
    it("gives the focus back when asked to, once the panel is drawn", async () => {
      const started = use();
      const button = control();

      started(click("keyboard"), button.get);
      const restored = restoreKeyboardFocus();
      expect(button.element.focus).not.toHaveBeenCalled();
      await restored;

      expect(button.element.focus).toHaveBeenCalledOnce();
    });

    it("forgets the key press: a later action does not move the focus", async () => {
      const started = use();
      const button = control();

      started(click("keyboard"), button.get);
      await restoreKeyboardFocus();
      await runAction();
      await restoreKeyboardFocus();

      expect(button.element.focus).toHaveBeenCalledOnce();
    });

    it("leaves the focus alone after a pointer click", async () => {
      const started = use();
      const button = control();

      started(click("pointer"), button.get);
      await restoreKeyboardFocus();

      expect(button.element.focus).not.toHaveBeenCalled();
    });

    it("leaves a focus that is somewhere where it is", async () => {
      const started = use();
      const button = control();
      page.activeElement = {};

      started(click("keyboard"), button.get);
      await restoreKeyboardFocus();

      expect(button.element.focus).not.toHaveBeenCalled();
    });
  });
});
