/**
 * Reading the overview (trial-rounds design D7; ui-design §資料來源, §畫面狀態;
 * spec task-overview 「概覽自己載入並在資料改變後更新」): one `getTaskOverview`
 * each time the overview is shown, and again whenever something invalidates
 * it. The last overview stays on screen while it is read again, and when that
 * fails. A lost permission (`403 PERMISSION_DENIED`, `404 NOT_FOUND`) is the
 * page's, and then the last overview is not shown any more.
 */
import { classifyRejection, isAccessLoss } from "@/api/api-error";
import { useGetTaskOverview } from "@/api/generated/label-suite";
import type { TaskOverviewData } from "@/api/generated/label-suite.schemas";

import { readOverview } from "./read-together";

/** What the overview tab draws. */
export type TaskOverviewRead =
  | { status: "loading" | "failed" | "accessLoss"; overview: null }
  | { status: "ready"; overview: TaskOverviewData };

/** Reads the overview of `taskId`. */
export function useTaskOverview(taskId: string): TaskOverviewRead {
  const pathId = encodeURIComponent(taskId);
  const { data, error } = useGetTaskOverview(pathId, {
    query: { queryFn: (context) => readOverview(pathId, context) },
  });
  if (isAccessLoss(error) || classifyRejection(error) === "notFound") {
    return { status: "accessLoss", overview: null };
  }
  if (data !== undefined) return { status: "ready", overview: data.data };
  return { status: error === null ? "loading" : "failed", overview: null };
}
