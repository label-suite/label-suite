import { useId, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

import type { OutputTypeOption, TaskListItem } from "@/api/generated/label-suite.schemas";
import { OutputTypeTags } from "@/components/output-type-tags";
import { RunStageBadge } from "@/components/run-stage-badge";
import { DataTableCell, DataTableRow } from "@/components/ui/data-table";
import { formatLocalDate } from "@/lib/date";
import { taskDetailHref } from "@/lib/route-paths";

import { isBrowserClick } from "./detail-link";
import { TaskRowActions } from "./task-row-actions";
import { TaskStatusBadge } from "./task-status-badge";

/** Props of {@link TaskRow}. */
export interface TaskRowProps {
  /** The row's task. */
  task: TaskListItem;
  /** The catalog by key, in the current language. */
  catalog: ReadonlyMap<string, OutputTypeOption>;
  /** Goes to the task's details, or says why not (decided by `canViewDetail`). */
  onOpen: (task: TaskListItem) => void;
  /** Opens the delete confirmation for the task from `button`. */
  onDelete: (task: TaskListItem, button: HTMLButtonElement) => void;
}

/**
 * One task (task-list ui-design §元件樹 TaskRow; spec 03-01 §任務列的欄位):
 * the name in bold, the output type tags, the stage and status badges, the
 * date it last changed in the viewer's time zone (Q29), and the actions. The
 * whole row is clickable for the mouse; the keyboard uses the name link and
 * 「編輯」, so the row takes no Tab stop. The name is the task's one name and
 * does not change with the language (Q1).
 */
export function TaskRow({ task, catalog, onOpen, onDelete }: TaskRowProps) {
  const { t } = useTranslation("taskList");
  const { t: tCommon } = useTranslation("common");
  const nameId = useId();
  const tags = task.outputTypes.map((key) => ({
    key,
    name: catalog.get(key)?.name,
    group: catalog.get(key)?.group,
  }));
  const follow = (event: MouseEvent<HTMLAnchorElement>) => {
    if (isBrowserClick(event)) return;
    event.preventDefault();
    onOpen(task);
  };

  return (
    <DataTableRow
      data-task-id={task.id}
      className="cursor-pointer"
      onClick={(event) => {
        // A link or a button in the row handles its own click.
        if (event.target instanceof Element && event.target.closest("a, button") !== null) return;
        onOpen(task);
      }}
    >
      <DataTableCell id={nameId} className="font-semibold">
        <Link to={taskDetailHref(task.id)} onClick={follow} className="hover:text-primary">
          {task.name}
        </Link>
      </DataTableCell>
      <DataTableCell className="w-70 max-w-70 whitespace-normal">
        <OutputTypeTags
          tags={tags}
          label={tCommon("outputTypes.label", {
            names: tags.map((tag) => tag.name ?? tag.key).join(tCommon("outputTypes.separator")),
          })}
        />
      </DataTableCell>
      <DataTableCell>
        <RunStageBadge
          stage={task.annotationStage}
          label={
            task.annotationStage === null
              ? t("stages.none")
              : tCommon(`runStage.${task.annotationStage}`)
          }
        />
      </DataTableCell>
      <DataTableCell>
        <TaskStatusBadge status={task.status} />
      </DataTableCell>
      <DataTableCell muted className="text-(length:--text-meta)">
        {formatLocalDate(task.updatedAt)}
      </DataTableCell>
      <DataTableCell>
        <TaskRowActions
          taskId={task.id}
          nameId={nameId}
          canDelete={task.canDelete}
          onEdit={follow}
          onDelete={(button) => {
            onDelete(task, button);
          }}
        />
      </DataTableCell>
    </DataTableRow>
  );
}
