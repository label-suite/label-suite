/**
 * How the annotation pages tell a rejected read apart (annotation-list-shell
 * ui-design §畫面狀態; annotation-workspace-open ui-design §畫面狀態). The list
 * and the workspace share it, so a refusal is never shown as a failure on one
 * of them.
 */
import { classifyRejection, isApiError } from "@/api/api-error";

/**
 * What a rejected read means for the page: `notFound` and `denied` are
 * refusals, `failed` offers Retry, and `pending` is no answer: the read was
 * cancelled, or its session is over and the page is about to go.
 */
export type ReadFailure = "pending" | "notFound" | "denied" | "failed";

/**
 * How a rejected read is told apart. A `401` that comes this far is a failure:
 * the HTTP boundary asked for the session, and it is good (guarded-read).
 *
 * @param error What the read was rejected with.
 */
export function failureOf(error: unknown): ReadFailure {
  if (isApiError(error) && error.kind === "aborted") return "pending";
  const kind = classifyRejection(error);
  return kind === "other" ? "failed" : kind;
}
