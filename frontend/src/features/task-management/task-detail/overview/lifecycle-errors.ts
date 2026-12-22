/**
 * What the answer to a return to draft, a completion or a retry does to the
 * screen (ui-design §沒有成功時; api-contract §前端要重讀什麼; spec
 * task-lifecycle 「三個動作沒有成功時說明原因」). Pure.
 *
 * None of the three has a key to send again with, so a first try whose answer
 * was lost makes the next one a `409`. Whether it was done is therefore read
 * from the overview, never guessed from the status alone.
 */
import type { ErrorDetail, TaskOverviewData } from "@/api/generated/label-suite.schemas";
import type { ToastNotice } from "@/components/ui/toast";

import { noResultNotice, unreadNotice, type ActionFailure } from "./action-failure";
import { completionConditions } from "./completion-conditions";
import type { Translate } from "./condition-rows";
import { isAtRound } from "./overview-model";
import type { LifecycleAction } from "./publish-store";

/** One action as it was sent. */
export interface LifecycleAttempt {
  /** Which. */
  action: LifecycleAction;
  /** The cycle on screen when it was pressed. */
  cycleNo: number;
  /** The round on screen when it was pressed. */
  roundNo: number;
  /** The reason of a return to draft, trimmed; empty for the others. */
  reason: string;
}

/** How it ended, with the overview read again after a failure. */
export type LifecycleAnswer =
  /** Done; for a retry, whether the computation was really queued. */
  | { ok: true; queued: boolean }
  /** Not done, or nobody knows. */
  | { ok: false; failure: ActionFailure; overview: TaskOverviewData | null };

/** What is wrong with the reason. */
export type ReasonProblem = "tooLong" | "invalidCharacters";

/** What the answer does to the screen. */
export interface LifecycleOutcome {
  /** Whether what was asked for is there now. */
  done: boolean;
  /** Whether the dialog closes. */
  closes: boolean;
  /** The notice to raise, or null. */
  notice: ToastNotice | null;
  /** What to say at the reason, or null. */
  reasonProblem: ReasonProblem | null;
}

/** The most characters (code points) a reason may hold. */
const MAX_REASON = 500;

const placement = "bottom-end";

/** The codes of the conditions a completion can be refused for. */
const CONDITION_CODES: ReadonlySet<string> = new Set([
  "work_not_submitted",
  "reviews_not_final",
  "disputes_open",
  "exceptions_open",
  "quality_not_ready",
]);

const REASON_PROBLEMS: ReadonlyMap<string, ReasonProblem> = new Map([
  ["too_long", "tooLong"],
  ["invalid_characters", "invalidCharacters"],
]);

function reasonLength(text: string): number {
  return Array.from(text.trim()).length;
}

/** What is wrong with a reason as typed, or null; an empty one is fine. */
export function checkReason(text: string): ReasonProblem | null {
  if (text.includes("\u0000")) return "invalidCharacters";
  return reasonLength(text) > MAX_REASON ? "tooLong" : null;
}

/** The line under the reason. */
export function reasonErrorText(problem: ReasonProblem, text: string, t: Translate): string {
  if (problem === "invalidCharacters") return t("overview.publish.noteErrors.invalidCharacters");
  // Both languages separate the thousands the same way.
  const count = new Intl.NumberFormat("en").format(reasonLength(text));
  return t("overview.lifecycle.backToDraft.reasonTooLong", { count });
}

/** The IAA status of the round the attempt names, whichever cycle is current now. */
function iaaOfRound({ cycleNo, roundNo }: LifecycleAttempt, overview: TaskOverviewData) {
  return overview.rounds.find((round) => round.cycleNo === cycleNo && round.roundNo === roundNo)
    ?.iaaStatus;
}

/** Whether what `attempt` asked for is there now, by its own cycle and round. */
function isDone(attempt: LifecycleAttempt, overview: TaskOverviewData): boolean {
  if (attempt.action === "iaa_retry") {
    const status = iaaOfRound(attempt, overview);
    return status !== undefined && status !== "failed";
  }
  const cycle = overview.cycles.find((each) => each.cycleNo === attempt.cycleNo);
  if (cycle?.closeReason !== attempt.action) return false;
  // Another reason means that somebody else sent it back.
  return attempt.action === "completed" || cycle.rejectionReason === attempt.reason;
}

