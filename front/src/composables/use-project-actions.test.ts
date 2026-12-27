import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useDocumentStore } from "@/stores/document";
import { useEditorUiStore } from "@/stores/editor-ui";
import type {
  ExportResult,
  OpenResult,
  PrintResult,
  SaveResult
} from "@/stores/project";

import { useProjectActions } from "./use-project-actions";
import type { ProjectActions } from "./use-project-actions";

// The project store is tested on its own, with its services: here it is
// what the actions ask of it, and what they do with its answers.
const mocks = vi.hoisted(() => ({
  notify: vi.fn<
    (notice: {
      type: string;
      message: string;
      timeout?: number;
      closeBtn?: string;
      actions?: {
        label: string;
        noCaps?: boolean;
        color?: string;
        handler: () => void;
      }[];
    }) => void
  >(),
  project: {
    canReplace: true,
    dirty: false,
    newDocument: vi.fn<() => Promise<boolean>>(),
    open: vi.fn<() => Promise<OpenResult>>(),
    save: vi.fn<() => Promise<SaveResult>>(),
    exportPdf: vi.fn<() => Promise<ExportResult>>(),
    print: vi.fn<() => Promise<PrintResult>>()
  }
}));

vi.mock("quasar", () => ({ useQuasar: () => ({ notify: mocks.notify }) }));
// Outside a component there is no i18n instance: a message is its key here.
vi.mock("vue-i18n", () => ({
  useI18n: () => ({ t: (key: string) => key })
}));
vi.mock("@/stores/project", () => ({
  useProjectStore: () => mocks.project
}));

const SAVED: SaveResult = { kind: "saved", name: "a.a4p", downloaded: false };

let documentStore: ReturnType<typeof useDocumentStore>;
let editorUi: ReturnType<typeof useEditorUiStore>;
let actions: ProjectActions;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.project.canReplace = true;
  mocks.project.dirty = false;
  mocks.project.newDocument.mockResolvedValue(true);
  mocks.project.open.mockResolvedValue({ kind: "opened", name: "b.a4p" });
  // As the store: a document that reached its file has no unsaved change.
  mocks.project.save.mockImplementation(() => {
    mocks.project.dirty = false;
    return Promise.resolve(SAVED);
  });
  mocks.project.exportPdf.mockResolvedValue({
    kind: "exported",
    name: "a.pdf",
    downloaded: false
  });
  mocks.project.print.mockResolvedValue({ kind: "started" });
  setActivePinia(createPinia());
  documentStore = useDocumentStore();
  editorUi = useEditorUiStore();
  actions = useProjectActions();
});

/** Lets what follows an answered question run. */
async function settle(): Promise<void> {
  for (let turn = 0; turn < 5; turn++) await Promise.resolve();
}

/**
 * An error as it is shown: these short keys get the least time a problem
 * stays, and the button that closes it.
 */
function problem(message: string): object {
  return {
    type: "negative",
    message,
    timeout: 8000,
    closeBtn: "common.close"
  };
}

function messages(): string[] {
  return mocks.notify.mock.calls.map(([notice]) => notice.message);
}

