import { computed } from "vue";
import type { ComputedRef } from "vue";
import { useI18n } from "vue-i18n";

import { PROJECT_LIMITS } from "@/editor/project-schema";
import { actionState } from "@/editor/toolbar";
import type { ActionContext, ToolbarActionKey } from "@/editor/toolbar";
import { useDocumentStore } from "@/stores/document";
import { useEditorUiStore } from "@/stores/editor-ui";
import { useLibraryStore } from "@/stores/library";
import { useProjectStore } from "@/stores/project";
import { useViewStore } from "@/stores/view";

import { useNotify } from "./use-notify";
import { useProjectActions } from "./use-project-actions";

export interface ToolbarAction {
  key: ToolbarActionKey;
  icon: string;
  label: string;
  disable: boolean;
  /** The action is running and cannot be started again yet. */
  busy: boolean;
  /** State of a toggle; null for a plain action. */
  pressed: boolean | null;
  /**
   * The action has something waiting for the user: Save, while the document
   * has changes that are in no file. Shown as a dot, never as a reason to
   * disable anything.
   */
  attention: boolean;
  run: () => void;
}

/**
 * Every action of the editor bars, whichever bar or menu shows it: the
 * toolbar, its "more" menu and the page navigation pick theirs by key.
 */
export function useEditorActions(): ComputedRef<
  Record<ToolbarActionKey, ToolbarAction>
