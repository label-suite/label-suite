import { useMemo, type RefObject } from "react";
import { useTranslation } from "react-i18next";

import type { OutputTypeOption, TaskListItem } from "@/api/generated/label-suite.schemas";
import { ListPagination, type ListPaginationProps } from "@/components/list-pagination";
import { Card } from "@/components/ui/card";

import { TaskListEmpty } from "./task-list-empty";
import { TaskListLoadError } from "./task-list-load-error";
import { TaskRow } from "./task-row";
import { TaskTable, TaskTableMessageRow } from "./task-table";
import { TaskTableSkeleton } from "./task-table-skeleton";
import type { ListArea } from "./task-list-area";
import type { TaskListParamsControl } from "./use-task-list-params";

/** Props of {@link TaskTableCard}. */
export interface TaskTableCardProps {
  /** What the list area shows. */
  area: ListArea;
  /** The URL's conditions, for the page size and the page buttons. */
  params: TaskListParamsControl;
  /** The output type catalog, in the current language. */
  catalog: readonly OutputTypeOption[] | null;
  /** New Task shows, so 「尚無任務」 may invite creating one. */
  canCreateTask: boolean;
  /** Goes to a task's details, or says why not. */
  onOpen: (task: TaskListItem) => void;
  /** Opens the delete confirmation for a task from `button`. */
  onDelete: (task: TaskListItem, button: HTMLButtonElement) => void;
  /** The card, where focus lands when the row it left from is gone. */
  cardRef: RefObject<HTMLDivElement | null>;
}

/** The pagination's words from the task list's language file. */
function usePaginationWords(): Pick<
  ListPaginationProps,
  "labels" | "formatInfo" | "formatPageSizeOption"
> {
  const { t } = useTranslation("taskList");
  return {
    labels: {
      navigation: t("pagination.label"),
      previous: t("pagination.previous"),
      next: t("pagination.next"),
      pageSize: t("pagination.pageSize"),
    },
    formatInfo: ({ total, page, pageCount }) =>
      t("pagination.info", { total, page, pages: pageCount }),
    formatPageSizeOption: (size) => t("pagination.pageSizeOption", { size }),
  };
}

/**
 * The card holding the table and the pagination (task-list ui-design §元件樹
 * TaskTableCard): the six headers always; under them skeleton rows (with a
 * 「載入中」 line for assistive technology), the rows, an empty state or the
 * load error; the pagination only under rows.
 */
export function TaskTableCard({
  area,
  params,
  catalog,
  canCreateTask,
  onOpen,
  onDelete,
  cardRef,
}: TaskTableCardProps) {
  const { t } = useTranslation("taskList");
  const paginationWords = usePaginationWords();
  const byKey = useMemo(
    () => new Map((catalog ?? []).map((option) => [option.key, option])),
    [catalog],
  );

  return (
    <Card ref={cardRef} className="min-w-0 gap-0 overflow-hidden py-0 shadow-none">
      <div aria-busy={area.kind === "skeleton" ? true : undefined}>
        {area.kind === "skeleton" ? (
          <p role="status" className="sr-only">
            {t("state.loading")}
          </p>
        ) : null}
        <TaskTable busy={area.kind === "rows" && area.busy}>
          {area.kind === "skeleton" ? <TaskTableSkeleton /> : null}
          {area.kind === "rows"
            ? area.items.map((task) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  catalog={byKey}
                  onOpen={onOpen}
                  onDelete={onDelete}
                />
              ))
            : null}
          {area.kind === "empty" ? (
            <TaskTableMessageRow>
              <TaskListEmpty
                filtered={area.filtered}
                canCreateTask={canCreateTask}
                onClear={params.clearFilters}
              />
            </TaskTableMessageRow>
          ) : null}
          {area.kind === "error" ? (
            <TaskTableMessageRow>
              <TaskListLoadError onRetry={area.retry} retrying={area.retrying} />
            </TaskTableMessageRow>
          ) : null}
        </TaskTable>
      </div>
      {area.kind === "rows" ? (
        <ListPagination
          total={area.total}
          page={area.page}
          pageCount={area.totalPages}
          limit={params.params.limit}
          onPageChange={params.setPage}
          onLimitChange={params.setLimit}
          showPageSizeLabel
          {...paginationWords}
        />
      ) : null}
    </Card>
  );
}
