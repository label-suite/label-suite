import type { MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { taskDetailHref } from "@/lib/route-paths";

/** Props of {@link TaskRowActions}. */
export interface TaskRowActionsProps {
  /** The task's id, for the detail link. */
  taskId: string;
  /** The id of the cell holding the task's name, which describes both actions. */
  nameId: string;
  /** Whether the caller may archive this task; false draws no Delete at all (Q30). */
  canDelete: boolean;
  /** Follows the detail link: a plain click is taken over by the page. */
  onEdit: (event: MouseEvent<HTMLAnchorElement>) => void;
  /** Opens the delete confirmation from this button. */
  onDelete: (button: HTMLButtonElement) => void;
}

/**
 * The row's actions (task-list ui-design §元件樹 TaskRowActions, §列上的操作):
 * text-only, as the prototype draws them: 「刪除」 on the left in the soft
 * error style, only when `canDelete`; 「編輯」
 * on the right, a link to the task's detail page so Ctrl, ⌘ and the middle
 * button still open a new browser tab.
 */
export function TaskRowActions({
  taskId,
  nameId,
  canDelete,
  onEdit,
  onDelete,
}: TaskRowActionsProps) {
  const { t } = useTranslation("taskList");

  return (
    <span className="inline-flex items-center gap-(--space-sm)">
      {canDelete ? (
        <Button
          type="button"
          size="xs"
          variant="error-soft"
          aria-describedby={nameId}
          onClick={(event) => {
            onDelete(event.currentTarget);
          }}
        >
          {t("row.delete")}
        </Button>
      ) : null}
      <Button asChild size="xs">
        <Link to={taskDetailHref(taskId)} aria-describedby={nameId} onClick={onEdit}>
          {t("row.edit")}
        </Link>
      </Button>
    </span>
  );
}
