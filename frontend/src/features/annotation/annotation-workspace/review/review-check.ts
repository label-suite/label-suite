/**
 * What becomes of a review: what keeps it from being sent, or the state it
 * leaves (spec 04-02 §審核員送出被擋時, §送出前的後果提示;
 * annotation-review-submission D2). It is the same rule as the platform's
 * `review_outcome.py`, and both run one list of cases
 * (`backend/tests/contracts/review_outcome_cases.json`). The platform decides;
 * here it is only told beforehand. An output type is known by its registered
 * shape alone (Hard Rule 5), and what is wrong is a place and a code that never
 * hold what anyone wrote.
 */
import { sameValue } from "@/lib/same-value";

import type { AnswerItem, OutputType } from "../answering/answer-blocks";
import { checkSentAnswer, type AnswerErrorCode } from "../submission/check-sent-answer";
import { linkedAnswer } from "../submission/sent-answer";
import type { StoredOutput } from "../submission/stored-answer";
import { compareAnswers, formOf, isSameAnswer } from "./answer-diff";
import { NO_DECISION, type Decision, type Decisions } from "./review-decisions";

/** The decision on one output type, and the answer that is on the screen with it. */
export interface SentReviewOutput extends StoredOutput {
  /** Null while nothing is decided. */
  decision: Decision | null;
  reason: string;
}

/** What can be wrong; the first three are told by name, one of them at a time. */
export type ReviewProblemCode =
  "decision_required" | "answer_required" | "answer_unchanged" | AnswerErrorCode;

/** One thing that keeps a review from being sent. */
export interface ReviewProblem {
  /** Where, like `outputs.0`, counting in the order it is sent in. */
  field: string;
  code: ReviewProblemCode;
}

/** The state a review leaves its unit in. */
export type ReviewState = "finalized" | "disputed";

/** What becomes of a review. */
export interface ReviewOutcome {
  /** Everything that keeps it from being sent, in the order it is sent in. */
  problems: readonly ReviewProblem[];
  /** Null while something does. */
  result: { state: ReviewState; disputeCount: number } | null;
  /** The output types whose answer is another one than the annotator's. */
  edited: Readonly<Partial<Record<string, boolean>>>;
}

/** What was found of one output type. */
interface Judged {
  /** In how many things its answer differs from the annotator's; of one that cannot stand, none. */
  differences: number;
  /** What is wrong: where in it, and what. */
  faults: readonly { at: string; code: ReviewProblemCode }[];
}

/** An answer that cannot stand as it is. */
function brokenAnswer(decision: Decision | null, faults: readonly ReviewProblem[]): Judged {
  // What cannot be decided is not looked at.
  if (decision === "bypass") return { differences: 0, faults: [] };
  const others = faults.filter(({ code }) => code !== "required");
  const empty = others.length < faults.length ? [{ at: "", code: "answer_required" as const }] : [];
  return { differences: 0, faults: [...empty, ...others.map(within)] };
}

/** The place inside an output type, with the dot before it. */
function within({ field, code }: ReviewProblem): Judged["faults"][number] {
  return { at: /^outputs\.\d+(.*)$/.exec(field)?.[1] ?? "", code };
}

function judge(
  decision: Decision | null,
  answer: StoredOutput,
  annotator: StoredOutput,
  output: OutputType,
  faults: readonly ReviewProblem[],
): Judged {
  if (decision === null) return { differences: 0, faults: [{ at: "", code: "decision_required" }] };
  const { value, bypassed, bypassReason } = annotator;
  const isAnother = !sameValue(
    [answer.value, answer.bypassed, answer.bypassReason],
    [value, bypassed, bypassReason],
  );
  if (isAnother && faults.length > 0) return brokenAnswer(decision, faults);
  const differences = isAnother ? compareAnswers(annotator, answer, formOf(output)).length : 0;
  if (differences === 0 && decision === "modify")
    return { differences, faults: [{ at: "", code: "answer_unchanged" }] };
  return { differences, faults: [] };
}

/**
 * Tells what becomes of a review.
 *
 * @param sent The review, one entry per output type, in any order.
 * @param annotator The answer under review.
 * @param outputs The task's output types, in order.
 * @param item The item.
 */
