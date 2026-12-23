/**
 * What is wrong with a whole answer, before it is sent (spec 04-02
 * §作答完整性與提交阻擋; annotation-submission design D7, api-contract
 * §ANNOTATION_INVALID). It names the same places with the same codes as the
 * platform (`answer_check.py`); `answer_check_cases.json` holds both to one
 * list. An output type is known by what the task declares for it, never by its
 * name (Hard Rule 5), and an error never holds what anyone wrote.
 */
import { textLength } from "@/components/answer-controls/text-positions";

import type { AnswerItem, OutputType } from "../answering/answer-blocks";
import {
  cutter,
  type AnswerKind,
  type StoredPart,
  type StoredRelation,
  type StoredValue,
} from "../answering/answer-values";
import { controlOf } from "../answering/output-controls";
import { rulesOf } from "../answering/output-rules";
import type { OutputRules } from "../answering/read-prefill";
import { linkedAnswer } from "./sent-answer";
import type { StoredOutput } from "./stored-answer";

/** The most characters of the reason for 「無法判定」 (§「無法判定」 第 15 條). */
export const BYPASS_REASON_MAX_LENGTH = 500;

/** What can be wrong; the meaning of each is in the API contract. */
export type AnswerErrorCode =
  | "settings_incomplete"
  | "invalid_shape"
  | "duplicate"
  | "required"
  | "bypass_not_allowed"
  | "bypass_reason_required"
  | "unknown_option"
  | "too_many"
  | "out_of_range"
  | "too_long"
  | "segment_missing"
  | "out_of_text"
  | "text_mismatch"
  | "overlap"
  | "input_missing"
  | "not_answerable_yet";

/** One thing that is wrong. */
export interface AnswerError {
  /** Where, in the key names of the request and counting from 0, like `outputs.1.value.spans.0`. */
  field: string;
  /** What is wrong. */
  code: AnswerErrorCode;
}

/** What is done with the answer; a draft may have parts that are not answered. */
export type AnswerAction = "draft" | "submission";

/** What is wrong with one entry of a value: its place in the list, and the code. */
type Fault = readonly [index: number, code: AnswerErrorCode];

/** A value's entries, each with how it is told from another and what is wrong with it alone. */
interface Entries {
  /** The key of the list in the value. */
  name: string;
  /** What makes each entry the same as another; null for one with a wrong shape. */
  keys: readonly (string | null)[];
  /** What is wrong with the entries that `sound` says yes to. */
  faults: (sound: (index: number) => boolean) => Fault[];
}

/** Whether the keys of a place do not fit together, or it has no text, or not the place it needs. */
function isMisshapen({ text, start, end }: StoredPart, needsPlace = false): boolean {
  if (text === "" || (start === undefined) !== (end === undefined)) return true;
  if (needsPlace && start === undefined) return true;
  return start !== undefined && end !== undefined && (start < 0 || start >= end);
}

/** What tells where a piece is: its place, or its words when it has none. */
function placeKey({ text, start, end, segment, utterance }: StoredPart): unknown[] {
  const where = [segment ?? null, utterance ?? null];
  return start === undefined ? [...where, text] : [...where, start, end];
}

/** Says what is wrong with a piece's place; each text is measured and taken apart once. */
function placeChecker(rules: OutputRules): (part: StoredPart) => AnswerErrorCode | null {
  const lengths = rules.texts.map(textLength);
  const cut = cutter(rules);
  return ({ text, start, end, segment, utterance }) => {
    if (utterance !== undefined) return "segment_missing";
    if (start === undefined || end === undefined) return null;
    const length = lengths[segment ?? 0];
    if ((segment !== undefined) !== rules.isPair || length === undefined) return "segment_missing";
    if (end > length) return "out_of_text";
    return cut({ segment: segment ?? null, start, end }) === text ? null : "text_mismatch";
  };
}

/** Names every range that begins before an earlier one of its text has ended. */
function overlaps(
  spans: readonly (StoredPart & { label: string })[],
  placed: readonly number[],
): Fault[] {
  const inOrder = placed
    .flatMap((index) => {
      const { segment = 0, start = 0, end = 0 } = spans[index] ?? {};
      return [{ index, segment, start, end }];
    })
    .sort((a, b) => a.segment - b.segment || a.start - b.start || a.index - b.index);
  const faults: Fault[] = [];
  let [at, reach] = [-1, 0];
  for (const { index, segment, start, end } of inOrder) {
    if (segment !== at) [at, reach] = [segment, 0];
    if (start < reach) faults.push([index, "overlap"]);
    reach = Math.max(reach, end);
  }
  return faults;
}

