/**
 * How far the reviews of the task are, for the reviewer's card
 * (reviewer-list-summary ui-design §資料來源). It is kept and read again as the
 * card's other read is; a failure is the card's failure. The answer has no
 * words, so its key holds no language.
 */
import { useQueryClient } from "@tanstack/react-query";

import {
  getGetReviewSummaryQueryKey,
  getReviewSummary,
  useGetReviewSummary,
} from "@/api/generated/label-suite";
import type { ReviewSummaryData } from "@/api/generated/label-suite.schemas";
import type { TaskAddress } from "@/lib/annotation-address";

import { guardedRead } from "../../guarded-read";
import { KEEP_UNTIL_TAB_CLOSES, type Read } from "../list-read";

/** The only role this read is for. */
const ROLE = "reviewer";

/**
 * Reads the summary of the task's reviews.
 *
 * @param address What the address says; it names no task while there is none.
 * @param enabled The address is tidy, names a task and is a reviewer's.
 */
export function useReviewSummary(
  { taskId, runType }: Pick<TaskAddress, "taskId" | "runType">,
  enabled: boolean,
): Read<{ data: ReviewSummaryData }> {
  const client = useQueryClient();
  const params = { runType };
  return useGetReviewSummary(taskId, ROLE, params, {
    query: {
      queryKey: getGetReviewSummaryQueryKey(taskId, ROLE, params),
      queryFn: ({ signal }) =>
        guardedRead(client, signal, (guarded) =>
          getReviewSummary(taskId, ROLE, params, undefined, guarded),
        ),
      enabled,
      ...KEEP_UNTIL_TAB_CLOSES,
    },
  });
}
