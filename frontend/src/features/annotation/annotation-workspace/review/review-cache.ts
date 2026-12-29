/**
 * What a review that was sent changes in what was read
 * (annotation-review-submission design D9). It all goes through the cache and
 * not through the page that sent it: that one may be gone, and another one may
 * show the same unit by now.
 */
import type { QueryClient } from "@tanstack/react-query";

import type { ApiResponse } from "@/api/mutator";
import type { ReviewWorkspaceUnitDataPage } from "@/api/generated/label-suite.schemas";

import { dropAnnotationListReads } from "../../annotation-list/annotation-list-cache";
import { frameKey, queueKey, unitKey, type WorkspaceScope } from "../annotation-workspace-cache";
import type { ReviewState } from "./review-check";
import type { ReviewFrameAnswer, UnitReading } from "./review-reads";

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
 * in every language, and lets go of the task's list. What is being read may be
 * older than the review, so it is given up; {@link rereadWorkspace} reads it
 * again.
 *
 * @param client The app's query cache.
 * @param scope The task, the role and the stage.
 * @param reviewed The unit.
 */
export async function showReviewed(
  client: QueryClient,
  scope: WorkspaceScope,
  { unitId, state, isFirst }: ReviewedUnit,
): Promise<void> {
  const queue = everyLanguage(queueKey(scope, ""));
  const frames = everyLanguage(frameKey(scope, ""));
  // Giving up puts back what was there before the read began, so it comes first.
  await Promise.all([
    client.cancelQueries({ queryKey: queue }),
    client.cancelQueries({ queryKey: frames }),
  ]);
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
  dropAnnotationListReads(client, scope.taskId);
}

/**
 * Puts what is there now in the place of what was read of a unit, for whichever
 * page shows it. Without a reading it is read again, and until then nothing is
 * drawn of it: what was read before could be changed.
 *
 * @param client The app's query cache.
 * @param scope The task, the role and the stage.
 * @param unitId The unit.
 * @param reading The unit as it is now, when that was read already.
 */
export async function settleUnit(
  client: QueryClient,
  scope: WorkspaceScope,
  unitId: string,
  reading: UnitReading | null,
): Promise<void> {
  const queryKey = unitKey(scope, unitId);
  // A reading that began before may be older than this one and come after it.
  await client.cancelQueries({ queryKey, exact: true });
  if (reading === null) void client.resetQueries({ queryKey, exact: true });
  else if (client.getQueryState(queryKey) !== undefined)
    client.setQueryData<UnitReading>(queryKey, reading);
}

/** Reads the frame and the left column again, where a page shows them, and with `unitId` that unit. */
export function rereadWorkspace(client: QueryClient, scope: WorkspaceScope, unitId?: string): void {
  const keys = [everyLanguage(frameKey(scope, "")), everyLanguage(queueKey(scope, ""))];
  if (unitId !== undefined) keys.push([...unitKey(scope, unitId)]);
  for (const queryKey of keys) void client.refetchQueries({ queryKey, type: "active" });
}
