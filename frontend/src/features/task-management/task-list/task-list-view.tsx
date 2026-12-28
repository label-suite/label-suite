import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router";

import type { TaskListItem } from "@/api/generated/label-suite.schemas";
import { taskDetailHref } from "@/lib/route-paths";

import { DeleteTaskDialog } from "./delete-task-dialog";
import { TaskListHeader } from "./task-list-header";
import { TaskListSorting } from "./task-list-sorting";
import { TaskListToolbar } from "./task-list-toolbar";
import { TaskTableCard } from "./task-table-card";
import { NOTICE_PLACEMENT, useDeleteTask, type Notify } from "./use-delete-task";
import type { TaskListModel } from "./use-task-list";

/** Props of {@link TaskListView}. */
export interface TaskListViewProps {
  /** What the task list hook decided. */
  model: TaskListModel;
  /** Shows a notice in the shell's one toast. */
  notify: Notify;
  /** Drawn between the header and the toolbar: the page's one-time blocked notice. */
  notice?: ReactNode;
}

/** The router state the task detail page sends a person back with (D7). */
function isDetailDenied(state: unknown): boolean {
  return (
    typeof state === "object" &&
    state !== null &&
    "taskDetailDenied" in state &&
    state.taskDetailDenied === true
  );
}

/** Shows 「無權限檢視任務詳情」 once for the one-time router state, then clears the state (D7). */
function useDetailDeniedNotice(notify: Notify): void {
  const { t } = useTranslation("taskList");
  const location = useLocation();
  const navigate = useNavigate();
  const shown = useRef<string | null>(null);
  const denied = isDetailDenied(location.state);

  useEffect(() => {
    if (!denied || shown.current === location.key) return;
    shown.current = location.key;
    notify({ variant: "error", message: t("notices.detailDenied"), placement: NOTICE_PLACEMENT });
    void navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  }, [denied, location.key, location.pathname, location.search, navigate, notify, t]);
}

/** Goes to a task's details when the row says it may, else says why not (Q3; S50–S52). */
function useOpenTask(notify: Notify): (task: TaskListItem) => void {
  const { t } = useTranslation("taskList");
  const navigate = useNavigate();
  return (task) => {
    if (!task.canViewDetail) {
      notify({ variant: "error", message: t("notices.detailDenied"), placement: NOTICE_PLACEMENT });
      return;
    }
    notify({ variant: "info", message: t("notices.openingDetail"), placement: NOTICE_PLACEMENT });
    void navigate(taskDetailHref(task.id));
  };
}

/** The table's scroll region: it stays while rows come and go, and takes focus. */
function tableRegion(card: HTMLElement | null): HTMLElement | null {
  return card?.querySelector<HTMLElement>("[data-slot='data-table']") ?? null;
}

/** 「新增任務」 in the toolbar, when it is shown. */
function createLink(card: HTMLElement | null): HTMLElement | null {
  return card?.parentElement?.querySelector<HTMLElement>("[role='search'] a[href]") ?? null;
}

/**
 * Where focus goes once a task is archived (task-list ui-design §響應式與 a11y
 * 焦點, as user management does): 「新增任務」 when it is shown. Otherwise the
 * table holds focus until the list read again after the archive has answered,
 * then the first row takes it (useFocusFirstRowWhenRead); a row of the old
 * page would unmount under focus.
 */
function useFocusFirstRowWhenRead(
  area: TaskListModel["area"],
  card: RefObject<HTMLDivElement | null>,
): () => void {
  const [waiting, setWaiting] = useState(false);
  const settled = area.kind === "empty" || (area.kind === "rows" && !area.busy);

  useEffect(() => {
    if (!waiting || !settled) return;
    setWaiting(false);
    const region = tableRegion(card.current);
    // Only while focus is still where the delete left it.
    if (region === null || document.activeElement !== region) return;
    card.current?.querySelector<HTMLElement>("tbody tr[data-task-id] a[href]")?.focus();
  }, [waiting, settled, card]);

  return () => {
    setWaiting(true);
  };
}

/** The task a delete confirmation is open for, and the button that opened it. */
interface DeleteTarget {
  /** The task to archive. */
  task: TaskListItem;
  /** The row's 刪除, where focus returns. */
  button: HTMLButtonElement;
}

/**
 * The task list under its header (task-list ui-design §元件樹 TaskListView):
 * the header, the page's one-time notice, the toolbar, the table card, and the
 * delete confirmation on top. Notices go to the shell's toast at the bottom
 * right.
 */
export function TaskListView({ model, notify, notice }: TaskListViewProps) {
  const [target, setTarget] = useState<DeleteTarget | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const deletedRef = useRef(false);
  const params = {
    ...model.params,
    // Both 「清除篩選」 go away once pressed; the search box is there throughout (S91).
    clearFilters: () => {
      model.params.clearFilters();
      searchRef.current?.focus();
    },
  };
  const removeTask = useDeleteTask({
    notify,
    onDeleted: () => {
      deletedRef.current = true;
      params.setPage(1);
    },
    onAccessLost: model.reportAccessLoss,
  });
  const open = useOpenTask(notify);
  const awaitFirstRow = useFocusFirstRowWhenRead(model.area, cardRef);
  useDetailDeniedNotice(notify);

  return (
    <>
      <TaskListHeader />
      {notice}
      <TaskListSorting sort={params.params.sort} onSort={params.setSort}>
        <TaskListToolbar
          text={params.text}
          outputType={params.params.outputType}
          runStage={params.params.runStage}
          status={params.params.status}
          catalog={model.catalog}
          showClear={params.showClear}
          canCreateTask={model.canCreateTask}
          onTextChange={params.setText}
          composition={params.composition}
          onOutputTypeChange={params.setOutputType}
          onRunStageChange={params.setRunStage}
          onStatusChange={params.setStatus}
          onClear={params.clearFilters}
          searchRef={searchRef}
        />
        <TaskTableCard
          area={model.area}
          params={params}
          catalog={model.catalog}
          canCreateTask={model.canCreateTask}
          onOpen={open}
          onDelete={(task, button) => {
            setTarget({ task, button });
          }}
          cardRef={cardRef}
        />
      </TaskListSorting>
      {target === null ? null : (
        <DeleteTaskDialog
          name={target.task.name}
          onConfirm={() => removeTask(target.task.id)}
          onClose={() => {
            setTarget(null);
          }}
          returnFocus={() => {
            const archived = deletedRef.current;
            deletedRef.current = false;
            if (archived) {
              const create = createLink(cardRef.current);
              if (create !== null) return create;
              awaitFirstRow();
              return tableRegion(cardRef.current);
            }
            if (target.button.isConnected) return target.button;
            return cardRef.current?.querySelector<HTMLElement>("[data-slot='data-table']") ?? null;
          }}
        />
      )}
    </>
  );
}
