/**
 * Reading the task detail (task-detail-overview design D5, D6; api-contract
 * §前端呼叫的期待). It wraps the generated `useGetTask` and folds it into one
 * model the page draws from.
 *
 * - Focus, reconnect and retries follow the app-wide defaults (all off).
 * - The read runs again when the check key changes (the active tab plus the
 *   tidied tab), never on the first run, which the mount's read covers; the
 *   last data stays on screen meanwhile.
 * - A `403 PERMISSION_DENIED` or `404 NOT_FOUND` is first kept in this hook's
 *   state, which turns the read off in the same render; only then is this
 *   task's cache dropped. Dropping it first would let the next render read
 *   the empty cache again and fall back to loading.
 * - `retryAll` forgets the refusal and reads again every query under this
 *   task's address, so a tab's own read is covered too (clarification Q16);
 *   the task list and other tasks are left alone. The browser is not reloaded.
 * - `recheckAccess` answers a tab's own refusal: the task is read once more and
 *   its answer decides. Reads that failed are left as they are. Read again,
 *   the refused one would be refused again before the task has answered, and
 *   ask for the task anew each time, so its answer would never arrive.
 */
import { useQueryClient, type Query } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import { classifyRejection } from "@/api/api-error";
import { getGetTaskQueryKey, useGetTask } from "@/api/generated/label-suite";
import type { TaskDetailData } from "@/api/generated/label-suite.schemas";

import { readTask } from "./overview/read-together";

/** What the task detail page draws. */
export type TaskDetailModel =
  | { kind: "loading" }
  | { kind: "ready"; task: TaskDetailData }
  | { kind: "notFound"; taskId: string | null }
  | { kind: "denied"; taskId: string }
  | { kind: "error" };

/** The model and the one way to read everything again. */
export type TaskDetailState = TaskDetailModel & {
  /** Reads this task's queries again (the page's and every tab's), without a reload. */
  retryAll: () => void;
};

/** What {@link useTaskDetail} hands the page. */
export type TaskDetailRead = TaskDetailState & {
  /** Reads the task again after a tab was refused, with the tabs' reads that had not failed. */
  recheckAccess: () => void;
};

/** Options of {@link useTaskDetail}. */
export interface TaskDetailOptions {
  /** The URL's `task_id`, or null when it names none. */
  taskId: string | null;
  /** Changes when the read must run again: the active tab id plus the tidied tab. */
  checkKey: string;
}

/** A refusal kept for one task. */
interface Denial {
  kind: "denied" | "notFound";
  taskId: string;
}

/**
 * The task's address segment. The id is encoded so a value from the URL
 * stays one path segment and cannot reach another endpoint.
 */
function pathIdOf(taskId: string): string {
  return encodeURIComponent(taskId);
}

/** True for a query under this task's address: its own read, or a tab's below it. */
function isTaskQuery(query: Query, base: string): boolean {
  const [first] = query.queryKey;
  return typeof first === "string" && (first === base || first.startsWith(`${base}/`));
}

/** Reads one task's detail and folds the read into a model. */
export function useTaskDetail({ taskId, checkKey }: TaskDetailOptions): TaskDetailRead {
  const queryClient = useQueryClient();
  const [denial, setDenial] = useState<Denial | null>(null);
  const pathId = taskId === null ? "" : pathIdOf(taskId);
  const kept = denial !== null && denial.taskId === taskId ? denial.kind : null;

  const read = useGetTask(pathId, {
    query: {
      enabled: taskId !== null && kept === null,
      queryFn: (context) => readTask(pathId, context),
    },
  });
  const rejection = read.isError ? classifyRejection(read.error) : null;
  const fresh = rejection === "denied" || rejection === "notFound" ? rejection : null;
  const refusal = kept ?? fresh;

  // Keep the refusal first; the read is off from this render on.
  useEffect(() => {
    if (taskId !== null && fresh !== null && kept === null) setDenial({ kind: fresh, taskId });
  }, [taskId, fresh, kept]);

  // Only once the refusal is kept is this task's cache dropped (A9).
  useEffect(() => {
    if (kept !== null) queryClient.removeQueries({ queryKey: getGetTaskQueryKey(pathId) });
  }, [kept, pathId, queryClient]);

  const { refetch } = read;
  const lastCheck = useRef(checkKey);
  useEffect(() => {
    if (lastCheck.current === checkKey) return;
    lastCheck.current = checkKey;
    if (taskId !== null && kept === null) void refetch();
  }, [checkKey, taskId, kept, refetch]);

  const retryAll = useCallback(() => {
    setDenial(null);
    if (taskId === null) return;
    const [base] = getGetTaskQueryKey(pathIdOf(taskId));
    void queryClient.refetchQueries({ predicate: (query) => isTaskQuery(query, base) });
  }, [queryClient, taskId]);

  const recheckAccess = useCallback(() => {
    if (taskId === null) return;
    const queryKey = getGetTaskQueryKey(pathIdOf(taskId));
    const [base] = queryKey;
    // Through the cache, not this hook's own read: a write may be refused after the page
    // has gone, as when the sign-in ended, and then nobody is left to read for.
    void queryClient.refetchQueries({ queryKey, exact: true, type: "active" });
    void queryClient.refetchQueries(
      {
        type: "active",
        predicate: (query) =>
          isTaskQuery(query, base) && query.queryKey[0] !== base && query.state.status !== "error",
      },
      { cancelRefetch: false },
    );
  }, [queryClient, taskId]);

  return {
    ...toModel(taskId, refusal, read.isError, read.data?.data),
    retryAll,
    recheckAccess,
  };
}

/** The model for one render's read. */
function toModel(
  taskId: string | null,
  refusal: Denial["kind"] | null,
  failed: boolean,
  task: TaskDetailData | undefined,
): TaskDetailModel {
  if (taskId === null) return { kind: "notFound", taskId: null };
  if (refusal === "denied") return { kind: "denied", taskId };
  if (refusal === "notFound") return { kind: "notFound", taskId };
  if (failed) return { kind: "error" };
  return task === undefined ? { kind: "loading" } : { kind: "ready", task };
}
