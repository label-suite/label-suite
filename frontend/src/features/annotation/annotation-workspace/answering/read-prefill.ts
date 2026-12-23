/**
 * Turns the prefill of one output type into what its control starts with
 * (annotation-answering system-design §畫面用這些資料時要守的). The platform
 * gives the values as the data has them, so whether one may be brought in is
 * decided here: a place that is not in the text or that overlaps an earlier
 * one is left out and told by its place; a value the settings do not have is
 * left out and only counted. Neither ever carries a label or a text (Hard
 * Rule 6).
 */
import {
  positionProblem,
  type PositionProblem,
} from "@/components/answer-controls/prefill-position";
import type { PlacedText } from "@/components/answer-controls/relation-triples";
import { rangesIntersect, type SpanRange } from "@/components/answer-controls/span-rules";
import { textLength } from "@/components/answer-controls/text-positions";

import {
  cutter,
  emptyValue,
  relationKey,
  type AnswerKind,
  type AnswerNode,
  type AnswerSpan,
  type AnswerTriple,
  type AnswerValue,
} from "./answer-values";
import type {
  PrefillPartData,
  PrefillPositionData,
  PrefillTripleData,
  PrefillValueData,
} from "./answering-data";

/** A dimension's name and range; its step does not matter to a prefill. */
export interface ScoredDimension {
  /** Its name. */
  name: string;
  /** The smallest score. */
  min: number;
  /** The largest score. */
  max: number;
}

/** What a prefill is compared with: the item's texts and the output type's settings. */
export interface OutputRules {
  /** The item's texts; a segment is the index. */
  texts: readonly string[];
  /** Whether the item is a pair, so that a place has to say which text it is in. */
  isPair: boolean;
  /** The labels to choose from, or the types of a range. */
  labels: readonly string[];
  /** The label tree's nodes. */
  nodes: readonly AnswerNode[];
  /** The most nodes, or the most characters; 0 for no limit. */
  limit: number;
  /** The dimensions, in the settings' order. */
  dimensions: readonly ScoredDimension[];
  /** The types a relation may have. */
  relationTypes: readonly string[];
  /** Whether two ranges may share characters. */
  allowsOverlap: boolean;
}

/** One pre-annotation that was left out for its place. */
export interface SkippedPrefill {
  /** Why. */
  reason: PositionProblem | "overlap";
  /** Which text of a pair it says it is in; null when it is not a pair or does not say. */
  segment: number | null;
  /** Its first character. */
  start: number;
  /** One past its last character. */
  end: number;
}

/** What a control starts with. */
export interface PrefillStart {
  /** Its value. */
  value: AnswerValue;
  /** A score out of its range by dimension, which has to be given again; null for every other. */
  refusedScores: readonly (number | null)[];
  /** The pre-annotations left out for their places, in the data's order. */
  skipped: readonly SkippedPrefill[];
  /** How many do not match the settings. */
  mismatched: number;
}

type Rest = Partial<Omit<PrefillStart, "value">>;

function starting(value: AnswerValue, rules: OutputRules, rest: Rest = {}): PrefillStart {
  const refusedScores = rules.dimensions.map(() => null);
  return { value, refusedScores, skipped: [], mismatched: 0, ...rest };
}

function readChoice(label: string, rules: OutputRules): PrefillStart {
  return rules.labels.includes(label)
    ? starting({ kind: "choice", label }, rules)
    : starting({ kind: "choice", label: null }, rules, { mismatched: 1 });
}

function readText(text: string, rules: OutputRules): PrefillStart {
  return rules.limit <= 0 || textLength(text) <= rules.limit
    ? starting({ kind: "text", text }, rules)
    : starting({ kind: "text", text: "" }, rules, { mismatched: 1 });
}

