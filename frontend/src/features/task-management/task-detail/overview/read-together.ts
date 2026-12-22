/**
 * Reading the task and its overview after a publication, as one (ui-design
 * §資料來源 「發布之後」). Both are read before either is put in the cache, so
 * the header and the overview change in the same render and never name
 * different rounds. When one cannot be read, neither is shown as new: the
 * overview goes to its load error, whose Retry reads the page again. An
 * invalidation would not do, since it resolves the same when a read fails.
 */
import { notifyManager, type QueryClient } from "@tanstack/react-query";

import { classifyRejection, isAccessLoss } from "@/api/api-error";
import {
  getGetTaskOverviewQueryKey,
  getGetTaskQueryKey,
  getTask,
  getTaskOverview,
} from "@/api/generated/label-suite";
import type { TaskOverviewData } from "@/api/generated/label-suite.schemas";

/** Why a settled read failed, or undefined. */
function reasonOf(read: PromiseSettledResult<unknown>): unknown {
  return read.status === "rejected" ? read.reason : undefined;
}

/**
 * Reads both for the task's path id.
 *
 * @returns The new overview, now in the cache with the task; null when either read failed.
 */
export async function readTaskAndOverview(
  client: QueryClient,
  pathId: string,
): Promise<TaskOverviewData | null> {
  const taskKey = getGetTaskQueryKey(pathId);
  const overviewKey = getGetTaskOverviewQueryKey(pathId);
  // An older read still out must not land on top of these.
  await Promise.all([
    client.cancelQueries({ queryKey: taskKey, exact: true }),
    client.cancelQueries({ queryKey: overviewKey, exact: true }),
  ]);
  const [task, overview] = await Promise.allSettled([getTask(pathId), getTaskOverview(pathId)]);
  if (task.status === "fulfilled" && overview.status === "fulfilled") {
    notifyManager.batch(() => {
      client.setQueryData(taskKey, task.value);
      client.setQueryData(overviewKey, overview.value);
    });
    return overview.value.data;
  }

  const reasons = [reasonOf(task), reasonOf(overview)];
  if (reasons.some((each) => isAccessLoss(each) || classifyRejection(each) === "notFound")) {
    // The page handles lost access from its own reads.
    await Promise.all([
      client.invalidateQueries({ queryKey: taskKey, exact: true }),
      client.invalidateQueries({ queryKey: overviewKey, exact: true }),
    ]);
    return null;
  }
  const error = reasons.find((each) => each instanceof Error) ?? new Error("The read failed.");
  client.getQueryCache().find({ queryKey: overviewKey, exact: true })?.setState({
    data: undefined,
    error,
    status: "error",
    fetchStatus: "idle",
  });
  return null;
}
