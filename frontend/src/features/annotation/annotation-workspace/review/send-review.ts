/**
 * Sending one review, from the request to what came of it
 * (annotation-review-submission api-contract §updateReviewSubmission, §錯誤).
 * What is sent is the snapshot on the screen, with its own marks; what the
 * reviewer is told and where he goes is decided by who calls it. Nothing of the
 * answer is written anywhere else.
 */
import type { QueryClient } from "@tanstack/react-query";

import { isApiError, traceIdOf } from "@/api/api-error";
import { updateReviewSubmission } from "@/api/generated/label-suite";
import type { ReviewSubmissionData } from "@/api/generated/label-suite.schemas";

import { NEVER_GIVEN_UP, guardedRead } from "../../guarded-read";
import { failureOf } from "../../read-failure";
import type { WorkspaceScope } from "../annotation-workspace-cache";
import type { ReviewProblem, ReviewProblemCode, SentReviewOutput } from "./review-check";
import { NO_DECISION, takesReason } from "./review-decisions";
import { readUnit, type UnitReading } from "./review-reads";
import { OWN_ITEM_PENDING } from "./review-screen";
import type { KeptReview } from "./review-snapshot";

/** A refusal that says what is wrong with one word. */
type ReviewRefusal =
  /** He has to annotate the item himself first. */
  | "owed"
  /** The platform has closed the reviewer's cell. */
  | "denied"
  /** The unit is not in the run any more, or the task cannot be seen. */
  | "gone"
  /** It is not his to review now. */
  | "taken"
  /** The annotator has submitted another answer than the one on the screen. */
  | "answerChanged"
  | "tooLarge";

/** What came of sending a review. */
export type ReviewResult =
  | ({ kind: "stands" } & ReviewSubmissionData)
  | { kind: ReviewRefusal }
  | {
      /** The review cannot be sent as it is; the browser had not seen it. */
      kind: "invalid";
      problems: readonly ReviewProblem[];
    }
  | {
      /** Another review of his stands already. */
      kind: "elsewhere";
      /** The unit as it is now. */
      reading: UnitReading;
    }
  | {
      /** No answer, or none that says whether it stands. */
      kind: "unsure";
      traceId: string | null;
    }
  /** His session is over: nothing of him is to be told or shown any more. */
  | { kind: "ended" };

const REFUSALS: Readonly<Record<string, ReviewRefusal>> = {
  [OWN_ITEM_PENDING]: "owed",
  REVIEW_ANSWER_CHANGED: "answerChanged",
  REVIEW_UNIT_NOT_REVIEWABLE: "taken",
};

/** What a failed request says. */
function resultOf(error: unknown): ReviewResult {
  const failure = failureOf(error);
  if (failure === "pending") return { kind: "ended" };
  if (failure === "notFound") return { kind: "gone" };
  if (failure === "denied") return { kind: "denied" };
  if (isApiError(error)) {
    // The public entry has a limit of its own and answers without the platform's envelope.
    if (error.status === 413) return { kind: "tooLarge" };
    const refusal = error.kind === "http" ? REFUSALS[error.code ?? ""] : undefined;
    if (refusal !== undefined) return { kind: refusal };
    if (error.kind === "http" && error.code === "REVIEW_INVALID") {
      const problems = (error.fieldErrors ?? []).map(({ field, code }) => ({
        field,
        code: code as ReviewProblemCode,
      }));
      return { kind: "invalid", problems };
    }
  }
  return { kind: "unsure", traceId: traceIdOf(error) };
}

function isConflict(error: unknown): boolean {
  return isApiError(error) && error.kind === "http" && error.code === "REVIEW_SUBMISSION_CONFLICT";
}

/**
 * The review as it is on the screen: every output type with its answer, also
 * one nobody changed, and a reason only where its field can be seen.
 */
export function sentOutputs({ content, decisions }: KeptReview): SentReviewOutput[] {
  return content.map((answer) => {
    const { decision, reason } = decisions[answer.outputType] ?? NO_DECISION;
    return { ...answer, decision, reason: takesReason(decision) ? reason : "" };
  });
}

/**
 * Sends the review.
 *
 * A conflict is looked into: when the unit is as he read it, the platform only
 * gave way to another write, and the very same is sent once more. Otherwise a
 * review of his from another window stands, or the unit is not his any more.
 *
 * @param client The app's query cache.
 * @param scope The task, the role and the stage.
 * @param review The snapshot as it was when he pressed.
 */
export async function sendReview(
  client: QueryClient,
  scope: WorkspaceScope,
  review: KeptReview,
): Promise<ReviewResult> {
  const { unitId, answer, reviewRevision } = review.unit;
  const body = {
    answerRevision: answer.revision,
    reviewRevision: reviewRevision ?? "",
    ...review.clock.read(),
    outputs: sentOutputs(review),
  };
  const send = async (): Promise<ReviewResult> => {
    const { data } = await guardedRead(client, NEVER_GIVEN_UP, (signal) =>
      updateReviewSubmission(
        scope.taskId,
        "reviewer",
        unitId,
        body,
        { runType: scope.runType },
        undefined,
        signal,
      ),
    );
    return { kind: "stands", ...data };
  };
  try {
    return await send();
  } catch (error: unknown) {
    if (!isConflict(error)) return resultOf(error);
  }
  try {
    const reading = await readUnit(client, scope, unitId, NEVER_GIVEN_UP);
    const { reviewRevision: now, branch } = reading.unit;
    if (now === reviewRevision) return await send();
    const isHis = branch === "own_dispute" || branch === "finalized" || branch === "reviewable";
    return isHis ? { kind: "elsewhere", reading } : { kind: "taken" };
  } catch (error: unknown) {
    return resultOf(error);
  }
}
