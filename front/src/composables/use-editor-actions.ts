import { computed } from "vue";
import type { ComputedRef } from "vue";
import { useI18n } from "vue-i18n";

import { actionState } from "@/editor/toolbar";
import type { ActionContext, ToolbarActionKey } from "@/editor/toolbar";
import { useDocumentStore } from "@/stores/document";
import { useEditorUiStore } from "@/stores/editor-ui";
import { useLibraryStore } from "@/stores/library";
import { useViewStore } from "@/stores/view";

export interface ToolbarAction {
  key: ToolbarActionKey;
  icon: string;
  label: string;
  disable: boolean;
  /** The action is running and cannot be started again yet. */
  busy: boolean;
  /** State of a toggle; null for a plain action. */
  pressed: boolean | null;
  run: () => void;
}

/** An action shown before the phase that makes it work: always disabled. */
function notAvailableYet(): void {}

/**
 * Every action of the editor bars, whichever bar or menu shows it: the
 * toolbar, its "more" menu and the page navigation pick theirs by key.
 */
export function useEditorActions(): ComputedRef<
  Record<ToolbarActionKey, ToolbarAction>
> {
  const { t } = useI18n();
  const documentStore = useDocumentStore();
  const editorUi = useEditorUiStore();
  const library = useLibraryStore();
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
    // Adding an item selects it: what was being edited is ended first.
    editorUi.settleEdits();
    // The new text goes around the middle of the page, which a zoomed view
    // may not show.
    view.zoomToFit();
    documentStore.addText(t("editor.text.defaultText"));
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
      pageCount: documentStore.pageCount
    };
    const landscape = documentStore.currentPage.orientation === "landscape";

    function action(
      key: ToolbarActionKey,
      icon: string,
      label: string,
      run: () => void,
      busy = false
    ): ToolbarAction {
      return { key, icon, label, busy, run, ...actionState(key, context) };
    }

    return {
      photos: action(
        "photos",
        "photo_library",
        t("editor.toolbar.photos"),
        editorUi.openPhotoDialog,
        // An import goes on when the dialog is closed: the button shows it.
        library.busy
      ),
      open: action(
        "open",
        "folder_open",
        t("editor.toolbar.open"),
        notAvailableYet
      ),
      save: action("save", "save", t("editor.toolbar.save"), notAvailableYet),
      exportPdf: action(
        "exportPdf",
        "picture_as_pdf",
        t("editor.toolbar.exportPdf"),
        notAvailableYet
      ),
      print: action(
        "print",
        "print",
        t("editor.toolbar.print"),
        notAvailableYet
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
      // Right after the page shown and in its orientation: a document mostly
      // grows where the user is, with pages of one kind.
      addPage: action(
        "addPage",
        "note_add",
        t("editor.pages.add"),
        onPages(() =>
          documentStore.addPage(
            documentStore.currentPage.orientation,
            documentStore.currentPageIndex + 1
          )
        )
      )
    };
  });
}
