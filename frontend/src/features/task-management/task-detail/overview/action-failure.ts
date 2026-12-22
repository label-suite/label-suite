/**
 * How any of the next-step card's actions can fail, and the notices they share
 * (ui-design §沒有成功時; api-contract §共用契約). Pure. An answer is sorted by
 * its status and code; the backend's message is never shown. A `400` is always
 * a refusal, whatever its code: nothing was done.
 */
import { classifyRejection, isAccessLoss, isApiError, traceIdOf } from "@/api/api-error";
import type { ErrorDetail } from "@/api/generated/label-suite.schemas";
import type { ToastNotice } from "@/components/ui/toast";

import type { Translate } from "./condition-rows";

/** How an action failed. */
export type ActionFailure =
  /** Refused for what was sent or for its conditions. */
  | { kind: "refused"; errors: readonly ErrorDetail[] }
  /** The task moved on. */
  | { kind: "changed" }
  /** The caller can no longer do this here, or no longer see the task. */
  | { kind: "accessLoss" }
  /** Nobody knows whether it was done. */
  | { kind: "unknown"; traceId: string | null };

/** Sorts a failed action. */
export function classifyActionFailure(error: unknown): ActionFailure {
  if (isAccessLoss(error) || classifyRejection(error) === "notFound") return { kind: "accessLoss" };
  if (isApiError(error) && error.kind === "http") {
    if (error.status === 400) return { kind: "refused", errors: error.fieldErrors ?? [] };
    if (error.status === 409) return { kind: "changed" };
  }
  return { kind: "unknown", traceId: traceIdOf(error) };
}

/** Where every notice of the overview sits. */
const placement = "bottom-end";

/** The notice of an action nobody knows the result of. */
export function noResultNotice(message: string, traceId: string | null): ToastNotice {
  return { variant: "error", message, ...(traceId === null ? {} : { traceId }), placement };
}

/** The notice when the overview could not be read again, so nothing on screen can be claimed. */
export function unreadNotice(t: Translate): ToastNotice {
  return {
    variant: "error",
    message: t("tabError.title"),
    description: t("tabError.description"),
    placement,
  };
}
