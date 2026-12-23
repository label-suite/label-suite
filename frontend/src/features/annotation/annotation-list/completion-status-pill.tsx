import { useTranslation } from "react-i18next";

import type { AnnotationItemDataStatus } from "@/api/generated/label-suite.schemas";
import { StatusPill, type StatusPillTone } from "@/components/ui/status-pill";

/** Each state's tone (status-pill.md). */
const TONES: Readonly<Record<AnnotationItemDataStatus, StatusPillTone>> = {
  submitted: "success",
  saved: "warning",
  pending: "muted",
};

/** Props of {@link CompletionStatusPill}. */
export interface CompletionStatusPillProps {
  /** What the annotator has done with the item. */
  status: AnnotationItemDataStatus;
}

/**
 * The completion state as a pill (design/system status-pill.md; spec 04-01
 * §標記員視圖的清單): always a word, so colour is only a hint.
 */
export function CompletionStatusPill({ status }: CompletionStatusPillProps) {
  const { t } = useTranslation("annotationList");
  const { t: tCommon } = useTranslation("common");

  return (
    <StatusPill tone={TONES[status]} data-status={status}>
      {status === "pending" ? t("table.statuses.pending") : tCommon(`annotation.status.${status}`)}
    </StatusPill>
  );
}