function pathEntries(paths: readonly string[][], kind: AnswerKind, rules: OutputRules): Entries {
  const options = new Set(
    (kind === "tree"
      ? rules.nodes.map(({ path }) => path)
      : rules.labels.map((name) => [name])
    ).map((path) => JSON.stringify(path)),
  );
  const keys = paths.map((path) => JSON.stringify(path));
  return {
    name: "paths",
    keys,
    faults: (sound) =>
      keys.flatMap((key, index): Fault[] =>
        sound(index) && !options.has(key) ? [[index, "unknown_option"]] : [],
      ),
  };
}

function scoreEntries(
  scores: readonly { dimension: string; value: number }[],
  { dimensions }: OutputRules,
): Entries {
  const ranges = new Map(dimensions.map((each) => [each.name, each]));
  return {
    name: "scores",
    keys: scores.map(({ dimension }) => dimension),
    faults: (sound) =>
      scores.flatMap(({ dimension, value }, index): Fault[] => {
        if (!sound(index)) return [];
        const range = ranges.get(dimension);
        if (range === undefined) return [[index, "unknown_option"]];
        return range.min <= value && value <= range.max ? [] : [[index, "out_of_range"]];
      }),
  };
}

function spanEntries(
  spans: readonly (StoredPart & { label: string })[],
  rules: OutputRules,
  needsPlace: boolean,
): Entries {
  const labels = new Set(rules.labels);
  return {
    name: "spans",
    keys: spans.map((span) =>
      isMisshapen(span, needsPlace) ? null : JSON.stringify([placeKey(span), span.label]),
    ),
    faults: (sound) => {
      const wrongPlace = placeChecker(rules);
      const faults: Fault[] = [];
      const placed: number[] = [];
      spans.forEach((span, index) => {
        if (!sound(index)) return;
        if (!labels.has(span.label)) faults.push([index, "unknown_option"]);
        const wrong = wrongPlace(span);
        if (wrong !== null) faults.push([index, wrong]);
        else if (span.start !== undefined) placed.push(index);
      });
      return rules.allowsOverlap ? faults : [...faults, ...overlaps(spans, placed)];
    },
  };
}

/** The ends need not be entities of the answer; their labels are only shown. */
function tripleEntries(triples: readonly StoredRelation[], rules: OutputRules): Entries {
  const types = new Set(rules.relationTypes);
  return {
    name: "triples",
    keys: triples.map(({ subject, relation, object, type }) =>
      [subject, relation, object].some((part) => isMisshapen(part))
        ? null
        : JSON.stringify([placeKey(subject), placeKey(relation), type ?? null, placeKey(object)]),
    ),
    faults: (sound) => {
      const wrongPlace = placeChecker(rules);
      return triples.flatMap(({ subject, relation, object, type }, index): Fault[] => {
        if (!sound(index)) return [];
        const unknown: Fault[] =
          type === undefined || types.has(type) ? [] : [[index, "unknown_option"]];
        const wrong = [subject, relation, object].flatMap((part): Fault[] => {
          const code = wrongPlace(part);
          return code === null ? [] : [[index, code]];
        });
        return [...unknown, ...wrong];
      });
    },
  };
}

/** The value's entries; null when it does not have the shape of its output type. */
function entriesOf(
  value: Exclude<StoredValue, { text: string }>,
  kind: AnswerKind,
  rules: OutputRules,
  needsPlace: boolean,
): Entries | null {
  if ("paths" in value)
    return kind === "choice" || kind === "tree" ? pathEntries(value.paths, kind, rules) : null;
  if ("scores" in value) return kind === "scores" ? scoreEntries(value.scores, rules) : null;
  if ("spans" in value)
    return kind === "spans" ? spanEntries(value.spans, rules, needsPlace) : null;
  return kind === "triples" ? tripleEntries(value.triples, rules) : null;
}

/** What is wrong with the entries: shapes and doubles first, and the rest of those that have none. */
function entryErrors(where: string, { name, keys, faults }: Entries): AnswerError[] {
  const at = (index: number) => `${where}.value.${name}.${String(index)}`;
  const seen = new Set<string>();
  const flawed = new Map<number, AnswerErrorCode>();
  keys.forEach((key, index) => {
    if (key === null) flawed.set(index, "invalid_shape");
    else if (seen.has(key)) flawed.set(index, "duplicate");
    else seen.add(key);
  });
  return [...flawed, ...faults((index) => !flawed.has(index))].map(([index, code]) => ({
    field: at(index),
    code,
  }));
}

/** One output of the answer with what it is checked against. */
interface Judged {
  /** Its position, like `outputs.0`. */
  where: string;
  sent: StoredOutput;
  asked: OutputType;
  item: AnswerItem;
  action: AnswerAction;
}

