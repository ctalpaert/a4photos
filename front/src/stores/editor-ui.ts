import { defineStore } from "pinia";
import { markRaw, ref, shallowRef, watch } from "vue";

import type { Item, Point } from "@/editor/types";

import { useDocumentStore } from "./document";

/**
 * What the canvas tells the rest of the app about where it is on the screen.
 * The photo panel lives in the layout and the canvas in the routed page: the
 * panel reaches it through the store, to drop a photo at a pointer position.
 * Points are in the coordinates of the browser viewport (clientX, clientY).
 */
export interface CanvasBridge {
  /**
   * The point in page millimetres; it may lie outside the page. Null while
   * the canvas is not laid out.
   */
  clientToPage(client: Point): Point | null;
  /** Whether the point is over the canvas element. */
  containsClient(client: Point): boolean;
}

/** What the user wants done with changes that are in no file. */
export type UnsavedChoice = "save" | "discard" | "cancel";

export const useEditorUiStore = defineStore("editor-ui", () => {
  const documentStore = useDocumentStore();

  const gridEnabled = ref(false);
  const cropItemId = ref<string | null>(null);
  const editingTextId = ref<string | null>(null);

  /**
   * The photo panel is docked beside the page. It follows the width of the
   * window and is written by the editor layout only (pages/index.vue).
   */
  const photoPanelDocked = ref(false);
  /** The photo panel is shown as a full-screen dialog; never while docked. */
  const photoDialogOpen = ref(false);

  /** The About dialog is shown. */
  const aboutDialogOpen = ref(false);

  const canvasBridge = shallowRef<CanvasBridge | null>(null);

  /**
   * The user is being asked what becomes of the changes that are in no file,
   * before the document is replaced. Asked here and not by a component: the
   * question is put by whichever bar, menu or key started the action, and
   * answered by the one dialog of the editor.
   */
  const unsavedPrompt = ref(false);
  let answerPrompt: ((choice: UnsavedChoice) => void) | null = null;

  function hasType(id: string, type: Item["type"]): boolean {
    return documentStore.currentPage.items.some(
      item => item.id === id && item.type === type
    );
  }

  function toggleGrid(): void {
    gridEnabled.value = !gridEnabled.value;
  }

  function startCrop(id: string): void {
    if (!hasType(id, "photo")) return;
    editingTextId.value = null;
    cropItemId.value = id;
    documentStore.select(id);
  }

  function stopCrop(): void {
    cropItemId.value = null;
  }

  function startTextEdit(id: string): void {
    if (!hasType(id, "text")) return;
    cropItemId.value = null;
    editingTextId.value = id;
    documentStore.select(id);
  }

  function stopTextEdit(): void {
    editingTextId.value = null;
  }

  /**
   * A dialog left open when the window became wide enough for the docked
   * panel must not come back when the window is narrowed again.
   */
  function setPhotoPanelDocked(docked: boolean): void {
    photoPanelDocked.value = docked;
    if (docked) photoDialogOpen.value = false;
  }

  function openPhotoDialog(): void {
    if (!photoPanelDocked.value) photoDialogOpen.value = true;
  }

  function closePhotoDialog(): void {
    photoDialogOpen.value = false;
  }

  function openAboutDialog(): void {
    aboutDialogOpen.value = true;
  }

  function closeAboutDialog(): void {
    aboutDialogOpen.value = false;
  }

  /**
   * Asks what to do with the unsaved changes. A second question while one
   * is open is answered "cancel": it comes from a second press of the action
   * that is already waiting.
   */
  function askUnsaved(): Promise<UnsavedChoice> {
    if (answerPrompt) return Promise.resolve("cancel");
    unsavedPrompt.value = true;
    return new Promise(resolve => {
      answerPrompt = resolve;
    });
  }

  /** The answer of the dialog; does nothing when no question is open. */
  function answerUnsaved(choice: UnsavedChoice): void {
    const answer = answerPrompt;
    answerPrompt = null;
    unsavedPrompt.value = false;
    answer?.(choice);
  }

  /** Called by the canvas when it is mounted, and with null when it leaves. */
  function setCanvasBridge(bridge: CanvasBridge | null): void {
    canvasBridge.value = bridge ? markRaw(bridge) : null;
  }

  /**
   * The page point, in millimetres, under a point of the browser viewport;
   * null when there is no canvas or when the point is not over it.
   */
  function pageFromClient(client: Point): Point | null {
    const bridge = canvasBridge.value;
    if (!bridge?.containsClient(client)) return null;
    return bridge.clientToPage(client);
  }

  /**
   * Ends whatever is being edited, before an action that selects something
   * else or changes the page. Ended first, the edit is an undo step of its
   * own instead of being part of that action, or lost: the canvas applies a
   * crop to the item it finds on the page shown, and a photo arrives when
   * its file has been read and decoded, which can be seconds after it was
   * asked for, while a text or a font size is being typed. Leaving the field
   * applies what it holds.
   *
   * Only a field is left: a button pressed with the keyboard, or the control
   * reached with Tab while a photo was on its way, keeps the focus.
   */
  function settleEdits(): void {
    // Stores also run where there is no DOM (unit tests).
    if (typeof document !== "undefined") {
      const active = document.activeElement;
      if (active instanceof HTMLElement && active.matches("input, textarea")) {
        active.blur();
      }
    }
    stopCrop();
  }

  // Both modes act on the selected item of the page shown. The watchers are
  // synchronous so that no caller can observe a mode whose item is gone.
  watch(
    () => documentStore.selectedId,
    selected => {
      if (cropItemId.value !== selected) stopCrop();
      if (editingTextId.value !== selected) stopTextEdit();
    },
    { flush: "sync" }
  );
  watch(
    () => documentStore.currentPageIndex,
    () => {
      stopCrop();
      stopTextEdit();
    },
    { flush: "sync" }
  );

  return {
    gridEnabled,
    toggleGrid,
    cropItemId,
    startCrop,
    stopCrop,
    editingTextId,
    startTextEdit,
    stopTextEdit,
    photoPanelDocked,
    photoDialogOpen,
    setPhotoPanelDocked,
    openPhotoDialog,
    closePhotoDialog,
    aboutDialogOpen,
    openAboutDialog,
    closeAboutDialog,
    unsavedPrompt,
    askUnsaved,
    answerUnsaved,
    setCanvasBridge,
    pageFromClient,
    settleEdits
  };
});
