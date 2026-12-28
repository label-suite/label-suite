/**
 * Turns the prefill of one output type into what its control starts with
 * (annotation-answering system-design §畫面用這些資料時要守的). The platform
 * gives the values as the data has them, so whether one may be brought in is
 * decided here: a place that is not in the text or that overlaps an earlier
 * one is left out and told by its place; a value the settings do not have is
 * left out and only counted. Neither ever carries a label or a text (Hard
 * Rule 6).
 */
import type {
  AnnotationWorkspacePrefillData,
  PrefillPartData,
  PrefillSpanData,
  PrefillTripleData,
} from "@/api/generated/label-suite.schemas";
import type { PositionProblem } from "@/components/answer-controls/prefill-position";
import { type SpanRange } from "@/components/answer-controls/span-rules";
import { textLength } from "@/components/answer-controls/text-positions";

import {
  emptyValue,
  relationKey,
  type AnswerKind,
  type AnswerNode,
  type AnswerPart,
  type AnswerSpan,
  type PlacedSpan,
  type AnswerTriple,
  type AnswerValue,
} from "./answer-values";
import { hasPlace, namedTurn, wordFinder } from "./dialogue-prefill";
import { cutter, placeProblem, segmentOf, type PlacedTexts } from "./dialogue-values";

/** What an output type is prefilled with, told apart by its shape. */
export type PrefillValueData = AnnotationWorkspacePrefillData["value"];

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
export interface OutputRules extends PlacedTexts {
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
  /** Why. In a dialogue, a place that does not say its text misses its turn. */
  reason: PositionProblem | "missingTurn" | "overlap";
  /** Which text it says it is in; null when there is one only or it does not say. */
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

/**
 * Chooses the nodes that are there, and counts each one that is not. More of
 * them than the limit are not chosen at all, which counts as one more.
 */
function readNodes(ids: readonly (string | null)[], rules: OutputRules): PrefillStart {
  const selected = [...new Set(ids.filter((id) => id !== null))];
  const unknown = ids.filter((id) => id === null).length;
  if (rules.limit > 0 && selected.length > rules.limit) {
    return starting({ kind: "tree", selected: [] }, rules, { mismatched: unknown + 1 });
  }
  return starting({ kind: "tree", selected }, rules, { mismatched: unknown });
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

/** A place as the data gives it: a part of a pair from 0, or a turn of a dialogue from 1. */
interface GivenPlace {
  segment: number | null;
  utterance: number | null;
  start: number;
  end: number;
}

/** Looks at places one after the other, and remembers the ones left out. */
class Places {
  readonly skipped: SkippedPrefill[] = [];
  readonly lengths: readonly number[];
  private readonly rules: OutputRules;

  constructor(rules: OutputRules) {
    this.rules = rules;
    this.lengths = rules.texts.map(textLength);
  }

  /** The place as the controls use it: one text needs no name. */
  range({ segment, utterance, start, end }: GivenPlace): SpanRange {
    const { places } = this.rules;
    const named = { segment: segment ?? undefined, utterance: utterance ?? undefined };
    return { segment: places === "text" ? null : segmentOf(named, places), start, end };
  }

  /** Whether the place may be used; one that may not is remembered with its reason. */
  allows(range: SpanRange): boolean {
    const { places } = this.rules;
    const reason = placeProblem(range, this.lengths, places);
    if (reason === null) return true;
    this.skip(
      places === "utterance" && reason === "missingSegment" ? "missingTurn" : reason,
      range,
    );
    return false;
  }

  skip(reason: SkippedPrefill["reason"], { segment, start, end }: SpanRange): void {
    this.skipped.push({ reason, segment, start, end });
  }
}

/** Takes each range and label once; whether ranges share characters does not matter. */
class KnownSpans {
  private readonly keys = new Set<string>();

  /** Whether the span is a new one. */
  add({ segment, start, end, label }: PlacedSpan): boolean {
    const before = this.keys.size;
    this.keys.add(JSON.stringify([segment, start, end, label]));
    return this.keys.size > before;
  }
}

/** How many characters are looked at together. */
const BLOCK = 256;

/** The characters of one text that are taken, and the blocks that have such a one. */
interface TakenText {
  characters: Uint8Array;
  blocks: Uint8Array;
}

/**
 * Takes ranges that share no character with an earlier one of the same text.
 * It remembers the characters and not the ranges, so a whole record of ranges
 * opens at once in whatever order they come.
 */
class ApartSpans {
  private readonly texts: TakenText[];

  constructor(lengths: readonly number[]) {
    this.texts = lengths.map((length) => ({
      characters: new Uint8Array(length),
      blocks: new Uint8Array(Math.ceil(length / BLOCK)),
    }));
  }

  /** Whether the span shares nothing with those taken before. */
  add({ segment, start, end }: SpanRange): boolean {
    const text = this.texts[segment ?? 0];
    if (text === undefined || !isFree(text, start, end)) return false;
    text.characters.fill(1, start, end);
    text.blocks.fill(1, Math.floor(start / BLOCK), Math.floor((end - 1) / BLOCK) + 1);
    return true;
  }
}

function isFree({ characters, blocks }: TakenText, start: number, end: number): boolean {
  let at = start;
  while (at < end) {
    if (at % BLOCK === 0 && at + BLOCK <= end) {
      if (blocks[at / BLOCK] === 1) return false;
      at += BLOCK;
    } else {
      if (characters[at] === 1) return false;
      at += 1;
    }
  }
  return true;
}

function readSpans(given: readonly PrefillSpanData[], rules: OutputRules): PrefillStart {
  const places = new Places(rules);
  const labels = new Set(rules.labels);
  const find = wordFinder(given, labels, rules);
  const taken = rules.allowsOverlap ? new KnownSpans() : new ApartSpans(places.lengths);
  const unplaced = new Set<string>();
  const spans: AnswerSpan[] = [];
  let mismatched = 0;
  for (const item of given) {
    const range = hasPlace(item) ? places.range(item) : null;
    if (range !== null && !places.allows(range)) continue;
    const { label } = item;
    const text = item.text ?? "";
    // An answer cannot be stored with a mark that has neither a place nor words.
    if (!labels.has(label) || (range === null && text === "")) {
      mismatched += 1;
      continue;
    }
    const place = range ?? find(text);
    if (place === undefined) {
      const kept = { label, text, ...namedTurn(item.utterance, rules) };
      const key = JSON.stringify([label, text, kept.utterance]);
      if (!unplaced.has(key)) spans.push(kept);
      unplaced.add(key);
      continue;
    }
    const span = { ...place, label };
    if (taken.add(span)) spans.push(span);
    else if (!rules.allowsOverlap) places.skip("overlap", span);
  }
  return starting({ kind: "spans", spans }, rules, { skipped: places.skipped, mismatched });
}

function readTriples(given: readonly PrefillTripleData[], rules: OutputRules): PrefillStart {
  const places = new Places(rules);
  const cut = cutter(rules);
  const types = new Set(rules.relationTypes);
  const triples = new Map<string, AnswerTriple>();
  let mismatched = 0;
  for (const { first, relation, second, relationType } of given) {
    const parts = [first, relation, second].map((part) => rangeOfPart(part, places));
    if (!parts.every((range) => range === null || places.allows(range))) continue;
    /** The words at the part's place; without a place, the ones the data has. */
    const read = ({ text, utterance }: PrefillPartData, index: number): AnswerPart => {
      const position = parts[index] ?? null;
      return position === null
        ? { text, position, ...namedTurn(utterance, rules) }
        : { text: cut(position), position };
    };
    const [e1, rel, e2] = [read(first, 0), read(relation, 1), read(second, 2)];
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

function rangeOfPart({ position, utterance }: PrefillPartData, places: Places): SpanRange | null {
  return position === null ? null : places.range({ ...position, utterance });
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
