/**
 * Reading the overview (trial-rounds design D7; ui-design §資料來源, §畫面什麼時候
 * 更新, §畫面狀態; spec task-overview 「概覽自己載入並在資料改變後更新」): one
 * `getTaskOverview` each time the overview is shown, and again whenever
 * something invalidates it. The last overview stays on screen while it is read
 * again, and when that fails. A lost permission (`403 PERMISSION_DENIED`, `404
 * NOT_FOUND`) is the page's, and then the last overview is not shown any more.
 * A `401` with a good sign-in is a failure of this tab: the page would read
 * everything again, over and over.
 *
 * It is also read again when the interface language changes, since the backend
 * names the output types; and together with the task, once, when the header
 * shows another status or round, which is how the page finds out that somebody
 * else moved the task on. There is no polling.
 */
import { useIsFetching, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import { classifyRejection } from "@/api/api-error";
import {
  getGetTaskOverviewQueryKey,
  getGetTaskQueryKey,
  useGetTaskOverview,
} from "@/api/generated/label-suite";
import type { TaskDetailData, TaskOverviewData } from "@/api/generated/label-suite.schemas";

import { readOverview, readTaskAndOverview } from "./read-together";

/** What the overview tab draws. */
export type TaskOverviewRead =
  | { status: "loading" | "failed" | "accessLoss"; overview: null }
  | { status: "ready"; overview: TaskOverviewData };

/** What the page's header says about the task. */
export type HeaderTask = Pick<TaskDetailData, "status" | "currentRoundNo">;

/** Reads again from the start, giving up a first read still out in the old language. */
async function readInNewLanguage(client: QueryClient, pathId: string): Promise<void> {
  const filters = { queryKey: getGetTaskOverviewQueryKey(pathId), exact: true };
  await client.cancelQueries(filters);
  await client.invalidateQueries(filters);
}

/** Reads the overview again once the interface language changed. */
function useReadOnLanguageChange(pathId: string): void {
  const client = useQueryClient();
  const { language } = useTranslation("taskDetail").i18n;
  const last = useRef(language);
  useEffect(() => {
    if (last.current === language) return;
    last.current = language;
    void readInNewLanguage(client, pathId);
  }, [client, pathId, language]);
}

/**
 * Reads the task and the overview together when they disagree and neither is
 * being read. Once at most until they agree again, so two readings that never
 * do cannot go on for ever.
 */
function useReadOnDisagreement(
  pathId: string,
  overview: TaskOverviewData | null,
  header: HeaderTask | undefined,
): void {
  const client = useQueryClient();
  const reading =
    useIsFetching({ queryKey: getGetTaskQueryKey(pathId), exact: true }) +
    useIsFetching({ queryKey: getGetTaskOverviewQueryKey(pathId), exact: true });
  const known = overview !== null && header !== undefined;
  const agree =
    known && overview.status === header.status && overview.currentRoundNo === header.currentRoundNo;
  const idle = reading === 0;
  const asked = useRef(false);
  useEffect(() => {
    if (agree) asked.current = false;
    if (!known || agree || !idle || asked.current) return;
    asked.current = true;
    void readTaskAndOverview(client, pathId, { keepScreen: true });
  }, [client, pathId, known, agree, idle]);
}

/**
 * Reads the overview of `taskId`.
 *
 * @param header The task as the page's header shows it; left out, nothing is compared.
 */
export function useTaskOverview(taskId: string, header?: HeaderTask): TaskOverviewRead {
  const pathId = encodeURIComponent(taskId);
  const { data, error } = useGetTaskOverview(pathId, {
    query: { queryFn: (context) => readOverview(pathId, context) },
  });
  const lost = classifyRejection(error) !== "other";
  const overview = lost ? null : (data?.data ?? null);
  useReadOnLanguageChange(pathId);
  useReadOnDisagreement(pathId, overview, header);
  if (lost) return { status: "accessLoss", overview: null };
  if (overview !== null) return { status: "ready", overview };
  return { status: error === null ? "loading" : "failed", overview: null };
}
