import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ComputedRef } from "vue";

import { UNAVAILABLE_ACTIONS } from "@/editor/toolbar";
import type { ToolbarActionKey } from "@/editor/toolbar";
import { useDocumentStore } from "@/stores/document";
import { useEditorUiStore } from "@/stores/editor-ui";
import { useLibraryStore } from "@/stores/library";
import { useViewStore } from "@/stores/view";

import { useEditorActions } from "./use-editor-actions";
import type { ToolbarAction } from "./use-editor-actions";

// Outside a component there is no i18n instance: a label is its key here.
vi.mock("vue-i18n", () => ({
  useI18n: () => ({ t: (key: string) => key })
}));

let documentStore: ReturnType<typeof useDocumentStore>;
let editorUi: ReturnType<typeof useEditorUiStore>;
let library: ReturnType<typeof useLibraryStore>;
let view: ReturnType<typeof useViewStore>;
let actions: ComputedRef<Record<ToolbarActionKey, ToolbarAction>>;

beforeEach(() => {
  setActivePinia(createPinia());
  documentStore = useDocumentStore();
  editorUi = useEditorUiStore();
  library = useLibraryStore();
  view = useViewStore();
  actions = useEditorActions();
});

function run(key: ToolbarActionKey): void {
  actions.value[key].run();
}

function pageIds(): string[] {
  return documentStore.pages.map(page => page.id);
}

describe("action registry", () => {
  it("gives every action its key, an icon and a label", () => {
    for (const [key, action] of Object.entries(actions.value)) {
      expect(action.key).toBe(key);
      expect(action.icon).not.toBe("");
      expect(action.label).not.toBe("");
    }
  });

  it("gives each action an icon and a label of its own", () => {
    const all = Object.values(actions.value);

    expect(new Set(all.map(action => action.icon)).size).toBe(all.length);
    expect(new Set(all.map(action => action.label)).size).toBe(all.length);
  });

  it("shows the file actions disabled, and running them changes nothing", () => {
    const before = JSON.stringify(documentStore.toProject());

    for (const key of UNAVAILABLE_ACTIONS) {
      expect(actions.value[key].disable).toBe(true);
      run(key);
    }

    expect(JSON.stringify(documentStore.toProject())).toBe(before);
    expect(documentStore.canUndo).toBe(false);
  });

  it("follows the stores", () => {
    expect(actions.value.undo.disable).toBe(true);
    expect(actions.value.delete.disable).toBe(true);

    documentStore.addPhoto("asset-1", 1600, 1200);

    expect(actions.value.undo.disable).toBe(false);
    expect(actions.value.delete.disable).toBe(false);
  });
});

describe("photos", () => {
  it("opens the photo dialog", () => {
    run("photos");

    expect(editorUi.photoDialogOpen).toBe(true);
  });

  it("is busy for as long as an import runs", () => {
    expect(actions.value.photos.busy).toBe(false);

    library.progress = { phase: "reading", done: 1, total: 3 };
    expect(actions.value.photos.busy).toBe(true);

    library.progress = null;
    expect(actions.value.photos.busy).toBe(false);
  });

  it("is the only action that can be busy", () => {
    library.progress = { phase: "picking", done: 0, total: 0 };

    const busy = Object.values(actions.value)
      .filter(action => action.busy)
      .map(action => action.key);
    expect(busy).toEqual(["photos"]);
  });
});

describe("add text", () => {
  it("adds a selected text with the default wording, as one undo step", () => {
    run("addText");

    const item = documentStore.selectedItem;
    expect(item?.type).toBe("text");
    expect(item?.type === "text" && item.text).toBe("editor.text.defaultText");
    expect(documentStore.currentPage.items).toHaveLength(1);

    documentStore.undo();
    expect(documentStore.currentPage.items).toHaveLength(0);
    expect(documentStore.canUndo).toBe(false);
  });

  it("ends a crop in progress first", () => {
    const photoId = documentStore.addPhoto("asset-1", 1600, 1200);
    editorUi.startCrop(photoId);

    run("addText");

    expect(editorUi.cropItemId).toBeNull();
    expect(documentStore.selectedItem?.type).toBe("text");
  });

  it("shows the whole page again, where the new text is", () => {
    view.pageZoom = { scale: 6, origin: { x: 20, y: 30 } };

    run("addText");

    expect(view.pageZoom).toBeNull();
  });
});

describe("item actions", () => {
  let first: string;
  let second: string;

  beforeEach(() => {
    first = documentStore.addPhoto("asset-1", 1600, 1200);
    second = documentStore.addPhoto("asset-2", 1600, 1200);
    documentStore.select(first);
  });

  it("do nothing without a selection", () => {
    documentStore.select(null);
    const before = JSON.stringify(documentStore.toProject());

    run("bringToFront");
    run("rotate");
    run("crop");
    run("delete");

    expect(JSON.stringify(documentStore.toProject())).toBe(before);
    expect(editorUi.cropItemId).toBeNull();
  });

  it("bring the selected item to the front", () => {
    run("bringToFront");

    expect(documentStore.currentPage.items.map(item => item.id)).toEqual([
      second,
      first
    ]);
  });

  it("rotate the selected item by a quarter turn", () => {
    run("rotate");

    expect(documentStore.selectedItem?.rotation).toBe(90);
  });

  it("start and end the crop of the selected photo", () => {
    run("crop");
    expect(editorUi.cropItemId).toBe(first);
    expect(actions.value.crop.pressed).toBe(true);

    run("crop");
    expect(editorUi.cropItemId).toBeNull();
    expect(actions.value.crop.pressed).toBe(false);
  });

  it("delete the selected item", () => {
    run("delete");

    expect(documentStore.currentPage.items.map(item => item.id)).toEqual([
      second
    ]);
    expect(documentStore.selectedId).toBeNull();
  });
});

