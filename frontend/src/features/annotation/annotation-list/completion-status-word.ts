import { useTranslation } from "react-i18next";

import type { AnnotatorStatus } from "@/lib/annotation-address";

/** The word of an annotator's completion state, the same on the pill and in the filter. */
export function useCompletionStatusWord(): (status: AnnotatorStatus) => string {
  const { t } = useTranslation("annotationList");
  const { t: tCommon } = useTranslation("common");
  return (status) =>
    status === "pending" ? t("table.statuses.pending") : tCommon(`annotation.status.${status}`);
}
