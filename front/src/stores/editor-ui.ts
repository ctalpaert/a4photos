import { defineStore } from "pinia";
import { ref, watch } from "vue";

import type { Item } from "@/editor/types";

import { useDocumentStore } from "./document";

export const useEditorUiStore = defineStore("editor-ui", () => {
  const documentStore = useDocumentStore();

  const gridEnabled = ref(false);
  const cropItemId = ref<string | null>(null);
  const editingTextId = ref<string | null>(null);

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
    stopTextEdit
  };
});