/** Chooses the nodes that are there; more of them than the limit are not chosen at all. */
function readNodes(ids: readonly (string | null)[], rules: OutputRules): PrefillStart {
  const selected = [...new Set(ids.filter((id) => id !== null))];
  if (rules.limit > 0 && selected.length > rules.limit) {
    return starting({ kind: "tree", selected: [] }, rules, { mismatched: 1 });
  }
  const mismatched = ids.filter((id) => id === null).length;
  return starting({ kind: "tree", selected }, rules, { mismatched });
}

function nodeAt(path: readonly string[], nodes: readonly AnswerNode[]): string | null {
  const found = nodes.find(
    (node) => node.path.length === path.length && node.path.every((id, i) => id === path[i]),
  );
  return found?.id ?? null;
}

/** A score per dimension; one out of range is neither taken nor moved to the bound. */
function readScores(given: readonly (number | null)[], rules: OutputRules, mismatched: number) {
  const fits = given.map((score, index) => {
    const range = rules.dimensions[index];
    return score !== null && range !== undefined && range.min <= score && score <= range.max;
  });
  return starting(
    { kind: "scores", values: given.map((score, i) => (fits[i] === true ? score : null)) },
    rules,
    { refusedScores: given.map((score, i) => (fits[i] === true ? null : score)), mismatched },
  );
}

function readNumberMap(
  given: readonly { name: string; value: number }[],
  rules: OutputRules,
): PrefillStart {
  const byName = new Map(given.map(({ name, value }) => [name, value]));
  const names = new Set(rules.dimensions.map(({ name }) => name));
  const scores = rules.dimensions.map(({ name }) => byName.get(name) ?? null);
  const unknown = given.filter(({ name }) => !names.has(name)).length;
  const missing = scores.filter((score) => score === null).length;
  return readScores(scores, rules, unknown + missing);
}

/** Looks at places one after the other, and remembers the ones left out. */
class Places {
  readonly skipped: SkippedPrefill[] = [];
  private readonly lengths: number[];
  private readonly rules: OutputRules;

  constructor(rules: OutputRules) {
    this.rules = rules;
    this.lengths = rules.texts.map(textLength);
  }

  /** The place as the controls use it: only a pair says which text. */
  range({ segment, start, end }: PrefillPositionData): SpanRange {
    return { segment: this.rules.isPair ? segment : null, start, end };
  }

  /** Whether the place may be used; one that may not is remembered with its reason. */
  allows(position: PrefillPositionData): boolean {
    const reason = positionProblem(position, this.lengths);
    if (reason !== null) this.skip(reason, position);
    return reason === null;
  }

  skip(reason: SkippedPrefill["reason"], position: PrefillPositionData): void {
    this.skipped.push({ reason, ...this.range(position) });
  }
}

/** Takes each range and label once; whether ranges share characters does not matter. */
class KnownSpans {
  private readonly keys = new Set<string>();

  /** Whether the span is a new one. */
  add({ segment, start, end, label }: AnswerSpan): boolean {
    const before = this.keys.size;
    this.keys.add(JSON.stringify([segment, start, end, label]));
    return this.keys.size > before;
  }
}

/**
 * Takes ranges that share no character with an earlier one of the same text.
 * They are kept in order, so an item with tens of thousands opens at once.
 */
class ApartSpans {
  private readonly bySegment = new Map<number | null, SpanRange[]>();

  /** Whether the span shares nothing with those taken before. */
  add(span: AnswerSpan): boolean {
    const taken = this.bySegment.get(span.segment) ?? [];
    this.bySegment.set(span.segment, taken);
    let low = 0;
    let high = taken.length;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if ((taken[middle]?.start ?? 0) < span.start) low = middle + 1;
      else high = middle;
    }
    if (
      [taken[low - 1], taken[low]].some((each) => each !== undefined && rangesIntersect(each, span))
    )
      return false;
    taken.splice(low, 0, span);
    return true;
  }
}