function valueErrors({ where, sent, asked, item, action }: Judged): AnswerError[] {
  const { value } = sent;
  const required: AnswerError[] =
    action === "submission" ? [{ field: where, code: "required" }] : [];
  if (value === null) return required;
  const { kind } = controlOf(asked);
  const rules = rulesOf(asked, item);
  const misshapen: AnswerError[] = [{ field: `${where}.value`, code: "invalid_shape" }];
  if ("text" in value) {
    if (kind !== "text") return misshapen;
    const errors = value.text.trim() === "" ? required : [];
    return rules.limit > 0 && textLength(value.text) > rules.limit
      ? [...errors, { field: where, code: "too_long" }]
      : errors;
  }
  const { maxPaths, positionsRequired } = asked.answerRules;
  const entries = entriesOf(value, kind, rules, positionsRequired);
  if (entries === null) return misshapen;
  const { name: list, keys } = entries;
  if (maxPaths !== null && keys.length > maxPaths)
    return [{ field: `${where}.value.${list}`, code: "invalid_shape" }];
  const isComplete =
    kind === "scores" ? rules.dimensions.every(({ name }) => keys.includes(name)) : keys.length > 0;
  return [
    ...(isComplete ? [] : required),
    ...(rules.limit > 0 && keys.length > rules.limit
      ? [{ field: where, code: "too_many" } as const]
      : []),
    ...entryErrors(where, entries),
  ];
}

function bypassErrors({ where, sent, asked, action }: Judged): AnswerError[] {
  const { value, bypassReason } = sent;
  if (value !== null) return [{ field: `${where}.value`, code: "invalid_shape" }];
  const errors: AnswerError[] = asked.allowsBypass
    ? []
    : [{ field: where, code: "bypass_not_allowed" }];
  const reason = `${where}.bypassReason`;
  if (action === "submission" && bypassReason.trim() === "")
    errors.push({ field: reason, code: "bypass_reason_required" });
  if (textLength(bypassReason) > BYPASS_REASON_MAX_LENGTH)
    errors.push({ field: reason, code: "too_long" });
  return errors;
}

function outputErrors(judged: Judged): AnswerError[] {
  const { where, sent, asked, item, action } = judged;
  const isBegun =
    sent.value !== null &&
    Object.values(sent.value).some((each: unknown[] | string) => each.length);
  if (item.isTalk && controlOf(asked).marksText === true && (action === "submission" || isBegun))
    return [{ field: where, code: "not_answerable_yet" }];
  return sent.bypassed ? bypassErrors(judged) : valueErrors(judged);
}

/** What is wrong with an output's place in the answer, whatever it holds. */
function placeError(
  index: number,
  sent: readonly string[],
  asked: readonly string[],
): AnswerError | null {
  const field = `outputs.${String(index)}`;
  const key = sent[index] ?? "";
  const before = sent.slice(0, index);
  if (before.includes(key)) return { field, code: "duplicate" };
  if (!asked.includes(key)) return { field: `${field}.outputType`, code: "unknown_option" };
  const later = asked.slice(asked.indexOf(key));
  return before.some((each) => later.includes(each)) ? { field, code: "invalid_shape" } : null;
}

/**
 * Everything that is wrong with an answer, so that he hears it all at once.
 *
 * @param answer The answer as it is sent, one entry per output type.
 * @param outputs The task's output types, in order; none when its settings are incomplete.
 * @param item The item it answers.
 * @param action A draft may have parts that are not answered, and reasons that are missing.
 */
export function checkSentAnswer(
  answer: readonly StoredOutput[],
  outputs: readonly OutputType[],
  item: AnswerItem,
  action: AnswerAction,
): AnswerError[] {
  if (outputs.length === 0) return [{ field: "outputs", code: "settings_incomplete" }];
  const errors: AnswerError[] = [];
  const asked = outputs.map(({ key }) => key);
  const sent = answer.map(({ outputType }) => outputType);
  if (!asked.every((key) => sent.includes(key)))
    errors.push({ field: "outputs", code: "invalid_shape" });
  if (action === "submission" && item.missing.length > 0)
    errors.push({ field: "outputs", code: "input_missing" });
  linkedAnswer(answer, outputs).forEach((each, index) => {
    const wrong = placeError(index, sent, asked);
    const own = outputs.find(({ key }) => key === each.outputType);
    if (wrong !== null) errors.push(wrong);
    // What follows its entities is told where their reason is written.
    else if (own !== undefined && each === answer[index])
      errors.push(
        ...outputErrors({
          where: `outputs.${String(index)}`,
          sent: each,
          asked: own,
          item,
          action,
        }),
      );
  });
  const told = new Map(errors.map((error) => [`${error.field} ${error.code}`, error]));
  return [...told.values()];
}
