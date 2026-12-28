/**
 * What two answers to one output type differ in (spec 04-02 §差異比對;
 * annotation-review-unit D5). It is the same rule as the platform's
 * `answer_diff.py`, over the form answers are sent in, and both run one list of
 * cases (`backend/tests/contracts/answer_diff_cases.json`). Only the registered
 * shape is looked at and never an output type's name (Hard Rule 5).
 */
import { sameValue } from "@/lib/same-value";

import type { OutputType } from "../answering/answer-blocks";
import type { AnswerKind, StoredPart, StoredRelation } from "../answering/answer-values";
import { controlOf } from "../answering/output-controls";
import type { StoredOutput } from "../submission/stored-answer";

/** The registered shape of an answer. */
export interface AnswerForm {
  /** What its value is made of. */
  presentation: "labels" | "scores" | "spans" | "relations" | "text";
  /** The most labels it can have; null for any number, and for any other shape. */
  maxPaths: number | null;
}

/** The part of an answer that is compared. */
export type ComparedAnswer = Pick<StoredOutput, "value" | "bypassed" | "bypassReason">;

/** One thing two answers differ in. */
export interface DiffItem {
  /** The same for the same item every time, and of no other in the output type. */
  itemKey: string;
  /**
   * The annotator's entry or value; null when it was added. When one side
   * bypassed the output type, both are the whole answer.
   */
  before: unknown;
  /** The reviewer's; null when it was taken away. */
  after: unknown;
}

const PRESENTATIONS: Readonly<Record<AnswerKind, AnswerForm["presentation"]>> = {
  choice: "labels",
  tree: "labels",
  scores: "scores",
  spans: "spans",
  triples: "relations",
  text: "text",
};

/** The key of an answer that is compared as a whole. No entry has it: theirs begin with `[`. */
const WHOLE = "whole";

/** The shape an output type's answers are compared by. */
export function formOf(output: OutputType): AnswerForm {
  const { maxPaths } = output.answerRules;
  return { presentation: PRESENTATIONS[controlOf(output).kind], maxPaths };
}

/** What tells where a part is: its position, or its words when it has none. */
function placeKey({ segment, utterance, start, end, text }: StoredPart): unknown[] {
  const where = [segment ?? null, utterance ?? null];
  return start === undefined ? [...where, text] : [...where, start, end];
}

function relationKey({ subject, relation, object, type }: StoredRelation): unknown[] {
  return [placeKey(subject), placeKey(relation), type ?? null, placeKey(object)];
}

/** The entries of an answer by what makes two of them the same one, in their order. */
function entriesOf({ value }: ComparedAnswer): Map<string, unknown> {
  const keyed = (): [unknown, unknown][] => {
    if (value === null || "text" in value) return [];
    if ("paths" in value) return value.paths.map((path) => [path, path]);
    if ("scores" in value) return value.scores.map((score) => [[score.dimension], score]);
    if ("spans" in value) return value.spans.map((span) => [[placeKey(span), span.label], span]);
    return value.triples.map((triple) => [relationKey(triple), triple]);
  };
  return new Map(keyed().map(([key, entry]) => [JSON.stringify(key), entry]));
}

/** The value, or null when nothing is in it: there is one way to be empty. */
function filledValue({ value }: ComparedAnswer): ComparedAnswer["value"] {
  const isFilled =
    value !== null &&
    Object.values(value).some((held: string | readonly unknown[]) => held.length > 0);
  return isFilled ? value : null;
}

/** The score of an entry; undefined for one that says no more than its key. */
function scoreOf(entry: unknown): unknown {
  return typeof entry === "object" && entry !== null && "value" in entry ? entry.value : undefined;
}

/**
 * What the reviewer's answer changes of the annotator's: first what only the
 * annotator has, then what only the reviewer has. Two bypassed answers are the
 * same whatever their reasons are, and a score has to be exactly equal.
 *
 * @param annotator The answer under review.
 * @param reviewer Another one to the same output type.
 * @param form The registered shape of that output type.
 */
export function compareAnswers(
  annotator: ComparedAnswer,
  reviewer: ComparedAnswer,
  form: AnswerForm,
): DiffItem[] {
  if (annotator.bypassed && reviewer.bypassed) return [];
  if (annotator.bypassed || reviewer.bypassed) {
    return [{ itemKey: WHOLE, before: annotator, after: reviewer }];
  }
  if (form.presentation === "text" || form.maxPaths === 1) {
    const [before, after] = [filledValue(annotator), filledValue(reviewer)];
    return sameValue(before, after) ? [] : [{ itemKey: WHOLE, before, after }];
  }
  const [old, now] = [entriesOf(annotator), entriesOf(reviewer)];
  const changed = [...old].flatMap(([itemKey, before]) => {
    const after = now.get(itemKey) ?? null;
    return after !== null && scoreOf(before) === scoreOf(after) ? [] : [{ itemKey, before, after }];
  });
  const added = [...now].flatMap(([itemKey, after]) =>
    old.has(itemKey) ? [] : [{ itemKey, before: null, after }],
  );
  return [...changed, ...added];
}

/** Whether two answers to one output type have no difference. */
export function isSameAnswer(
  annotator: ComparedAnswer,
  reviewer: ComparedAnswer,
  form: AnswerForm,
): boolean {
  return compareAnswers(annotator, reviewer, form).length === 0;
}

/**
 * The words of a span or of a part of a relation. They are taken from the text
 * where it has a place, and what was noted with it never moves that place.
 *
 * @param mark The span or the part.
 * @param texts The text; the two of a pair, or the turns of a dialogue, in order.
 */
export function markWords(mark: StoredPart, texts: readonly string[]): string {
  const { text, start, end, segment = 0, utterance } = mark;
  if (start === undefined) return text;
  const source = texts[utterance === undefined ? segment : utterance - 1] ?? "";
  return Array.from(source).slice(start, end).join("");
}