export function reviewOutcome(
  sent: readonly SentReviewOutput[],
  annotator: readonly StoredOutput[],
  outputs: readonly OutputType[],
  item: AnswerItem,
): ReviewOutcome {
  const asked = outputs.flatMap((output) => {
    const place = sent.findIndex(({ outputType }) => outputType === output.key);
    const [own, before] = [sent[place], annotator.find((each) => each.outputType === output.key)];
    return own === undefined || before === undefined ? [] : [{ output, place, own, before }];
  });
  // What takes its entities from another output type is bypassed with it.
  const answers = linkedAnswer(
    asked.map(({ own: { outputType, value, bypassed, bypassReason } }) => {
      return { outputType, value, bypassed, bypassReason };
    }),
    outputs,
  );
  const parts = asked.flatMap((part, index) => {
    const answer = answers[index];
    return answer === undefined ? [] : [{ ...part, answer }];
  });
  // A reviewer may leave out why nothing can be determined.
  const found = checkSentAnswer(answers, outputs, item, "submission").filter(
    ({ code }) => code !== "bypass_reason_required",
  );
  const judged = parts.map((part, index) => {
    const ofIt = (field: string) => new RegExp(`^outputs\\.${String(index)}(\\.|$)`).test(field);
    const faults = found.filter(({ field }) => ofIt(field));
    return { ...part, ...judge(part.own.decision, part.answer, part.before, part.output, faults) };
  });
  const edited = Object.fromEntries(
    judged.map(({ output, answer, before }) => [
      output.key,
      !isSameAnswer(before, answer, formOf(output)),
    ]),
  );
  // One about the answer as a whole counts once there is another answer than the annotator's.
  const whole = found.filter(({ field }) => field === "outputs");
  if (whole.length > 0 && (parts.length === 0 || judged.some(({ differences }) => differences > 0)))
    return { problems: whole, result: null, edited };
  const problems = judged
    .toSorted((a, b) => a.place - b.place)
    .flatMap(({ place, faults }) =>
      faults.map(({ at, code }) => ({ field: `outputs.${String(place)}${at}`, code })),
    );
  if (problems.length > 0) return { problems, result: null, edited };
  // What cannot be decided is one item, however much of it was changed.
  const disputeCount = judged
    .map(({ own, differences }) => (own.decision === "bypass" ? 1 : differences))
    .reduce((sum, each) => sum + each, 0);
  const state = disputeCount === 0 ? "finalized" : "disputed";
  return { problems, result: { state, disputeCount }, edited };
}

/** What sending now would do, as the sentence beside the button says it. */
export type Consequence = ReviewState | "undecided";

/**
 * The consequence of sending what is decided by now. One that leads into a
 * dispute is told first, also while something is still to be decided.
 *
 * @param decisions What is decided.
 * @param edited The output types whose correction differs from the answer under review.
 * @param keys The task's output types.
 */
export function consequenceOf(
  decisions: Decisions,
  edited: Readonly<Partial<Record<string, boolean>>>,
  keys: readonly string[],
): Consequence {
  const made = keys.map((key) => ({
    decision: (decisions[key] ?? NO_DECISION).decision,
    isEdited: edited[key] === true,
  }));
  const isDisputed = made.some(
    ({ decision, isEdited }) => decision !== null && (decision !== "accept" || isEdited),
  );
  if (isDisputed) return "disputed";
  const isWhole = made.length > 0 && made.every(({ decision }) => decision !== null);
  return isWhole ? "finalized" : "undecided";
}

/** Why it is not sent, and which output types keep it, by their place. */
export interface ReviewBlock {
  reason: "undecided" | "empty" | "unchanged" | "invalid";
  places: readonly number[];
}

/** The reasons in the order they are told in; anything else comes after them. */
const REASONS = [
  ["decision_required", "undecided"],
  ["answer_required", "empty"],
  ["answer_unchanged", "unchanged"],
] as const;

/** The one reason to tell of all that is wrong (§審核員送出被擋時 第 3 條); null for nothing. */
export function blockOf(problems: readonly ReviewProblem[]): ReviewBlock | null {
  if (problems.length === 0) return null;
  const [code, reason] = REASONS.find(([each]) => problems.some((one) => one.code === each)) ?? [
    null,
    "invalid" as const,
  ];
  const own = problems.filter((problem) => code === null || problem.code === code);
  const places = own.flatMap(({ field }) => {
    const place = /^outputs\.(\d+)/.exec(field)?.[1];
    return place === undefined ? [] : [Number(place)];
  });
  return { reason, places: [...new Set(places)] };
}
