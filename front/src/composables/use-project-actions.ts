import { useI18n } from "vue-i18n";

import {
  exportNotice,
  openNotice,
  printNotice,
  saveNotice
} from "@/components/editor/project-notices";
import { useDocumentStore } from "@/stores/document";
import { useEditorUiStore } from "@/stores/editor-ui";
import { useProjectStore } from "@/stores/project";

import { useNotify } from "./use-notify";

export interface ProjectActions {
  newDocument(): Promise<void>;
  open(): Promise<void>;
  /** Opens the document another app asked this one to show, if any. */
  openIncoming(): Promise<void>;
  /** Resolves to whether the document reached a file. */
  save(): Promise<boolean>;
  /** The whole document as a PDF, in a file the user names. */
  exportPdf(): Promise<void>;
  /** The whole document to the print dialog of the system. */
  print(): Promise<void>;
}

/** Long enough to be found: the PDF waits behind its button. */
const PRINT_MANUAL_NOTICE_MS = 30_000;

/**
 * New, Open, Save, Export and Print as the user starts them, from a button, a menu or a
 * key: the question about unsaved changes before the document is replaced,
 * and what is said when the action is over. The store does the work and
 * asks nothing.
 *
 * To be called from the setup of a component. The actions never reject.
 */
export function useProjectActions(): ProjectActions {
  const notify = useNotify();
  const { t } = useI18n();
  const documentStore = useDocumentStore();
  const editorUi = useEditorUiStore();
  const project = useProjectStore();

  /** Something that should never fail did: the user is told all the same. */
  function notifyUnknown(): void {
    notify({ type: "negative", message: t("editor.project.errors.unknown") });
  }

  /** Whether the document reached a file. */
  async function saveNow(): Promise<boolean> {
    // Called before any await: the browser only shows its file dialog from
    // the click or the key press itself.
    const result = await project.save();
    notify(saveNotice(result, t));
    return result.kind === "saved";
  }

  /**
   * Runs what replaces the document, once the user has said what becomes
   * of the changes that are in no file.
   */
  async function replaceDocument(run: () => Promise<void>): Promise<void> {
    if (!project.canReplace) return;
    // Asked again after a save: the editor stays usable while a document is
    // written, and what was changed meanwhile is in no file either.
    for (;;) {
      // A text being typed or a crop in progress is a change too, which the
      // document only knows of once it is applied.
      editorUi.settleEdits();
      documentStore.commit();
      if (!project.dirty) break;
      const choice = await editorUi.askUnsaved();
      if (choice === "cancel") return;
      if (choice === "discard") break;
      // A save that failed or that the user gave up must not be followed
      // by the loss of what it was meant to keep.
      if (!(await saveNow())) return;
    }
    // An import started while the document was saved: it is not cut short.
    if (!project.canReplace) return;
    await run();
  }

  /** The actions are started by buttons: nothing is there to catch. */
  async function guarded(run: () => Promise<void>): Promise<void> {
    try {
      await run();
    } catch {
      notifyUnknown();
    }
  }

  return {
    newDocument: () =>
      guarded(() =>
        replaceDocument(async () => {
          // Nothing is said of a new document: the empty page says it.
          await project.newDocument();
        })
      ),
    open: () =>
      guarded(() =>
        replaceDocument(async () => {
          notify(openNotice(await project.open(), t));
        })
      ),
    openIncoming: () =>
      guarded(async () => {
        // The caller waits for the document to be replaceable. If the user
        // then keeps the current one (Cancel at the question), the document
        // sent stays unopened: nothing is said, the choice was theirs.
        await replaceDocument(async () => {
          notify(openNotice(await project.open({ incoming: true }), t));
        });
      }),
    save: async () => {
      try {
        return await saveNow();
      } catch {
        notifyUnknown();
        return false;
      }
    },
    exportPdf: () =>
      guarded(async () => {
        // Called before any await, as a save: the file dialog of a browser.
        notify(exportNotice(await project.exportPdf(), t));
      }),
    print: () =>
      guarded(async () => {
        const result = await project.print();
        const notice = printNotice(result, t);
        if (!notice) return;
        if (result.kind !== "manual") {
          notify(notice);
          return;
        }
        // The browser would not print by itself, and only opens a window
        // from a click: the notice brings the button for it.
        notify(notice, {
          timeout: PRINT_MANUAL_NOTICE_MS,
          actions: [
            {
              label: t("editor.project.printOpen"),
              color: "white",
              handler: () => {
                if (!result.open()) {
                  notify({
                    type: "negative",
                    message: t("editor.project.errors.popupBlocked")
                  });
                }
              }
            }
          ]
        });
      })
  };
}
