import { useQuasar } from "quasar";
import { useI18n } from "vue-i18n";

import type { Notice } from "@/components/photos/photo-notices";

import { noticeOptions, type NoticeExtra } from "./notice-options";

/**
 * The way every notice of the app is shown: see noticeOptions. Nothing is
 * shown for null, which is what the notices give when there is nothing to
 * say.
 *
 * To be called from the setup of a component.
 */
export function useNotify(): (
  notice: Notice | null,
  extra?: NoticeExtra
) => void {
  const $q = useQuasar();
  const { t } = useI18n();
  return (notice, extra) => {
    if (notice) $q.notify(noticeOptions(notice, t("common.close"), extra));
  };
}