function readSpans(
  given: readonly (PrefillPositionData & { label: string })[],
  rules: OutputRules,
): PrefillStart {
  const places = new Places(rules);
  const labels = new Set(rules.labels);
  const taken = rules.allowsOverlap ? new KnownSpans() : new ApartSpans();
  const spans: AnswerSpan[] = [];
  let mismatched = 0;
  for (const item of given) {
    if (!places.allows(item)) continue;
    if (!labels.has(item.label)) {
      mismatched += 1;
      continue;
    }
    const span = { ...places.range(item), label: item.label };
    if (taken.add(span)) spans.push(span);
    else if (!rules.allowsOverlap) places.skip("overlap", item);
  }
  return starting({ kind: "spans", spans }, rules, { skipped: places.skipped, mismatched });
}

function readTriples(given: readonly PrefillTripleData[], rules: OutputRules): PrefillStart {
  const places = new Places(rules);
  const cut = cutter(rules);
  const types = new Set(rules.relationTypes);
  /** The words at the part's place; without a place, the ones the data has. */
  const read = ({ text, position }: PrefillPartData): PlacedText => {
    if (position === null) return { text, position: null };
    const range = places.range(position);
    return { text: cut(range), position: range };
  };
  const triples = new Map<string, AnswerTriple>();
  let mismatched = 0;
  for (const { first, relation, second, relationType } of given) {
    const parts = [first, relation, second];
    if (!parts.every(({ position }) => position === null || places.allows(position))) continue;
    const [e1, rel, e2] = [read(first), read(relation), read(second)];
    const known = relationType === null || types.has(relationType);
    // An answer cannot be stored with a part that has no text.
    const blank = [e1, rel, e2].some(({ text }) => text === "");
    if (blank || !known) mismatched += 1;
    if (blank) continue;
    const triple = { e1, rel, e2, type: known ? relationType : null };
    const key = relationKey(triple);
    if (!triples.has(key)) triples.set(key, triple);
  }
  return starting({ kind: "triples", triples: [...triples.values()] }, rules, {
    skipped: places.skipped,
    mismatched,
  });
}

/** The kinds of values each shape can fill; an empty list fills none. */
const FILLS: Readonly<Record<PrefillValueData["shape"], readonly AnswerKind[]>> = {
  label: ["choice", "text"],
  label_list: ["tree"],
  label_paths: ["tree"],
  number: ["scores"],
  number_map: ["scores"],
  spans: ["spans"],
  triples: ["triples"],
  empty: [],
};

/** Reads a value by its shape, for a kind it can fill. */
function readValue(
  kind: AnswerKind,
  given: Exclude<PrefillValueData, { shape: "empty" }>,
  rules: OutputRules,
): PrefillStart {
  switch (given.shape) {
    case "label":
      return kind === "choice" ? readChoice(given.value, rules) : readText(given.value, rules);
    case "label_list": {
      const ids = new Set(rules.nodes.map(({ id }) => id));
      return readNodes(
        given.value.map((label) => (ids.has(label) ? label : null)),
        rules,
      );
    }
    case "label_paths":
      return readNodes(
        given.value.map((path) => nodeAt(path, rules.nodes)),
        rules,
      );
    case "number":
      return readScores([given.value], rules, 0);
    case "number_map":
      return readNumberMap(given.value, rules);
    case "spans":
      return readSpans(given.value, rules);
    case "triples":
      return readTriples(given.value, rules);
  }
}

/**
 * What a control starts with.
 *
 * @param kind The kind of value the control holds.
 * @param given The prefill of its output type; null when there is none. Why there is none is
 *   not known here, and an item whose list is empty starts the same way.
 * @param rules The item's texts and the output type's settings.
 */
export function readPrefill(
  kind: AnswerKind,
  given: PrefillValueData | null,
  rules: OutputRules,
): PrefillStart {
  if (given === null || given.shape === "empty" || !FILLS[given.shape].includes(kind)) {
    const dimensions = rules.dimensions.map(({ name }) => name);
    return starting(emptyValue(kind, { dimensions }), rules);
  }
  return readValue(kind, given, rules);
}
