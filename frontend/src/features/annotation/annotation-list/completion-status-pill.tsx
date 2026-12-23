import { useTranslation } from "react-i18next";

import type { AnnotationItemDataStatus } from "@/api/generated/label-suite.schemas";
import { cn } from "@/lib/utils";

/** Each state's colours (status-pill.md): a soft ground, no border, a bold full pill. */
const TONES: Readonly<Record<AnnotationItemDataStatus, string>> = {
  submitted: "bg-success-bg text-success",
  saved: "bg-warning-bg text-warning",
  pending: "bg-border text-muted-foreground",
};

/** Props of {@link CompletionStatusPill}. */
export interface CompletionStatusPillProps {
  /** What the annotator has done with the item. */
  status: AnnotationItemDataStatus;
}

/**
 * The completion state as a pill (design/system status-pill.md; spec 04-01
 * §標記員視圖的清單): always a word, so colour is only a hint. It is not a
 * Badge: no border, the full radius, bold.
 */
export function CompletionStatusPill({ status }: CompletionStatusPillProps) {
  const { t } = useTranslation("annotationList");
  const { t: tCommon } = useTranslation("common");

  return (
    <span
      data-slot="status-pill"
      data-status={status}
      className={cn(
        "inline-flex rounded-full px-2 py-0.5 text-(length:--text-label) font-bold",
        TONES[status],
      )}
    >
      {status === "pending" ? t("table.statuses.pending") : tCommon(`annotation.status.${status}`)}
    </span>
  );
}
