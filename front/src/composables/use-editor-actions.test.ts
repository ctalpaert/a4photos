import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { reactive } from "vue";
import type { ComputedRef } from "vue";

import { PROJECT_LIMITS } from "@/editor/project-schema";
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

// The project store is tested on its own, with its services: here it is
// what the actions read of it. The five actions that go through it are
// tested with use-project-actions.
const mocks = vi.hoisted(() => ({
  notify: vi.fn(),
  project: {
    busy: false,
    canReplace: true,
    dirty: false,
    progress: null as { activity: string; done: number; total: number } | null
  },
  projectActions: {
    newDocument: vi.fn(() => Promise.resolve()),
    open: vi.fn(() => Promise.resolve()),
    save: vi.fn(() => Promise.resolve()),
    exportPdf: vi.fn(() => Promise.resolve()),
    print: vi.fn(() => Promise.resolve())
  }
}));

vi.mock("@/stores/project", () => ({ useProjectStore: () => project }));
vi.mock("./use-notify", () => ({ useNotify: () => mocks.notify }));
vi.mock("./use-project-actions", () => ({
  useProjectActions: () => mocks.projectActions
}));

const project = reactive(mocks.project);

let documentStore: ReturnType<typeof useDocumentStore>;
let editorUi: ReturnType<typeof useEditorUiStore>;
let library: ReturnType<typeof useLibraryStore>;
let view: ReturnType<typeof useViewStore>;
let actions: ComputedRef<Record<ToolbarActionKey, ToolbarAction>>;

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(project, {
    busy: false,
    canReplace: true,
    dirty: false,
    progress: null
  });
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

  it("opens the About dialog, even while the project is busy", () => {
    Object.assign(project, { busy: true, canReplace: false });

    expect(actions.value.about.disable).toBe(false);
    expect(actions.value.about.label).toBe("editor.toolbar.about");
    actions.value.about.run();

    expect(editorUi.aboutDialogOpen).toBe(true);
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

  it("is not busy while the library is only locked by the project", () => {
    library.lock();

    expect(library.busy).toBe(true);
    expect(actions.value.photos.busy).toBe(false);
  });

  it("is the only action an import makes busy", () => {
    library.progress = { phase: "picking", done: 0, total: 0 };

    const busy = Object.values(actions.value)
      .filter(action => action.busy)
      .map(action => action.key);
    expect(busy).toEqual(["photos"]);
  });
});