describe("page settings", () => {
  it("toggle the grid", () => {
    expect(actions.value.grid.pressed).toBe(false);

    run("grid");

    expect(editorUi.gridEnabled).toBe(true);
    expect(actions.value.grid.pressed).toBe(true);
  });

  it("switch the orientation, showing the one the page switches to", () => {
    expect(actions.value.orientation.label).toBe("editor.toolbar.landscape");
    const portraitIcon = actions.value.orientation.icon;

    run("orientation");

    expect(documentStore.currentPage.orientation).toBe("landscape");
    expect(actions.value.orientation.label).toBe("editor.toolbar.portrait");
    expect(actions.value.orientation.icon).not.toBe(portraitIcon);

    run("orientation");

    expect(documentStore.currentPage.orientation).toBe("portrait");
  });
});

describe("page actions", () => {
  it("add a page right after the page shown, in its orientation", () => {
    documentStore.setOrientation("landscape");
    documentStore.addPage("portrait");
    documentStore.goToPage(0);
    const [first, last] = pageIds();

    run("addPage");

    expect(documentStore.pageCount).toBe(3);
    expect(documentStore.currentPageIndex).toBe(1);
    expect(documentStore.currentPage.orientation).toBe("landscape");
    expect(documentStore.currentPage.items).toEqual([]);
    expect(pageIds()[0]).toBe(first);
    expect(pageIds()[2]).toBe(last);
  });

  it("add a page as one undo step, which undo leaves for the page it was added from", () => {
    run("addPage");
    expect(documentStore.currentPageIndex).toBe(1);

    documentStore.undo();

    expect(documentStore.pageCount).toBe(1);
    expect(documentStore.currentPageIndex).toBe(0);
    expect(documentStore.canUndo).toBe(false);
  });

  it("go to the previous and to the next page, without an undo step", () => {
    documentStore.addPage();
    documentStore.addPage();
    documentStore.goToPage(1);

    run("previousPage");
    expect(documentStore.currentPageIndex).toBe(0);
    expect(actions.value.previousPage.disable).toBe(true);

    run("nextPage");
    run("nextPage");
    expect(documentStore.currentPageIndex).toBe(2);
    expect(actions.value.nextPage.disable).toBe(true);

    // The last step is still the page added last.
    documentStore.undo();
    expect(documentStore.pageCount).toBe(2);
  });

  it("stay on the page at both ends of the document", () => {
    documentStore.addPage();

    run("nextPage");
    expect(documentStore.currentPageIndex).toBe(1);

    documentStore.goToPage(0);
    run("previousPage");
    expect(documentStore.currentPageIndex).toBe(0);
  });

  it("delete the page shown, which undo brings back with its content", () => {
    documentStore.addPhoto("asset-1", 1600, 1200);
    documentStore.addPage();
    documentStore.goToPage(0);
    const [first, second] = pageIds();

    run("deletePage");

    expect(pageIds()).toEqual([second]);
    expect(documentStore.currentPageIndex).toBe(0);

    documentStore.undo();

    expect(pageIds()).toEqual([first, second]);
    expect(documentStore.currentPageIndex).toBe(0);
    expect(documentStore.currentPage.items).toHaveLength(1);
  });

  it("delete the last page while it is shown, and show the one before it", () => {
    documentStore.addPage();
    documentStore.addPage();
    const [first, second, third] = pageIds();

    run("deletePage");

    expect(pageIds()).toEqual([first, second]);
    expect(documentStore.currentPageIndex).toBe(1);

    documentStore.undo();

    expect(pageIds()).toEqual([first, second, third]);
    expect(documentStore.currentPageIndex).toBe(2);
  });

  it("keep the only page of a document", () => {
    expect(actions.value.deletePage.disable).toBe(true);

    run("deletePage");

    expect(documentStore.pageCount).toBe(1);
    expect(documentStore.canUndo).toBe(false);
  });

  it.each<ToolbarActionKey>([
    "addPage",
    "deletePage",
    "previousPage",
    "nextPage"
  ])("end what is being edited before %s changes the page", key => {
    documentStore.addPage();
    documentStore.addPage();
    documentStore.goToPage(1);
    const photoId = documentStore.addPhoto("asset-1", 1600, 1200);
    editorUi.startCrop(photoId);
    const settle = vi.spyOn(editorUi, "settleEdits");
    // The crop is over by the time the page changes: the canvas, which
    // applies it when it ends, still finds its photo on the page shown.
    const pagesAtCropEnd: number[] = [];
    editorUi.$subscribe(
      () => {
        if (editorUi.cropItemId === null) {
          pagesAtCropEnd.push(documentStore.currentPageIndex);
        }
      },
      { flush: "sync" }
    );

    run(key);

    expect(settle).toHaveBeenCalledTimes(1);
    expect(editorUi.cropItemId).toBeNull();
    expect(pagesAtCropEnd[0]).toBe(1);
  });
});