/** The status each action starts from. */
const STARTS_FROM: Record<LifecycleAction, TaskOverviewData["status"]> = {
  returned_to_draft: "waiting_iaa_confirmation",
  completed: "official_run_in_progress",
  iaa_retry: "waiting_iaa_confirmation",
};

/** Whether the same action still applies: the same status, cycle and round as when it was pressed. */
export function stillApplies(
  { action, cycleNo, roundNo }: Pick<LifecycleAttempt, "action" | "cycleNo" | "roundNo">,
  overview: TaskOverviewData,
): boolean {
  return (
    overview.status === STARTS_FROM[action] &&
    isAtRound(overview, { cycleNo, latestRoundNo: roundNo })
  );
}

function doneOutcome(action: LifecycleAction, t: Translate): LifecycleOutcome {
  const notice: ToastNotice | null =
    action === "iaa_retry"
      ? null
      : { variant: "success", message: t(`overview.lifecycle.succeeded.${action}`), placement };
  return { done: true, closes: true, notice, reasonProblem: null };
}

/** The conditions that do not hold now, in the list's order, when a completion was refused for any. */
function unmetConditions(
  errors: readonly ErrorDetail[],
  overview: TaskOverviewData,
  t: Translate,
): string[] {
  if (!errors.some((item) => CONDITION_CODES.has(item.code))) return [];
  return completionConditions(overview, t)
    .flatMap((group) => group.items)
    .filter((item) => item.status === "unmet")
    .map((item) => item.value);
}

function reasonProblemOf(errors: readonly ErrorDetail[]): ReasonProblem | null {
  const found = errors
    .filter((item) => item.field === "reason")
    .map((item) => REASON_PROBLEMS.get(item.code))
    .find((problem) => problem !== undefined);
  return found ?? null;
}

/** The notice of an answered failure or of no answer, once it is known not to be done. */
function failureNotice(
  attempt: LifecycleAttempt,
  failure: Exclude<ActionFailure, { kind: "accessLoss" }>,
  overview: TaskOverviewData | null,
  t: Translate,
): ToastNotice {
  const { action } = attempt;
  if (failure.kind === "unknown" && (overview === null || stillApplies(attempt, overview))) {
    return noResultNotice(t(`overview.lifecycle.noResult.${action}`), failure.traceId);
  }
  if (overview === null) return unreadNotice(t);
  const unmet =
    failure.kind === "refused" && action === "completed"
      ? unmetConditions(failure.errors, overview, t)
      : [];
  if (unmet.length > 0) {
    const reasons = unmet.join(t("overview.publish.memberGapJoiner"));
    const message = t("overview.lifecycle.conditionsUnmet", { reasons });
    return { variant: "error", message, placement };
  }
  return { variant: "warning", message: t(`overview.lifecycle.changed.${action}`), placement };
}

/** What `answer` does to the screen. */
export function lifecycleOutcome(
  attempt: LifecycleAttempt,
  answer: LifecycleAnswer,
  t: Translate,
): LifecycleOutcome {
  if (answer.ok) {
    if (attempt.action !== "iaa_retry" || answer.queued) return doneOutcome(attempt.action, t);
    const message = t("overview.lifecycle.notQueued");
    const notice: ToastNotice = { variant: "error", message, placement };
    return { done: false, closes: true, notice, reasonProblem: null };
  }
  const { failure, overview } = answer;
  if (failure.kind === "accessLoss") {
    return { done: false, closes: true, notice: null, reasonProblem: null };
  }
  if (overview !== null && isDone(attempt, overview)) return doneOutcome(attempt.action, t);

  const closes = overview !== null && !stillApplies(attempt, overview);
  const reasonProblem = failure.kind === "refused" ? reasonProblemOf(failure.errors) : null;
  // The field says it, unless the page behind it could not be read again.
  const said = reasonProblem !== null && overview !== null && !closes;
  const notice = said ? null : failureNotice(attempt, failure, overview, t);
  return { done: false, closes, notice, reasonProblem };
}
