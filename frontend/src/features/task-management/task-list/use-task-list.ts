/**
 * The task list's reads and what the page draws from them (task-list design
 * decisions 8, 9; ui-design §資料來源, §讀取設定與快取, §畫面狀態 列表區; D21).
 *
 * - The list is read only once the catalog is known and the URL is tidy,
 *   because the backend answers `422` to any invalid value; a catalog that
 *   cannot be read is the list's load error, and Retry reads it again.
 * - The three reads live until the tab closes (no five-minute collection) and
 *   are checked again on every mount; focus and reconnect follow the app-wide
 *   defaults. Their keys carry the interface language, so a switch reads again
 *   while the old answer stays on screen.
 * - A refusal from any read (`403 PERMISSION_DENIED`) goes to the
 *   shared access recheck, which drops only this page's current list read. The
 *   recheck asks the session again and reads the same conditions once more,
 *   as the profile page does (design decision 9). A `401` is a failed read:
 *   the HTTP boundary has asked for the session before it gets here.
 * - The page stays on screen while its conditions change, so what a recheck
 *   found out (still allowed, or no answer) and "the tab came back blocked"
 *   count for the conditions they were found at only (list-page-stays-mounted
 *   specs/task-list). A language switch is not a change of conditions.
 */
import { hashKey, keepPreviousData, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { useCallback, useEffect, useEffectEvent, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { classifyRejection } from "@/api/api-error";
import {
  getGetCurrentSessionQueryKey,
  getGetTaskOutputTypeCatalogQueryKey,
  getListTasksQueryKey,
  getListTasksQueryOptions,
  useGetTaskOutputTypeCatalog,
  useListTasks,
} from "@/api/generated/label-suite";
import type { OutputTypeOption } from "@/api/generated/label-suite.schemas";
import { useAccessLoss, type AccessLoss, type AccessOutcome } from "@/lib/use-access-loss";

import { useListArea, type ListArea } from "./task-list-area";
import { useTaskListAccess } from "./use-task-list-access";
import {
  toListTasksParams,
  useTaskListParams,
  type TaskListParamsControl,
} from "./use-task-list-params";

export type { ListArea } from "./task-list-area";

/** The reads stay cached until the tab is closed (ui-design §讀取設定與快取). */
const KEEP_UNTIL_TAB_CLOSES = Number.POSITIVE_INFINITY;

/** Options of {@link useTaskList}. */
export interface TaskListOptions {
  /** The signed-in account's id; New Task's read is keyed by it. */
  owner: string | undefined;
  /** The tab was opened by this arrival and has had no final result yet. */
  fresh: boolean;
  /** The tab last stopped on the blocked screen. */
  blocked: boolean;
}

/** Everything the page and its view draw from. */
export interface TaskListModel {
  /** `denied` once the recheck says the viewing cell is closed; the page decides what that means. */
  status: "content" | "denied";
  /** The list area answered (rows, an empty state or the load error): the tab's final result. */
  settled: boolean;
  /** What the list area shows. */
  area: ListArea;
  /** The URL's conditions and the ways to change them. */
  params: TaskListParamsControl;
  /** The output type catalog, in the current language (or the last one while it is read again). */
  catalog: OutputTypeOption[] | null;
  /** New Task shows: the create cell is open. False until known. */
  canCreateTask: boolean;
  /** Reports that a write was refused because the viewing cell is closed. */
  reportAccessLoss: () => void;
}

/** Reads the task list for the URL's conditions and folds the reads into one model. */
export function useTaskList({ owner, fresh, blocked }: TaskListOptions): TaskListModel {
  const queryClient = useQueryClient();
  const { i18n } = useTranslation("taskList");
  const language = i18n.language;
  const catalogKey = useMemo(
    () => [...getGetTaskOutputTypeCatalogQueryKey(), { language }],
    [language],
  );
  const loss = useListAccessLoss();

  const catalog = useGetTaskOutputTypeCatalog({
    query: {
      queryKey: catalogKey,
      enabled: mayRead(loss.outcome),
      placeholderData: keepPreviousData,
      gcTime: KEEP_UNTIL_TAB_CLOSES,
    },
  });
  const catalogItems = catalog.data?.data.outputTypes ?? null;
  const outputTypeKeys = useMemo(
    () => catalogItems?.map((option) => option.key) ?? null,
    [catalogItems],
  );
  const params = useTaskListParams({ outputTypeKeys });
  const apiParams = toListTasksParams(params.params);
  const listKey: QueryKey = [...getListTasksQueryKey(apiParams), { language }];
  loss.track(listKey, apiParams);
  const conditions = conditionsOf(apiParams);
  const outcome = loss.outcomeAt(conditions);
  const reading = mayRead(outcome);
  const startedBlocked = useStartedBlocked(blocked, conditions);

  const list = useListTasks(apiParams, {
    query: {
      queryKey: listKey,
      enabled: reading && params.ready,
      placeholderData: keepPreviousData,
      gcTime: KEEP_UNTIL_TAB_CLOSES,
      // Right after a recheck the list was just read; reading it again would be a second request.
      staleTime: outcome === "allowed" && !fresh ? Number.POSITIVE_INFINITY : 0,
    },
  });
  const access = useTaskListAccess(owner, reading);

  const refused = [catalog.error, list.error, access.error].some(
    (error) => classifyRejection(error) === "denied",
  );
  const { report } = loss;
  useRefusalReports(loss, refused, outcome !== loss.outcome);

  const listHash = hashKey(listKey);
  useEffect(() => {
    if (outcome !== "denied") return;
    queryClient.removeQueries({ predicate: (query) => query.queryHash === listHash });
  }, [outcome, listHash, queryClient]);

  const area = useListArea({
    outcome,
    report,
    refused,
    fresh,
    params,
    catalog,
    list,
    refetchAccess: access.refetch,
  });
  const denied =
    outcome === "denied" ||
    (startedBlocked && list.data === undefined && area.kind !== "error" && outcome !== "failed");

  return {
    status: denied ? "denied" : "content",
    settled: !denied && outcome !== "checking" && area.kind !== "skeleton",
    area,
    params,
    catalog: catalogItems,
    canCreateTask: access.canCreateTask,
    reportAccessLoss: report,
  };
}

/** The conditions of a list read, whatever the language. */
function conditionsOf(params: ReturnType<typeof toListTasksParams>): string {
  return hashKey([params]);
}

/** Whether the list may be read at all while a recheck stands at `outcome`. */
function mayRead(outcome: AccessOutcome): boolean {
  return outcome === "idle" || outcome === "allowed";
}

/**
 * Whether the page was drawn for these conditions while the tab was marked as
 * stopped on the blocked screen. Only the value at that moment counts: the
 * page itself flips the mark when it draws that screen.
 */
function useStartedBlocked(blocked: boolean, conditions: string): boolean {
  const [started, setStarted] = useState({ conditions, blocked });
  if (started.conditions === conditions) return started.blocked;
  setStarted({ conditions, blocked });
  return blocked;
}

/**
 * Reports a refusal, and forgets the answer of a recheck once it is `outdated`:
 * it was found at other conditions than the page is at now.
 */
function useRefusalReports(
  { report, reset }: Pick<AccessLoss, "report" | "reset">,
  refused: boolean,
  outdated: boolean,
): void {
  useEffect(() => {
    if (refused) report();
  }, [refused, report]);
  const startOver = useEffectEvent(() => {
    reset();
    // A refusal the catalog still holds from before was reported already; it needs a recheck here.
    if (refused) report();
  });
  useEffect(() => {
    if (outdated) startOver();
  }, [outdated]);
}

/** The access recheck of design decision 9, plus where the current list read is. */
function useListAccessLoss() {
  const queryClient = useQueryClient();
  const [current, setCurrent] = useState<{
    key: QueryKey;
    params: ReturnType<typeof toListTasksParams>;
  } | null>(null);
  const [recheckedAt, setRecheckedAt] = useState<string | null>(null);
  const currentHash = current === null ? null : hashKey(current.key);

  // Only this page's current list read is dropped; other tabs keep theirs (07-02-S28).
  const clears = useCallback(
    (queryKey: QueryKey) => currentHash !== null && hashKey(queryKey) === currentHash,
    [currentHash],
  );
  const recheck = useCallback(async () => {
    if (current !== null) setRecheckedAt(conditionsOf(current.params));
    await queryClient.invalidateQueries({ queryKey: getGetCurrentSessionQueryKey() });
    // The list key is tracked from the first render, so this only guards the type.
    if (current === null) return true;
    // A read still in flight would be joined, not repeated; the recheck needs a read of its own.
    await queryClient.cancelQueries({ queryKey: current.key, exact: true });
    try {
      await queryClient.query({
        ...getListTasksQueryOptions(current.params, { query: { queryKey: current.key } }),
        staleTime: 0,
      });
      return true;
    } catch (error) {
      if (classifyRejection(error) === "denied") return false;
      throw error;
    }
  }, [queryClient, current]);
  const loss = useAccessLoss({ clears, recheck, rearm: true });

  const track = (key: QueryKey, params: ReturnType<typeof toListTasksParams>) => {
    if (current === null || hashKey(current.key) !== hashKey(key)) setCurrent({ key, params });
  };

  /** The outcome as far as it counts for `conditions`: an answer found at others counts as none. */
  const outcomeAt = (conditions: string): AccessOutcome => {
    const answered = loss.outcome === "allowed" || loss.outcome === "failed";
    return answered && recheckedAt !== conditions ? "idle" : loss.outcome;
  };

  return { ...loss, track, outcomeAt };
}
