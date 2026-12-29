/**
 * What a reviewer's card shows of the whole task, and whether the list under it
 * is of the same round (reviewer-list-summary ui-design §資料來源, §兩個回應不是
 * 同一次執行).
 */
import { useCallback } from "react";

import type { ReviewSummaryData } from "@/api/generated/label-suite.schemas";
import type { TaskAddress } from "@/lib/annotation-address";

import type { ListRead, Read } from "../list-read";
import { useReviewSummary } from "./use-review-summary";
import { useSameRun } from "./use-same-run";
import { useUnsubmittedItems, type UnsubmittedItems } from "./use-unsubmitted-items";

/** What a reviewer's card shows of the whole task. */
export interface ReviewProgress {
  /** How far its reviews are, and of which round. */
  summary: ReviewSummaryData;
  /** The items nobody has submitted yet; the summary says how many there are. */
  unsubmitted: UnsubmittedItems;
}

/** The reads behind {@link ReviewProgress}, as the page folds them. */
export interface ReviewRead {
  /** The read the card cannot do without. */
  card: Pick<Read<unknown>, "error" | "isError" | "isFetching">;
  /** The read of the items nobody has submitted yet; only a refusal of it is the page's business. */
  entries: Pick<Read<unknown>, "error" | "isError">;
  /** Something the comparison of the runs waits for is being read. */
  isReading: boolean;
  /** Reads both again. */
  refetch: () => void;
  /** What the card shows; undefined while there is no answer. */
  progress: ReviewProgress | undefined;
  /** The rows were read of another run than the summary, so they are not drawn. */
  isOtherList: boolean;
  /** Everything was read once more, and it still is of two runs. */
  isOutOfStep: boolean;
}

/**
 * Reads the progress of the task's reviews and keeps the list to its run.
 *
 * @param address What the address says; it names no task while there is none.
 * @param list The reviewer's list.
 * @param enabled The address is tidy, names a task and is a reviewer's.
 */
export function useReviewProgress(
  { taskId, runType }: TaskAddress,
  list: Pick<ListRead, "runId" | "isFetching" | "refetch">,
  enabled: boolean,
): ReviewRead {
  const read = useReviewSummary({ taskId, runType }, enabled);
  const summary = read.data?.data;
  // A summary that failed to be read again names no run: the page is a failure then.
  const runId = read.isError ? undefined : summary?.runId;

  const hasItems = (summary?.unsubmittedItemCount ?? 0) > 0 && !read.isError;
  const entries = useUnsubmittedItems({ taskId, runType }, runId, enabled && hasItems);

  const { refetch: refetchSummary } = read;
  const { refetch: refetchList } = list;
  const { restart } = entries;
  const refetch = useCallback(() => {
    void refetchSummary();
    restart();
  }, [refetchSummary, restart]);
  const reread = useCallback(() => {
    refetch();
    refetchList();
  }, [refetch, refetchList]);
  const isReading = read.isFetching || list.isFetching || entries.isFetching;
  const isOutOfStep = useSameRun({
    scope: `${taskId}|${runType}`,
    runId,
    others: list.runId === undefined ? entries.runIds : [list.runId, ...entries.runIds],
    isReading: isReading || !enabled,
    reread,
  });

  return {
    card: read,
    entries: entries.read,
    isReading,
    refetch,
    progress: summary === undefined ? undefined : { summary, unsubmitted: entries.shown },
    isOtherList: list.runId !== undefined && list.runId !== runId,
    isOutOfStep,
  };
}
