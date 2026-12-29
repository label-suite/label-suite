/** What a review that stands changes in what was read (annotation-review-submission design D9). */
import type { QueryClient } from "@tanstack/react-query";

import type { ApiResponse } from "@/api/mutator";
import type { ReviewWorkspaceUnitDataPage } from "@/api/generated/label-suite.schemas";

import { dropAnnotationListReads } from "../../annotation-list/annotation-list-cache";
import { frameKey, queueKey, unitKey, type WorkspaceScope } from "../annotation-workspace-cache";
import type { ReviewState } from "./review-check";
import type { ReviewFrameAnswer } from "./review-reads";

/** A review that stands. */
export interface ReviewedUnit {
  unitId: string;
  /** The state it left the unit in. */
  state: ReviewState;
  /** He had not reviewed the unit before, so his progress goes on by one. */
  isFirst: boolean;
}

/** A key without its language and what comes after it. */
const everyLanguage = (key: readonly unknown[]) => key.slice(0, 5);

/**
 * Shows a review that stands in the left column and in the progress at once,
 * in every language, and lets go of the task's list and of a unit no page
 * shows. What is being read may be older than the review, so it is given up;
 * whose page it is reads it again.
 *
 * @param client The app's query cache.
 * @param scope The task, the role and the stage.
 * @param reviewed The unit.
 */
export function showReviewed(
  client: QueryClient,
  scope: WorkspaceScope,
  { unitId, state, isFirst }: ReviewedUnit,
): void {
  const queue = everyLanguage(queueKey(scope, ""));
  const frames = everyLanguage(frameKey(scope, ""));
  void client.cancelQueries({ queryKey: queue });
  void client.cancelQueries({ queryKey: frames });
  client.setQueriesData<ApiResponse<{ data: ReviewWorkspaceUnitDataPage }>>(
    { queryKey: queue },
    (page) => {
      if (page === undefined) return undefined;
      const items = page.data.items.map((row) => (row.unitId === unitId ? { ...row, state } : row));
      return { ...page, data: { ...page.data, items } };
    },
  );
  if (isFirst) {
    client.setQueriesData<ReviewFrameAnswer>({ queryKey: frames }, (answered) => {
      if (answered === undefined) return undefined;
      const { frame } = answered;
      const submittedCount = Math.min(frame.submittedCount + 1, frame.unitCount);
      return { ...answered, frame: { ...frame, submittedCount } };
    });
  }
  client.removeQueries({ queryKey: unitKey(scope, unitId), exact: true, type: "inactive" });
  dropAnnotationListReads(client, scope.taskId);
}
