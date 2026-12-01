import { useQuasar } from "quasar";
import { computed } from "vue";
import type { ComputedRef } from "vue";

import { editorLayout } from "@/editor/layout";
import type { EditorLayout } from "@/editor/layout";

/** The layout decisions of the editor for the current width of the window. */
export function useEditorLayout(): ComputedRef<EditorLayout> {
  const $q = useQuasar();
  return computed<EditorLayout>(previous => {
    const next = editorLayout($q.screen.width);
    // The same object while no decision changes: a window being resized
    // reports a new width many times a second, and nothing that reads the
    // layout has to run again between two thresholds.
    return previous &&
      previous.panelDocked === next.panelDocked &&
      previous.pageNavInHeader === next.pageNavInHeader &&
      previous.compactToolbar === next.compactToolbar
      ? previous
      : next;
  });
}
