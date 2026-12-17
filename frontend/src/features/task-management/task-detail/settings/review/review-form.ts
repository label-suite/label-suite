/**
 * The review settings' stored values, payload and the platform's refusals
 * (task-members-settings design D6, D14; ui-design §三個區塊的儲存狀態, U9).
 * The edit starts from the roster read (`getTaskReviewRoster`), not from the
 * settings, which only count the reviewers. Pure functions.
 */
import type {
  TaskReviewRosterData,
  TaskReviewRosterEligibleData,
  TaskReviewRosterUpdate,
} from "@/api/generated/label-suite.schemas";

import type { SaveFieldError } from "../use-task-settings";
import type { ReviewListError, ReviewValues } from "./roster-rules";

/** The ids the section's focus and descriptions use. */
export const REVIEW_FIELD_IDS = {
  reviewers: "review-reviewers",
  arbiters: "review-arbiters",
  error: "review-settings-error",
  dropped: "review-arbiter-dropped",
} as const;

/** The roster as the read gave it. */
export function reviewValuesOf(roster: TaskReviewRosterData): ReviewValues {
  const selected = roster.eligibleReviewers.filter((entry) => entry.selected);
  return {
    reviewers: selected.map((entry) => entry.membershipId),
    arbiters: selected.filter((entry) => entry.arbiter).map((entry) => entry.membershipId),
  };
}

/** The membership ids of the eligible reviewers, in the read's order. */
export function eligibleOrder(roster: TaskReviewRosterData): string[] {
  return roster.eligibleReviewers.map((entry) => entry.membershipId);
}

/** The save's body: the ticked reviewers in order, each with whether they arbitrate. */
export function reviewPayload(values: ReviewValues, revision: string): TaskReviewRosterUpdate {
  const arbiters = new Set(values.arbiters);
  return {
    revision,
    reviewers: values.reviewers.map((membershipId) => ({
      membershipId,
      arbiter: arbiters.has(membershipId),
    })),
  };
}

/** A `400`'s items as the list's message; null when none is one the screen words. */
export function reviewErrorFromServer(errors: readonly SaveFieldError[]): ReviewListError | null {
  const codes = new Set(errors.filter((item) => item.field === "reviewers").map((i) => i.code));
  if (codes.has("required")) return "required";
  return codes.has("no_plain_reviewer") ? "noPlainReviewer" : null;
}

/** The name a reviewer shows, or the deleted account's code, never blank. */
export function reviewerLabel(
  entry: Pick<TaskReviewRosterEligibleData, "name" | "deletedCode">,
  deleted: (code: string) => string,
): string {
  return entry.name ?? deleted(entry.deletedCode ?? "");
}
