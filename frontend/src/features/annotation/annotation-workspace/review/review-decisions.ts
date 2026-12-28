/**
 * A reviewer's decisions on one unit, without React and without requests (spec
 * 04-02 §三向決策, §決策快捷鍵, §改了修正值之後; annotation-review-unit D8). An
 * output type is only told from another by its key (Hard Rule 5).
 */
import type {
  ReviewDecisionDataDecision,
  ReviewDecisionRequest,
} from "@/api/generated/label-suite.schemas";

/** 「通過」, 「修正」 or 「無法裁決」. */
export type Decision = ReviewDecisionDataDecision;

/** The three, in the order they stand on the screen. */
export const DECISIONS = ["accept", "modify", "bypass"] as const satisfies readonly Decision[];

/** What was decided on one output type. */
export interface OutputDecision {
  /** Null for none. */
  decision: Decision | null;
  /** What he wrote; it stays while its field is away. */
  reason: string;
}

/** The decisions by output type; one nobody touched is not there. */
export type Decisions = Readonly<Partial<Record<string, OutputDecision>>>;

/** An output type nobody touched. */
export const NO_DECISION: OutputDecision = { decision: null, reason: "" };

/** Whether a decision has a field for its reason. */
export function takesReason(decision: Decision | null): boolean {
  return decision === "modify" || decision === "bypass";
}

function set(
  decisions: Decisions,
  keys: readonly string[],
  change: Partial<OutputDecision>,
): Decisions {
  const changed = keys.map((key) => [key, { ...NO_DECISION, ...decisions[key], ...change }]);
  return { ...decisions, ...(Object.fromEntries(changed) as Decisions) };
}

/** After a press of one of the three buttons: the same one again takes it back. */
export function decided(decisions: Decisions, key: string, pressed: Decision): Decisions {
  const isAgain = decisions[key]?.decision === pressed;
  return set(decisions, [key], { decision: isAgain ? null : pressed });
}

/** After something was written in the reason's field. */
export function explained(decisions: Decisions, key: string, reason: string): Decisions {
  return set(decisions, [key], { reason });
}

/** Whether every output type has that decision. */
export function allAre(decisions: Decisions, keys: readonly string[], decision: Decision): boolean {
  return keys.length > 0 && keys.every((key) => decisions[key]?.decision === decision);
}

/** After a key for all: they all get it, or lose it when they all have it already. */
export function pressAll(
  decisions: Decisions,
  keys: readonly string[],
  pressed: Decision,
): Decisions {
  return set(decisions, keys, { decision: allAre(decisions, keys, pressed) ? null : pressed });
}

/**
 * After the correction of some output types changed: 「通過」 and 「無法裁決」 were
 * about another answer and go; 「修正」 stays, and nothing is decided for him.
 *
 * @param decisions The decisions.
 * @param edited The output types whose answer is another one now.
 * @returns The decisions and the output types that lost theirs.
 */
export function afterEdit(
  decisions: Decisions,
  edited: readonly string[],
): { decisions: Decisions; reset: string[] } {
  const reset = edited.filter((key) => {
    const { decision } = decisions[key] ?? NO_DECISION;
    return decision !== null && decision !== "modify";
  });
  return {
    decisions: reset.length === 0 ? decisions : set(decisions, reset, { decision: null }),
    reset,
  };
}

/**
 * The decisions as they are saved: in the settings' order, only what is
 * decided, and a reason only where its field can be seen.
 *
 * @param decisions The decisions.
 * @param keys The output types, in the settings' order.
 * @param marks The mark of the answer each one was made on.
 * @param edited Whether the correction differs from the answer under review.
 */
export function decisionsToSave(
  decisions: Decisions,
  keys: readonly string[],
  marks: Readonly<Partial<Record<string, string | null>>>,
  edited: Readonly<Partial<Record<string, boolean>>>,
): ReviewDecisionRequest[] {
  return keys.flatMap((outputType) => {
    const { decision, reason } = decisions[outputType] ?? NO_DECISION;
    const answerMark = marks[outputType] ?? null;
    if (decision === null || answerMark === null) return [];
    return [
      {
        outputType,
        decision,
        reason: takesReason(decision) ? reason : "",
        edited: edited[outputType] === true,
        answerMark,
      },
    ];
  });
}

/** The keys of the three words in `common`; the buttons, the overview and what is read out share them. */
export const DECISION_WORDS = {
  accept: "annotation.reviewDecisions.accepted",
  modify: "annotation.reviewDecisions.modified",
  bypass: "annotation.reviewDecisions.bypassed",
} as const satisfies Record<Decision, string>;
