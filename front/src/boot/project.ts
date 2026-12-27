import { defineBoot } from "#q-app";
import { App } from "@capacitor/app";

import { backAction } from "@/editor/back-button";
import { useDocumentStore } from "@/stores/document";
import { useEditorUiStore } from "@/stores/editor-ui";
import { useProjectStore } from "@/stores/project";

/** How long the start of the app may wait for the last work to come back. */
const RESTORE_WAIT_MS = 400;

export default defineBoot(async ({ store }) => {
  const project = useProjectStore(store);

  // The app may be closed for good once it is no longer in front: what was
  // not written yet is written now. Three signals, none of which every
  // platform gives: the page hidden, the page left, the activity paused.
  const flush = (): void => void project.flush();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush();
  });
  window.addEventListener("pagehide", flush);
  void App.addListener("pause", flush).catch(() => undefined);

  // The back button of Android closes the app, as it does everywhere else,
  // once the work is in the autosave: it comes back at the next start.
  // Quasar's own handling of the button only closes dialogs and menus
  // (backButtonExit is off): it would close the app without waiting.
  let leaving = false;
  const onBack = async (): Promise<void> => {
    const editorUi = useEditorUiStore(store);
    const action = backAction({
      // Quasar has just asked the one in front to close; it is still there.
      overlayOpen: document.querySelector(".q-dialog, .q-menu") !== null,
      editing: editorUi.cropItemId !== null || editorUi.editingTextId !== null,
      busy: project.busy || leaving
    });
    if (action === "end-edit") editorUi.settleEdits();
    if (action !== "exit") return;
    leaving = true;
    try {
      // A gesture in progress becomes part of what is written.
      useDocumentStore(store).commit();
      await project.flush();
      await App.exitApp();
    } finally {
      leaving = false;
    }
  };
  void App.addListener("backButton", () => void onBack()).catch(
    () => undefined
  );

  // A small document is back before the first render, and the editor never
  // shows an empty page in its place. A large one must not keep the app
  // from starting: the editor then shows up under the progress of the
  // restore, the store being busy until it is over.
  await Promise.race([
    project.restore(),
    new Promise(resolve => setTimeout(resolve, RESTORE_WAIT_MS))
  ]);
});
