/**
 * What is wrong with the entries of one output's value (check-sent-answer):
 * its paths, scores, ranges or relations, each by its place in the list and
 * with the platform's own codes. Places count characters.
 */
import { textLength } from "@/components/answer-controls/text-positions";

import type {
  AnswerKind,
  StoredPart,
  StoredRelation,
  StoredValue,
} from "../answering/answer-values";
import { cutter, segmentOf } from "../answering/dialogue-values";
import type { OutputRules } from "../answering/read-prefill";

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
  | "not_markable";

/** One thing that is wrong. */
export interface AnswerError {
  /** Where, in the key names of the request and counting from 0, like `outputs.1.value.spans.0`. */
  field: string;
  /** What is wrong. */
  code: AnswerErrorCode;
}

/** What is wrong with one entry of a value: its place in the list, and the code. */
type Fault = readonly [index: number, code: AnswerErrorCode];

/** A value's entries, each with how it is told from another and what is wrong with it alone. */
export interface Entries {
  /** The key of the list in the value. */
  name: string;
  /** What makes each entry the same as another; null for one with a wrong shape. */
  keys: readonly (string | null)[];
  /** What is wrong with the entries that `sound` says yes to. */
  faults: (sound: (index: number) => boolean) => Fault[];
}

/** Whether the keys of a place do not fit together, or it has no text, or not the place it needs. */
function isMisshapen(part: StoredPart, needsPlace = false): boolean {
  const { text, start, end, segment, utterance } = part;
  if (utterance !== undefined && (utterance < 1 || segment !== undefined)) return true;
  if (text === "" || (start === undefined) !== (end === undefined)) return true;
  if (needsPlace && start === undefined) return true;
  return start !== undefined && end !== undefined && (start < 0 || start >= end);
}

/** What tells where a piece is: its place, or its words when it has none. */
function placeKey({ text, start, end, segment, utterance }: StoredPart): unknown[] {
  const where = [segment ?? null, utterance ?? null];
  return start === undefined ? [...where, text] : [...where, start, end];
}

/** The one key a place names its text with; none where the item has a single text. */
const NAMED_BY = { segment: "segment", utterance: "utterance", text: null, none: null } as const;

/** Says what is wrong with a piece's place; each text is measured and taken apart once. */
function placeChecker(rules: OutputRules): (part: StoredPart) => AnswerErrorCode | null {
  const lengths = rules.texts.map(textLength);
  const cut = cutter(rules);
  const key = NAMED_BY[rules.places];
  return (part) => {
    const { text, start, end } = part;
    // Without a place, a turn may be named all the same, and then has to be there.
    if (start === undefined && part.utterance === undefined) return null;
    const isNamed = (["segment", "utterance"] as const).every(
      (each) => (part[each] !== undefined) === (each === key),
    );
    const segment = segmentOf(part, rules.places);
    const length = lengths[segment ?? 0];
    if (!isNamed || length === undefined) return "segment_missing";
    if (start === undefined || end === undefined) return null;
    if (end > length) return "out_of_text";
    return cut({ segment, start, end }) === text ? null : "text_mismatch";
  };
}

/** Names every range that begins before an earlier one of its text has ended. */
function overlaps(
  spans: readonly (StoredPart & { label: string })[],
  placed: readonly number[],
): Fault[] {
  const inOrder = placed
    .flatMap((index) => {
      const { utterance, segment = 0, start = 0, end = 0 } = spans[index] ?? {};
      return [{ index, segment: utterance ?? segment, start, end }];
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
export function entriesOf(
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
export function entryErrors(where: string, { name, keys, faults }: Entries): AnswerError[] {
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