> {
  const { t } = useI18n();
  const notify = useNotify();
  const documentStore = useDocumentStore();
  const editorUi = useEditorUiStore();
  const library = useLibraryStore();
  const project = useProjectStore();
  const projectActions = useProjectActions();
  const view = useViewStore();

  function onSelection(run: (id: string) => void): () => void {
    return () => {
      const id = documentStore.selectedId;
      if (id !== null) run(id);
    };
  }

  function toggleCrop(id: string): void {
    if (editorUi.cropItemId === id) editorUi.stopCrop();
    else editorUi.startCrop(id);
  }

  function addText(): void {
    // Its button stays enabled on a full page, to say why nothing is added.
    if (!documentStore.canAddItem) {
      notify({
        type: "info",
        message: t("editor.limits.items", { max: PROJECT_LIMITS.itemsPerPage })
      });
      return;
    }
    // Adding an item selects it: what was being edited is ended first.
    editorUi.settleEdits();
    // The new text goes around the middle of the page, which a zoomed view
    // may not show.
    view.zoomToFit();
    documentStore.addText(t("editor.text.defaultText"));
  }

  /**
   * Right after the page shown and in its orientation: a document mostly
   * grows where the user is, with pages of one kind.
   */
  function addPage(): void {
    // Said before anything is settled: nothing changes in a full document.
    if (!documentStore.canAddPage) {
      notify({
        type: "info",
        message: t("editor.limits.pages", { max: PROJECT_LIMITS.pages })
      });
      return;
    }
    editorUi.settleEdits();
    documentStore.addPage(
      documentStore.currentPage.orientation,
      documentStore.currentPageIndex + 1
    );
  }

  function toggleOrientation(): void {
    documentStore.setOrientation(
      documentStore.currentPage.orientation === "landscape"
        ? "portrait"
        : "landscape"
    );
  }

  /**
   * A crop or a field being edited belongs to the page shown: it is applied
   * before the page changes, as an undo step of its own, or it would be
   * lost with the page it was made on.
   */
  function onPages(run: () => void): () => void {
    return () => {
      editorUi.settleEdits();
      run();
    };
  }

  return computed(() => {
    const context: ActionContext = {
      selected: documentStore.selectedItem,
      cropItemId: editorUi.cropItemId,
      gridEnabled: editorUi.gridEnabled,
      canUndo: documentStore.canUndo,
      canRedo: documentStore.canRedo,
      pageIndex: documentStore.currentPageIndex,
      pageCount: documentStore.pageCount,
      projectBusy: project.busy,
      canReplaceDocument: project.canReplace,
      canAddPage: documentStore.canAddPage,
      canAddItem: documentStore.canAddItem
    };
    const landscape = documentStore.currentPage.orientation === "landscape";

    function action(
      key: ToolbarActionKey,
      icon: string,
      label: string,
      run: () => void,
      busy = false,
      attention = false
    ): ToolbarAction {
      return {
        key,
        icon,
        label,
        busy,
        attention,
        run,
        ...actionState(key, context)
      };
    }

    return {
      photos: action(
        "photos",
        "photo_library",
        t("editor.toolbar.photos"),
        editorUi.openPhotoDialog,
        // An import goes on when the dialog is closed: the button shows it.
        // Not `library.busy`, which is also true while the library is
        // locked by a document being opened: that is no import.
        library.progress !== null
      ),
      // Not the icon of "add a page" with another name: a new document
      // replaces the one that is open.
      new: action(
        "new",
        "insert_drive_file",
        t("editor.toolbar.new"),
        () => void projectActions.newDocument()
      ),
      // Open, Save and Export are called from the click itself, with nothing
      // awaited before: a browser only shows its file dialog there.
      open: action(
        "open",
        "folder_open",
        t("editor.toolbar.open"),
        () => void projectActions.open()
      ),
      save: action(
        "save",
        "save",
        t("editor.toolbar.save"),
        () => void projectActions.save(),
        project.progress?.activity === "saving",
        project.dirty
      ),
      exportPdf: action(
        "exportPdf",
        "picture_as_pdf",
        t("editor.toolbar.exportPdf"),
        () => void projectActions.exportPdf(),
        project.progress?.activity === "exporting"
      ),
      print: action(
        "print",
        "print",
        t("editor.toolbar.print"),
        () => void projectActions.print(),
        project.progress?.activity === "printing"
      ),
      undo: action(
        "undo",
        "undo",
        t("editor.toolbar.undo"),
        documentStore.undo
      ),
      redo: action(
        "redo",
        "redo",
        t("editor.toolbar.redo"),
        documentStore.redo
      ),
      addText: action(
        "addText",
        "text_fields",
        t("editor.toolbar.addText"),
        addText
      ),
      bringToFront: action(
        "bringToFront",
        "flip_to_front",
        t("editor.toolbar.bringToFront"),
        onSelection(documentStore.bringToFront)
      ),
      rotate: action(
        "rotate",
        "rotate_right",
        t("editor.toolbar.rotate"),
        onSelection(id => documentStore.rotateBy(id, 90))
      ),
      crop: action(
        "crop",
        "crop",
        t("editor.toolbar.crop"),
        onSelection(toggleCrop)
      ),
      delete: action(
        "delete",
        "delete",
        t("editor.toolbar.delete"),
        onSelection(documentStore.removeItem)
      ),
      grid: action(
        "grid",
        "grid_on",
        t("editor.toolbar.grid"),
        editorUi.toggleGrid
      ),
      // The icon and the label show the orientation the page switches to.
      orientation: action(
        "orientation",
        landscape ? "crop_portrait" : "crop_landscape",
        landscape
          ? t("editor.toolbar.portrait")
          : t("editor.toolbar.landscape"),
        toggleOrientation
      ),
      // No confirmation: undo brings the page back with what was on it.
      deletePage: action(
        "deletePage",
        "delete_sweep",
        t("editor.pages.delete"),
        onPages(() => documentStore.removePage(documentStore.currentPageIndex))
      ),
      previousPage: action(
        "previousPage",
        "chevron_left",
        t("editor.pages.previous"),
        onPages(() =>
          documentStore.goToPage(documentStore.currentPageIndex - 1)
        )
      ),
      nextPage: action(
        "nextPage",
        "chevron_right",
        t("editor.pages.next"),
        onPages(() =>
          documentStore.goToPage(documentStore.currentPageIndex + 1)
        )
      ),
      addPage: action("addPage", "note_add", t("editor.pages.add"), addPage),
      // Whatever the document is doing: nothing of it is touched.
      about: action(
        "about",
        "info",
        t("editor.toolbar.about"),
        editorUi.openAboutDialog
      )
    };
  });
}
