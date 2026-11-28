import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it } from "vitest";

import { useDocumentStore } from "./document";
import { useEditorUiStore } from "./editor-ui";

let documentStore: ReturnType<typeof useDocumentStore>;
let ui: ReturnType<typeof useEditorUiStore>;
let photoId: string;
let textId: string;

beforeEach(() => {
  setActivePinia(createPinia());
  documentStore = useDocumentStore();
  ui = useEditorUiStore();
  photoId = documentStore.addPhoto("asset-1", 1600, 1200);
  textId = documentStore.addText("Text");
  documentStore.select(null);
});

describe("grid", () => {
  it("is off by default and toggles", () => {
    expect(ui.gridEnabled).toBe(false);
    ui.toggleGrid();
    expect(ui.gridEnabled).toBe(true);
    ui.toggleGrid();
    expect(ui.gridEnabled).toBe(false);
  });
});

describe("crop mode", () => {
  it("starts on a photo and selects it", () => {
    ui.startCrop(photoId);
    expect(ui.cropItemId).toBe(photoId);
    expect(documentStore.selectedId).toBe(photoId);
  });

  it("does not start on a text item or an unknown id", () => {
    ui.startCrop(textId);
    ui.startCrop("missing");
    expect(ui.cropItemId).toBeNull();
    expect(documentStore.selectedId).toBeNull();
  });

  it("stops without touching the selection", () => {
    ui.startCrop(photoId);
    ui.stopCrop();
    expect(ui.cropItemId).toBeNull();
    expect(documentStore.selectedId).toBe(photoId);
  });

  it("stops when another item is selected", () => {
    ui.startCrop(photoId);
    documentStore.select(textId);
    expect(ui.cropItemId).toBeNull();
  });

  it("stops when the selection is cleared", () => {
    ui.startCrop(photoId);
    documentStore.select(null);
    expect(ui.cropItemId).toBeNull();
  });

  it("stays on when the cropped photo is selected again or updated", () => {
    ui.startCrop(photoId);
    documentStore.select(photoId);
    documentStore.updateItem(photoId, { x: 20 });
    expect(ui.cropItemId).toBe(photoId);
  });

  it("stops when the cropped photo is removed", () => {
    ui.startCrop(photoId);
    documentStore.removeItem(photoId);
    expect(ui.cropItemId).toBeNull();
  });

  it("stops when undo removes the cropped photo", () => {
    documentStore.undo();
    ui.startCrop(photoId);
    documentStore.undo();
    expect(documentStore.currentPage.items).toEqual([]);
    expect(ui.cropItemId).toBeNull();
  });

  it("stops when the page changes", () => {
    documentStore.addPage();
    documentStore.goToPage(0);
    ui.startCrop(photoId);
    documentStore.goToPage(1);
    expect(ui.cropItemId).toBeNull();
  });

  it("stops when a page is added", () => {
    ui.startCrop(photoId);
    documentStore.addPage();
    expect(ui.cropItemId).toBeNull();
  });
});

describe("text editing", () => {
  it("starts on a text item and selects it", () => {
    ui.startTextEdit(textId);
    expect(ui.editingTextId).toBe(textId);
    expect(documentStore.selectedId).toBe(textId);
  });

  it("does not start on a photo or an unknown id", () => {
    ui.startTextEdit(photoId);
    ui.startTextEdit("missing");
    expect(ui.editingTextId).toBeNull();
    expect(documentStore.selectedId).toBeNull();
  });

  it("stops without touching the selection", () => {
    ui.startTextEdit(textId);
    ui.stopTextEdit();
    expect(ui.editingTextId).toBeNull();
    expect(documentStore.selectedId).toBe(textId);
  });

  it("stops when another item is selected or the selection is cleared", () => {
    ui.startTextEdit(textId);
    documentStore.select(photoId);
    expect(ui.editingTextId).toBeNull();

    ui.startTextEdit(textId);
    documentStore.select(null);
    expect(ui.editingTextId).toBeNull();
  });

  it("stays on while the edited text is updated", () => {
    ui.startTextEdit(textId);
    documentStore.updateItem(textId, { height: 25 }, { transient: true });
    expect(ui.editingTextId).toBe(textId);
  });

  it("stops when the page changes", () => {
    documentStore.addPage();
    documentStore.goToPage(0);
    ui.startTextEdit(textId);
    documentStore.goToPage(1);
    expect(ui.editingTextId).toBeNull();
  });
});

describe("crop and text editing together", () => {
  it("replaces text editing by crop", () => {
    ui.startTextEdit(textId);
    ui.startCrop(photoId);
    expect(ui.editingTextId).toBeNull();
    expect(ui.cropItemId).toBe(photoId);
    expect(documentStore.selectedId).toBe(photoId);
  });

  it("replaces crop by text editing", () => {
    ui.startCrop(photoId);
    ui.startTextEdit(textId);
    expect(ui.cropItemId).toBeNull();
    expect(ui.editingTextId).toBe(textId);
    expect(documentStore.selectedId).toBe(textId);
  });
});
