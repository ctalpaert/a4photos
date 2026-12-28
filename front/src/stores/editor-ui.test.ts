import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useDocumentStore } from "./document";
import { useEditorUiStore } from "./editor-ui";
import type { CanvasBridge } from "./editor-ui";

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

afterEach(() => {
  vi.unstubAllGlobals();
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

describe("about dialog", () => {
  it("is closed by default, opens and closes", () => {
    expect(ui.aboutDialogOpen).toBe(false);
    ui.openAboutDialog();
    expect(ui.aboutDialogOpen).toBe(true);
    ui.closeAboutDialog();
    expect(ui.aboutDialogOpen).toBe(false);
  });

  it("leaves the document and what is being edited as they are", () => {
    ui.toggleGrid();
    ui.openAboutDialog();
    expect(ui.gridEnabled).toBe(true);
    expect(ui.cropItemId).toBeNull();
    expect(ui.editingTextId).toBeNull();
    expect(ui.photoDialogOpen).toBe(false);
  });
});

describe("photo panel", () => {
  it("is neither docked nor open as a dialog by default", () => {
    expect(ui.photoPanelDocked).toBe(false);
    expect(ui.photoDialogOpen).toBe(false);
  });

  it("opens and closes the dialog", () => {
    ui.openPhotoDialog();
    expect(ui.photoDialogOpen).toBe(true);
    ui.openPhotoDialog();
    expect(ui.photoDialogOpen).toBe(true);
    ui.closePhotoDialog();
    expect(ui.photoDialogOpen).toBe(false);
  });

  it("closes the dialog when the panel becomes docked, for good", () => {
    ui.openPhotoDialog();
    ui.setPhotoPanelDocked(true);
    expect(ui.photoPanelDocked).toBe(true);
    expect(ui.photoDialogOpen).toBe(false);

    ui.setPhotoPanelDocked(false);
    expect(ui.photoPanelDocked).toBe(false);
    expect(ui.photoDialogOpen).toBe(false);
  });

  it("keeps the dialog open while the panel stays undocked", () => {
    ui.openPhotoDialog();
    ui.setPhotoPanelDocked(false);
    expect(ui.photoDialogOpen).toBe(true);
  });

  it("does not open the dialog while the panel is docked", () => {
    ui.setPhotoPanelDocked(true);
    ui.openPhotoDialog();
    expect(ui.photoDialogOpen).toBe(false);
  });

  it("leaves the selection, a crop and a text edit as they are", () => {
    const changePanel = () => {
      ui.openPhotoDialog();
      ui.closePhotoDialog();
      ui.openPhotoDialog();
      ui.setPhotoPanelDocked(true);
      ui.setPhotoPanelDocked(false);
    };

    ui.startCrop(photoId);
    changePanel();
    expect(ui.cropItemId).toBe(photoId);
    expect(documentStore.selectedId).toBe(photoId);

    ui.startTextEdit(textId);
    changePanel();
    expect(ui.editingTextId).toBe(textId);
    expect(documentStore.selectedId).toBe(textId);
    expect(documentStore.canRedo).toBe(false);
  });
});

describe("canvas bridge", () => {
  const POINTER = { x: 400, y: 300 };

  function bridge(overCanvas: boolean) {
    return {
      clientToPage: vi.fn<CanvasBridge["clientToPage"]>(client => ({
        x: client.x / 4,
        y: client.y / 4
      })),
      containsClient: vi.fn<CanvasBridge["containsClient"]>(() => overCanvas)
    };
  }

  it("has no page point without a canvas", () => {
    expect(ui.pageFromClient(POINTER)).toBeNull();
  });

  it("gives the page point of the canvas for a point over it", () => {
    const canvas = bridge(true);
    ui.setCanvasBridge(canvas);

    expect(ui.pageFromClient(POINTER)).toEqual({ x: 100, y: 75 });
    expect(canvas.containsClient).toHaveBeenCalledWith(POINTER);
    expect(canvas.clientToPage).toHaveBeenCalledWith(POINTER);
  });

  it("has no page point for a point that is not over the canvas", () => {
    const canvas = bridge(false);
    ui.setCanvasBridge(canvas);

    expect(ui.pageFromClient(POINTER)).toBeNull();
    expect(canvas.clientToPage).not.toHaveBeenCalled();
  });

  it("has no page point while the canvas cannot place the point", () => {
    const canvas = bridge(true);
    canvas.clientToPage.mockReturnValue(null);
    ui.setCanvasBridge(canvas);

    expect(ui.pageFromClient(POINTER)).toBeNull();
  });

  it("forgets the canvas when the bridge is cleared", () => {
    const canvas = bridge(true);
    ui.setCanvasBridge(canvas);
    ui.setCanvasBridge(null);

    expect(ui.pageFromClient(POINTER)).toBeNull();
    expect(canvas.containsClient).not.toHaveBeenCalled();
  });

  it("uses the last canvas registered", () => {
    const first = bridge(true);
    ui.setCanvasBridge(first);
    ui.setCanvasBridge({
      clientToPage: () => ({ x: 1, y: 2 }),
      containsClient: () => true
    });

    expect(ui.pageFromClient(POINTER)).toEqual({ x: 1, y: 2 });
    expect(first.containsClient).not.toHaveBeenCalled();
  });
});

describe("settleEdits", () => {
  class FakeElement {
    blurred = false;

    constructor(private readonly tag: string) {}

    matches(selector: string): boolean {
      return selector.split(", ").includes(this.tag);
    }

    blur(): void {
      this.blurred = true;
    }
  }

  function focus(tag: string): FakeElement {
    const element = new FakeElement(tag);
    vi.stubGlobal("HTMLElement", FakeElement);
    vi.stubGlobal("document", { activeElement: element });
    return element;
  }

  it("stops a crop and keeps the selection, without a DOM", () => {
    expect(typeof document).toBe("undefined");
    ui.startCrop(photoId);
    ui.settleEdits();

    expect(ui.cropItemId).toBeNull();
    expect(documentStore.selectedId).toBe(photoId);
  });

  it("does nothing when nothing is being edited", () => {
    documentStore.select(textId);
    expect(() => ui.settleEdits()).not.toThrow();
    expect(documentStore.selectedId).toBe(textId);
  });

  it.each(["input", "textarea"])(
    "leaves a focused %s, which applies what it holds",
    tag => {
      const field = focus(tag);
      ui.settleEdits();
      expect(field.blurred).toBe(true);
    }
  );

  it("keeps the focus of a button pressed with the keyboard", () => {
    const button = focus("button");
    ui.startCrop(photoId);
    ui.settleEdits();

    expect(button.blurred).toBe(false);
    expect(ui.cropItemId).toBeNull();
  });

  it("copes with a page where nothing has the focus", () => {
    vi.stubGlobal("HTMLElement", FakeElement);
    vi.stubGlobal("document", { activeElement: null });
    ui.startCrop(photoId);
    ui.settleEdits();

    expect(ui.cropItemId).toBeNull();
  });
});

describe("unsaved changes prompt", () => {
  it("is closed until asked, and resolves with the answer", async () => {
    expect(ui.unsavedPrompt).toBe(false);

    const asked = ui.askUnsaved();
    expect(ui.unsavedPrompt).toBe(true);

    ui.answerUnsaved("discard");
    expect(ui.unsavedPrompt).toBe(false);
    await expect(asked).resolves.toBe("discard");
  });

  it("answers cancel to a second question while one is open", async () => {
    const first = ui.askUnsaved();

    await expect(ui.askUnsaved()).resolves.toBe("cancel");
    expect(ui.unsavedPrompt).toBe(true);

    ui.answerUnsaved("save");
    await expect(first).resolves.toBe("save");
  });

  it("can be asked again once answered", async () => {
    const first = ui.askUnsaved();
    ui.answerUnsaved("cancel");
    await expect(first).resolves.toBe("cancel");

    const second = ui.askUnsaved();
    expect(ui.unsavedPrompt).toBe(true);
    ui.answerUnsaved("save");
    await expect(second).resolves.toBe("save");
  });

  it("ignores an answer nobody asked for", () => {
    ui.answerUnsaved("save");

    expect(ui.unsavedPrompt).toBe(false);
  });
});