describe("save", () => {
  it("asks the store before anything is awaited, for the file dialog of a browser", () => {
    void actions.save();

    expect(mocks.project.save).toHaveBeenCalledTimes(1);
  });

  it("says where the document was saved", async () => {
    await actions.save();

    expect(mocks.notify).toHaveBeenCalledWith({
      type: "positive",
      message: "editor.project.saved"
    });
  });

  it("says why it failed", async () => {
    mocks.project.save.mockResolvedValue({
      kind: "failed",
      reason: "no-space"
    });

    await actions.save();

    expect(mocks.notify).toHaveBeenCalledWith(
      problem("editor.project.errors.noSpace")
    );
  });

  it("says nothing when the user backed out or the store was busy", async () => {
    mocks.project.save.mockResolvedValue({ kind: "cancelled" });
    await actions.save();
    mocks.project.save.mockResolvedValue({ kind: "busy" });
    await actions.save();

    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it("answers whether the document reached a file", async () => {
    expect(await actions.save()).toBe(true);
    for (const result of [
      { kind: "cancelled" },
      { kind: "busy" },
      { kind: "failed", reason: "no-space" }
    ] as const) {
      mocks.project.save.mockResolvedValue(result);
      expect(await actions.save()).toBe(false);
    }
  });

  it("never asks about unsaved changes", async () => {
    mocks.project.dirty = true;

    await actions.save();

    expect(editorUi.unsavedPrompt).toBe(false);
  });

  it("tells a failure nobody expected instead of rejecting", async () => {
    mocks.project.save.mockRejectedValue(new Error("boom"));

    await expect(actions.save()).resolves.toBe(false);
    expect(messages()).toEqual(["editor.project.errors.unknown"]);
  });
});

describe("export as PDF", () => {
  it("asks the store before anything is awaited, for the file dialog of a browser", () => {
    void actions.exportPdf();

    expect(mocks.project.exportPdf).toHaveBeenCalledTimes(1);
  });

  it("says where the PDF went", async () => {
    await actions.exportPdf();

    expect(mocks.notify).toHaveBeenCalledWith({
      type: "positive",
      message: "editor.project.exported"
    });
  });

  it("says a download for what it is", async () => {
    mocks.project.exportPdf.mockResolvedValue({
      kind: "exported",
      name: "a.pdf",
      downloaded: true
    });

    await actions.exportPdf();

    expect(messages()).toEqual(["editor.project.downloaded"]);
  });

  it("says why it failed", async () => {
    mocks.project.exportPdf.mockResolvedValue({
      kind: "failed",
      reason: "photo-unreadable",
      page: 3
    });

    await actions.exportPdf();

    expect(mocks.notify).toHaveBeenCalledWith(
      problem("editor.project.errors.outputPhoto")
    );
  });

  it("says nothing when the user backed out or the store was busy", async () => {
    mocks.project.exportPdf.mockResolvedValue({ kind: "cancelled" });
    await actions.exportPdf();
    mocks.project.exportPdf.mockResolvedValue({ kind: "busy" });
    await actions.exportPdf();

    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it("never asks about unsaved changes, and leaves them as they are", async () => {
    mocks.project.dirty = true;

    await actions.exportPdf();

    expect(editorUi.unsavedPrompt).toBe(false);
    expect(mocks.project.save).not.toHaveBeenCalled();
  });

  it("tells a failure nobody expected instead of rejecting", async () => {
    mocks.project.exportPdf.mockRejectedValue(new Error("boom"));

    await expect(actions.exportPdf()).resolves.toBeUndefined();
    expect(messages()).toEqual(["editor.project.errors.unknown"]);
  });
});

describe("print", () => {
  it("asks the store before anything is awaited", () => {
    void actions.print();

    expect(mocks.project.print).toHaveBeenCalledTimes(1);
  });

  it("says nothing once the print dialog of the system is there", async () => {
    await actions.print();

    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it("says nothing when the user gave up or the store was busy", async () => {
    mocks.project.print.mockResolvedValue({ kind: "cancelled" });
    await actions.print();
    mocks.project.print.mockResolvedValue({ kind: "busy" });
    await actions.print();

    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it("says why it failed", async () => {
    mocks.project.print.mockResolvedValue({
      kind: "failed",
      reason: "no-print-service"
    });

    await actions.print();

    expect(mocks.notify).toHaveBeenCalledWith(
      problem("editor.project.errors.printNoService")
    );
  });

  it("brings a button that opens the PDF when the browser did not print by itself", async () => {
    const open = vi.fn(() => true);
    mocks.project.print.mockResolvedValue({ kind: "manual", open });

    await actions.print();

    expect(mocks.notify).toHaveBeenCalledTimes(1);
    const notice = mocks.notify.mock.calls[0]?.[0];
    expect(notice).toMatchObject({
      type: "info",
      message: "editor.project.printManual"
    });
    expect(notice?.timeout).toBeGreaterThan(5000);
    // Good news that stays by its own time has no need of a way out.
    expect(notice).not.toHaveProperty("closeBtn");
    expect(notice?.actions).toEqual([
      {
        label: "editor.project.printOpen",
        color: "white",
        noCaps: true,
        handler: expect.any(Function)
      }
    ]);
    // Only the click opens the window: a browser blocks it otherwise.
    expect(open).not.toHaveBeenCalled();

    notice?.actions?.[0]?.handler();

    expect(open).toHaveBeenCalledTimes(1);
    expect(mocks.notify).toHaveBeenCalledTimes(1);
  });

  it("says so when the browser blocked the window of the PDF", async () => {
    mocks.project.print.mockResolvedValue({
      kind: "manual",
      open: () => false
    });

    await actions.print();
    mocks.notify.mock.calls[0]?.[0].actions?.[0]?.handler();

    expect(mocks.notify).toHaveBeenLastCalledWith(
      problem("editor.project.errors.popupBlocked")
    );
  });

  it("tells a failure nobody expected instead of rejecting", async () => {
    mocks.project.print.mockRejectedValue(new Error("boom"));

    await expect(actions.print()).resolves.toBeUndefined();
    expect(messages()).toEqual(["editor.project.errors.unknown"]);
  });
});

describe("open", () => {
  it("opens at once a document without changes, before anything is awaited", () => {
    void actions.open();

    expect(mocks.project.open).toHaveBeenCalledTimes(1);
    expect(editorUi.unsavedPrompt).toBe(false);
  });

  it("names the document that was opened", async () => {
    await actions.open();

    expect(mocks.notify).toHaveBeenCalledWith({
      type: "positive",
      message: "editor.project.opened"
    });
  });

  it("says why a file could not be opened", async () => {
    mocks.project.open.mockResolvedValue({
      kind: "failed",
      reason: "unsupported-version"
    });

    await actions.open();

    expect(messages()).toEqual(["editor.project.errors.unsupportedVersion"]);
  });

  it("says nothing when the user backed out", async () => {
    mocks.project.open.mockResolvedValue({ kind: "cancelled" });

    await actions.open();

    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it("does nothing while the document cannot be replaced", async () => {
    mocks.project.canReplace = false;
    mocks.project.dirty = true;

    await actions.open();

    expect(editorUi.unsavedPrompt).toBe(false);
    expect(mocks.project.open).not.toHaveBeenCalled();
  });

  it("ends a crop in progress before looking for changes", async () => {
    const photoId = documentStore.addPhoto("asset-1", 1600, 1200);
    editorUi.startCrop(photoId);

    await actions.open();

    expect(editorUi.cropItemId).toBeNull();
  });

  it("makes an undo step of a gesture in progress before looking for changes", async () => {
    const photoId = documentStore.addPhoto("asset-1", 1600, 1200);
    const steps = documentStore.revision;
    documentStore.updateItem(photoId, { x: 10 });

    await actions.open();

    expect(documentStore.revision).toBe(steps + 1);
  });

  describe("with unsaved changes", () => {
    beforeEach(() => {
      mocks.project.dirty = true;
    });

    it("asks first, and opens nothing meanwhile", async () => {
      void actions.open();
      await settle();

      expect(editorUi.unsavedPrompt).toBe(true);
      expect(mocks.project.open).not.toHaveBeenCalled();
      expect(mocks.project.save).not.toHaveBeenCalled();
    });

    it("stops on cancel", async () => {
      const done = actions.open();
      editorUi.answerUnsaved("cancel");
      await done;

      expect(mocks.project.open).not.toHaveBeenCalled();
      expect(mocks.project.save).not.toHaveBeenCalled();
      expect(mocks.notify).not.toHaveBeenCalled();
    });

    it("opens without saving on discard", async () => {
      const done = actions.open();
      editorUi.answerUnsaved("discard");
      await done;

      expect(mocks.project.save).not.toHaveBeenCalled();
      expect(mocks.project.open).toHaveBeenCalledTimes(1);
    });

    it("saves, then opens, and says both", async () => {
      const done = actions.open();
      editorUi.answerUnsaved("save");
      await done;

      expect(mocks.project.save).toHaveBeenCalledTimes(1);
      expect(mocks.project.open).toHaveBeenCalledTimes(1);
      expect(
        mocks.project.save.mock.invocationCallOrder[0] ?? Infinity
      ).toBeLessThan(mocks.project.open.mock.invocationCallOrder[0] ?? 0);
      expect(messages()).toEqual([
        "editor.project.saved",
        "editor.project.opened"
      ]);
    });

    it.each<SaveResult>([
      { kind: "cancelled" },
      { kind: "busy" },
      { kind: "failed", reason: "write-failed" }
    ])("keeps the document when the save ends as $kind", async result => {
      mocks.project.save.mockResolvedValue(result);

      const done = actions.open();
      editorUi.answerUnsaved("save");
      await done;

      expect(mocks.project.open).not.toHaveBeenCalled();
    });

    describe("when the document changes while it is saved", () => {
      beforeEach(() => {
        // The editor stays usable during a save: the first one ends with
        // the document still modified.
        mocks.project.save.mockImplementationOnce(() => Promise.resolve(SAVED));
      });

      it("asks again instead of dropping what was changed meanwhile", async () => {
        const done = actions.open();
        editorUi.answerUnsaved("save");
        await settle();

        expect(mocks.project.save).toHaveBeenCalledTimes(1);
        expect(editorUi.unsavedPrompt).toBe(true);
        expect(mocks.project.open).not.toHaveBeenCalled();

        editorUi.answerUnsaved("save");
        await done;
        expect(mocks.project.save).toHaveBeenCalledTimes(2);
        expect(mocks.project.open).toHaveBeenCalledTimes(1);
      });

      it("opens when the user then gives those changes up", async () => {
        const done = actions.open();
        editorUi.answerUnsaved("save");
        await settle();
        editorUi.answerUnsaved("discard");
        await done;

        expect(mocks.project.save).toHaveBeenCalledTimes(1);
        expect(mocks.project.open).toHaveBeenCalledTimes(1);
      });

      it("keeps the document when the user then cancels", async () => {
        const done = actions.open();
        editorUi.answerUnsaved("save");
        await settle();
        editorUi.answerUnsaved("cancel");
        await done;

        expect(mocks.project.open).not.toHaveBeenCalled();
      });
    });

    it("does not open over an import that started while the document was saved", async () => {
      mocks.project.save.mockImplementation(() => {
        mocks.project.dirty = false;
        mocks.project.canReplace = false;
        return Promise.resolve(SAVED);
      });

      const done = actions.open();
      editorUi.answerUnsaved("save");
      await done;

      expect(mocks.project.save).toHaveBeenCalledTimes(1);
      expect(mocks.project.open).not.toHaveBeenCalled();
    });

    it("asks once for two presses in a row, and opens once", async () => {
      const first = actions.open();
      const second = actions.open();
      await second;

      expect(mocks.project.open).not.toHaveBeenCalled();

      editorUi.answerUnsaved("discard");
      await first;

      expect(mocks.project.open).toHaveBeenCalledTimes(1);
    });
  });
});

describe("new document", () => {
  it("makes one at once from a document without changes, and says nothing", async () => {
    await actions.newDocument();

    expect(mocks.project.newDocument).toHaveBeenCalledTimes(1);
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it("asks first when changes are in no file", async () => {
    mocks.project.dirty = true;

    const done = actions.newDocument();
    await settle();
    expect(editorUi.unsavedPrompt).toBe(true);
    expect(mocks.project.newDocument).not.toHaveBeenCalled();

    editorUi.answerUnsaved("discard");
    await done;
    expect(mocks.project.newDocument).toHaveBeenCalledTimes(1);
  });

  it("keeps the document when the save asked for did not reach a file", async () => {
    mocks.project.dirty = true;
    mocks.project.save.mockResolvedValue({ kind: "cancelled" });

    const done = actions.newDocument();
    editorUi.answerUnsaved("save");
    await done;

    expect(mocks.project.newDocument).not.toHaveBeenCalled();
  });

  it("asks again when the document changed while it was saved", async () => {
    mocks.project.dirty = true;
    mocks.project.save.mockImplementationOnce(() => Promise.resolve(SAVED));

    const done = actions.newDocument();
    editorUi.answerUnsaved("save");
    await settle();
    expect(editorUi.unsavedPrompt).toBe(true);
    expect(mocks.project.newDocument).not.toHaveBeenCalled();

    editorUi.answerUnsaved("cancel");
    await done;
    expect(mocks.project.newDocument).not.toHaveBeenCalled();
  });

  it("saves first when asked to, then makes the new document", async () => {
    mocks.project.dirty = true;

    const done = actions.newDocument();
    editorUi.answerUnsaved("save");
    await done;

    expect(mocks.project.save).toHaveBeenCalledTimes(1);
    expect(mocks.project.newDocument).toHaveBeenCalledTimes(1);
    expect(messages()).toEqual(["editor.project.saved"]);
  });

  it("tells a failure nobody expected instead of rejecting", async () => {
    mocks.project.newDocument.mockRejectedValue(new Error("boom"));

    await expect(actions.newDocument()).resolves.toBeUndefined();
    expect(messages()).toEqual(["editor.project.errors.unknown"]);
  });
});