describe("document actions", () => {
  it("start new, open and save", () => {
    run("new");
    expect(mocks.projectActions.newDocument).toHaveBeenCalledTimes(1);

    run("open");
    expect(mocks.projectActions.open).toHaveBeenCalledTimes(1);

    run("save");
    expect(mocks.projectActions.save).toHaveBeenCalledTimes(1);
  });

  it("are all three allowed on a document without changes or file", () => {
    expect(actions.value.new.disable).toBe(false);
    expect(actions.value.open.disable).toBe(false);
    expect(actions.value.save.disable).toBe(false);
  });

  it("refuse new and open, not save, while an import runs", () => {
    project.canReplace = false;

    expect(actions.value.new.disable).toBe(true);
    expect(actions.value.open.disable).toBe(true);
    expect(actions.value.save.disable).toBe(false);
  });

  it("refuse all three while the project is busy", () => {
    project.busy = true;
    project.canReplace = false;

    expect(actions.value.new.disable).toBe(true);
    expect(actions.value.open.disable).toBe(true);
    expect(actions.value.save.disable).toBe(true);
  });

  it("show save as busy while the document is written, and only then", () => {
    project.progress = { activity: "opening", done: 0, total: 0 };
    expect(actions.value.save.busy).toBe(false);

    project.progress = { activity: "saving", done: 40, total: 100 };
    expect(actions.value.save.busy).toBe(true);
    expect(actions.value.open.busy).toBe(false);
  });

  it("start the PDF export and the print", () => {
    run("exportPdf");
    expect(mocks.projectActions.exportPdf).toHaveBeenCalledTimes(1);
    expect(mocks.projectActions.print).not.toHaveBeenCalled();

    run("print");
    expect(mocks.projectActions.print).toHaveBeenCalledTimes(1);
  });

  it("allow the PDF export and the print on a document without changes or file", () => {
    expect(actions.value.exportPdf.disable).toBe(false);
    expect(actions.value.print.disable).toBe(false);
  });

  it("refuse the PDF export and the print while an import runs or the project is busy", () => {
    project.canReplace = false;

    expect(actions.value.exportPdf.disable).toBe(true);
    expect(actions.value.print.disable).toBe(true);

    project.busy = true;

    expect(actions.value.exportPdf.disable).toBe(true);
    expect(actions.value.print.disable).toBe(true);
  });

  it("show as busy the one of export and print that runs, and only that one", () => {
    project.progress = { activity: "exporting", done: 3, total: 12 };
    expect(actions.value.exportPdf.busy).toBe(true);
    expect(actions.value.print.busy).toBe(false);
    expect(actions.value.save.busy).toBe(false);

    project.progress = { activity: "printing", done: 0, total: 0 };
    expect(actions.value.exportPdf.busy).toBe(false);
    expect(actions.value.print.busy).toBe(true);

    project.progress = { activity: "saving", done: 40, total: 100 };
    expect(actions.value.exportPdf.busy).toBe(false);
    expect(actions.value.print.busy).toBe(false);
  });

  it("draw the attention to save while changes are in no file", () => {
    expect(actions.value.save.attention).toBe(false);

    project.dirty = true;

    const waiting = Object.values(actions.value)
      .filter(action => action.attention)
      .map(action => action.key);
    expect(waiting).toEqual(["save"]);
    // Save is still what it was: the dot is no state of the button.
    expect(actions.value.save.disable).toBe(false);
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

  it("say nothing while there is room", () => {
    run("addPage");
    run("addText");
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it("add no page to a document that is full, and say so", () => {
    for (let count = 1; count < PROJECT_LIMITS.pages; count++) {
      documentStore.addPage();
    }
    const revision = documentStore.revision;
    const shown = documentStore.currentPageIndex;
    // Enabled: a disabled button could not say why.
    expect(actions.value.addPage.disable).toBe(false);

    run("addPage");

    expect(documentStore.pageCount).toBe(PROJECT_LIMITS.pages);
    expect(documentStore.currentPageIndex).toBe(shown);
    expect(documentStore.revision).toBe(revision);
    expect(mocks.notify).toHaveBeenCalledExactlyOnceWith({
      type: "info",
      message: "editor.limits.pages"
    });
  });

  it("leave a crop in progress alone when no page can be added", () => {
    for (let count = 1; count < PROJECT_LIMITS.pages; count++) {
      documentStore.addPage();
    }
    const photo = documentStore.addPhoto("asset-1", 400, 300);
    editorUi.startCrop(photo);

    run("addPage");

    expect(editorUi.cropItemId).toBe(photo);
  });

  it("add no text to a page that is full, and say so", () => {
    for (let count = 0; count < PROJECT_LIMITS.itemsPerPage; count++) {
      documentStore.addText("x");
    }
    const revision = documentStore.revision;
    const selected = documentStore.selectedId;
    expect(actions.value.addText.disable).toBe(false);

    run("addText");

    expect(documentStore.currentPage.items).toHaveLength(
      PROJECT_LIMITS.itemsPerPage
    );
    expect(documentStore.revision).toBe(revision);
    expect(documentStore.selectedId).toBe(selected);
    expect(mocks.notify).toHaveBeenCalledExactlyOnceWith({
      type: "info",
      message: "editor.limits.items"
    });

    // The limit is the one of a page: the next one takes a text.
    documentStore.addPage();
    run("addText");
    expect(documentStore.currentPage.items).toHaveLength(1);
    expect(mocks.notify).toHaveBeenCalledOnce();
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
