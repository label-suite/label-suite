import { useTranslation } from "react-i18next";

import type { TaskListItemAnnotationStage } from "@/api/generated/label-suite.schemas";
import { Badge } from "@/components/ui/badge";

import { TASK_BADGE_SHAPE } from "./task-status-badge";

/** Props of {@link RunStageBadge}. */
export interface RunStageBadgeProps {
  /** The annotation stage; null for a draft, which has no list yet. */
  stage: TaskListItemAnnotationStage;
}

/**
 * The annotation stage as a badge (task-list ui-design §元件樹 RunStageBadge;
 * D18, D25): 「試標」 and 「未建立清單」 are neutral, 「正式標記」 uses the
 * `official` variant. A draft has no stage and reads 「未建立清單」 (S47).
 */
export function RunStageBadge({ stage }: RunStageBadgeProps) {
  const { t } = useTranslation("taskList");
  return (
    <Badge variant={stage === "official_run" ? "official" : "neutral"} className={TASK_BADGE_SHAPE}>
      {t(`stages.${stage ?? "none"}`)}
    </Badge>
  );
}
