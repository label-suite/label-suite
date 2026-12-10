import { useTranslation } from "react-i18next";

import type { TaskListItemStatus } from "@/api/generated/label-suite.schemas";
import { Badge, type BadgeVariant } from "@/components/ui/badge";

/**
 * The status colours (task-list ui-design §design token 對應): draft and dry
 * run in progress are neutral (D25), waiting for IAA is a warning, the
 * official run is info, completed is success. The words come from `taskList`.
 */
const STATUS_VARIANTS = {
  draft: "neutral",
  dry_run_in_progress: "neutral",
  waiting_iaa_confirmation: "warning",
  official_run_in_progress: "info",
  completed: "success",
} as const satisfies Record<TaskListItemStatus, BadgeVariant>;

/** The prototype's badges have the small radius, not the pill (task-list.html `.badge`). */
export const TASK_BADGE_SHAPE = "rounded-(--radius-sm)";

/** Props of {@link TaskStatusBadge}. */
export interface TaskStatusBadgeProps {
  /** The task's status. */
  status: TaskListItemStatus;
}

/** A task's status as a badge with its screen words (spec 03-01 Q31). */
export function TaskStatusBadge({ status }: TaskStatusBadgeProps) {
  const { t } = useTranslation("taskList");
  return (
    <Badge variant={STATUS_VARIANTS[status]} className={TASK_BADGE_SHAPE}>
      {t(`statuses.${status}`)}
    </Badge>
  );
}
