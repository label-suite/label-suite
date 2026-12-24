/**
 * What the controls hold and what is stored (annotation-answering ui-design
 * §不是元件的檔案). The stored value is one of the five shapes the data table
 * dictionary defines (§annotation_record 「answer_payload 的結構」): a name a
 * person chose is never a key, a key without a value is left out, and places
 * count characters. #1317 stores it and #1228 reads it.
 */
import type { PlacedText } from "@/components/answer-controls/relation-triples";
import type { SpanRange } from "@/components/answer-controls/span-rules";

import { cutter, segmentOf, whereOf, type PlacedTexts, type Places } from "./dialogue-values";

/** What a stored piece of text without a place may say besides its words. */
interface Spoken {
  /** Which turn of a dialogue it is in, from 1, when that is known; a place has its own. */
  utterance?: number;
}

/** One marked range. */
export interface PlacedSpan extends SpanRange, Spoken {
  /** Its label, or the entity's type. */
  label: string;
  /** The words it was stored with; absent for one marked here, which has the source's. */
  text?: string;
}

/** An entity a stored answer has without a place; it is kept, but it cannot be drawn. */
export interface UnplacedSpan extends Spoken {
  label: string;
  text: string;
  start?: undefined;
}

/** One entry of an answer that marks the text. */
export type AnswerSpan = PlacedSpan | UnplacedSpan;

/** One part of a relation; it may have its text only. */
export interface AnswerPart extends PlacedText, Spoken {
  /** The entity's type it was stored with. */
  label?: string;
}

/** One relation. */
export interface AnswerTriple {
  /** The first argument. */
  e1: AnswerPart;
  /** The words that relate them. */
  rel: AnswerPart;
  /** The second argument. */
  e2: AnswerPart;
  /** Its type; null when none is chosen. */
  type: string | null;
}

/** What one output type's control holds. */
export type AnswerValue = (
  | {
      /** One of the labels, or none. */
      kind: "choice";
      label: string | null;
    }
  | {
      /** The chosen nodes, by id, in the order chosen. */
      kind: "tree";
      selected: readonly string[];
    }
  | {
      /** One score per dimension, in the settings' order; null until it is scored. */
      kind: "scores";
      values: readonly (number | null)[];
    }
  | { kind: "spans"; spans: readonly AnswerSpan[] }
  | { kind: "triples"; triples: readonly AnswerTriple[] }
  | { kind: "text"; text: string }
) & {
  /**
   * It was stored, though with nothing in it. That is not the same as not
   * begun: a reviewer may settle on none at all.
   */
  isStored?: boolean;
};

/** The kinds of values. They are not the names of the controls, nor of the output types. */
export type AnswerKind = AnswerValue["kind"];

/** One node of the label tree. */
export interface AnswerNode {
  /** Its id, unique in the tree. */
  id: string;
  /** The ids from the root down to it. */
  path: readonly string[];
}

/** What the values speak of: the item's texts and the output type's settings. */
export interface AnswerContext extends PlacedTexts {
  /** The label tree's nodes; empty without a tree. */
  nodes: readonly AnswerNode[];
  /** The dimensions' names, in the settings' order. */
  dimensions: readonly string[];
  /** The entities the ends of a relation may be, with their types. */
  entities: readonly PlacedSpan[];
}

/** A piece of the text as it is stored. */
export interface StoredPart {
  text: string;
  label?: string;
  start?: number;
  end?: number;
  segment?: number;
  utterance?: number;
}

/** One relation as it is stored. */
export interface StoredRelation {
  subject: StoredPart;
  relation: StoredPart;
  object: StoredPart;
  type?: string;
}

/** The five shapes. */
export type StoredValue =
  | { paths: string[][] }
  | { scores: { dimension: string; value: number }[] }
  | { spans: (StoredPart & { label: string })[] }
  | { triples: StoredRelation[] }
  | { text: string };

/** The value of a control nobody has touched. */
export function emptyValue(
  kind: AnswerKind,
  { dimensions }: Pick<AnswerContext, "dimensions">,
): AnswerValue {
  switch (kind) {
    case "choice":
      return { kind, label: null };
    case "tree":
      return { kind, selected: [] };
    case "scores":
      return { kind, values: dimensions.map(() => null) };
    case "spans":
      return { kind, spans: [] };
    case "triples":
      return { kind, triples: [] };
    case "text":
      return { kind, text: "" };
  }
}

/** The entries that can be drawn, in order. */
export function placedSpans({ spans }: { spans: readonly AnswerSpan[] }): PlacedSpan[] {
  return spans.filter((span): span is PlacedSpan => span.start !== undefined);
}

/**
 * The answer with other drawn entries. The ones without a place stay, each
 * after the same drawn one as before, so that a mark that is made and taken
 * away again leaves the answer as it was.
 */
export function withPlaced(
  { spans }: { spans: readonly AnswerSpan[] },
  placed: readonly PlacedSpan[],
): AnswerValue {
  const kept = new Set(placed.map(spanKey));
  const others = new Map<number, UnplacedSpan[]>();
  let before = 0;
  for (const span of spans) {
    if (span.start !== undefined) {
      if (kept.has(spanKey(span))) before += 1;
      continue;
    }
    const here = others.get(before) ?? [];
    here.push(span);
    others.set(before, here);
  }
  const all = placed.flatMap((span, index): AnswerSpan[] => [...(others.get(index) ?? []), span]);
  return { kind: "spans", spans: [...all, ...(others.get(placed.length) ?? [])] };
}

function spanKey({ label, ...range }: PlacedSpan): string {
  return `${rangeKey(range)}:${label}`;
}

/** The keys that say where a piece is; a key without a value is left out. */
function storedPlace(
  position: SpanRange | null,
  { utterance }: Spoken,
  places: Places,
): Omit<StoredPart, "text" | "label"> {
  const where = position === null ? {} : { start: position.start, end: position.end };
  return {
    ...where,
    ...(utterance === undefined ? {} : { utterance }),
    ...whereOf(position?.segment ?? null, places),
  };
}

function storedSpan(
  span: AnswerSpan,
  cut: (range: SpanRange) => string,
  places: Places,
): StoredPart & { label: string } {
  if (span.start === undefined) {
    return { label: span.label, text: span.text, ...storedPlace(null, span, places) };
  }
  return {
    label: span.label,
    text: wordsAt(span, span.text, span, cut),
    ...storedPlace(span, span, places),
  };
}

/**
 * The words at a place. The source has them, whatever was stored; the stored
 * ones are kept where the item has no such text.
 */
function wordsAt(
  position: SpanRange,
  stored: string | undefined,
  { utterance }: Spoken,
  cut: (range: SpanRange) => string,
): string {
  const words = utterance === undefined ? cut(position) : "";
  return words === "" ? (stored ?? "") : words;
}

function rangeKey({ segment, start, end }: SpanRange): string {
  return `${String(segment)}:${String(start)}:${String(end)}`;
}

/** The type of the entity at each place, the first one's where there are several. */
function typesByPlace(entities: readonly PlacedSpan[]): Map<string, string> {
  const types = new Map<string, string>();
  for (const entity of entities) {
    const key = rangeKey(entity);
    if (!types.has(key)) types.set(key, entity.label);
  }
  return types;
}

/** A part as it is stored, with the type of the entity at its place, when there is one. */
function storedPart(
  part: AnswerPart,
  cut: (range: SpanRange) => string,
  types: ReadonlyMap<string, string>,
  places: Places,
): StoredPart {
  const { text, position } = part;
  const label = (position === null ? undefined : types.get(rangeKey(position))) ?? part.label;
  return {
    text: position === null ? text : wordsAt(position, text, part, cut),
    ...(label === undefined ? {} : { label }),
    ...storedPlace(position, part, places),
  };
}

/** The value as it is stored; null when nothing of it was begun. */
export function toStored(value: AnswerValue, context: AnswerContext): StoredValue | null {
  const stored = storedValue(value, context);
  return isEmpty(stored) && value.isStored !== true ? null : stored;
}

function isEmpty(stored: StoredValue): boolean {
  return Object.values(stored).every((each: string | unknown[]) => each.length === 0);
}

function storedValue(value: AnswerValue, context: AnswerContext): StoredValue {
  switch (value.kind) {
    case "choice":
      return { paths: value.label === null ? [] : [[value.label]] };
    case "tree":
      return {
        paths: value.selected.flatMap((id) => {
          const node = context.nodes.find((each) => each.id === id);
          return node === undefined ? [] : [[...node.path]];
        }),
      };
    case "scores":
      return {
        scores: context.dimensions.flatMap((dimension, index) => {
          const score = value.values[index] ?? null;
          return score === null ? [] : [{ dimension, value: score }];
        }),
      };
    case "spans": {
      const cut = cutter(context);
      return { spans: value.spans.map((span) => storedSpan(span, cut, context.places)) };
    }
    case "triples": {
      const cut = cutter(context);
      const { places } = context;
      const types = typesByPlace(context.entities);
      return {
        triples: value.triples.map(({ e1, rel, e2, type }) => ({
          subject: storedPart(e1, cut, types, places),
          relation: storedPart(rel, cut, new Map(), places),
          object: storedPart(e2, cut, types, places),
          ...(type === null ? {} : { type }),
        })),
      };
    }
    case "text":
      return { text: value.text };
  }
}

/** The turn a stored piece names, unless its place says it already. */
function spokenOf({ start, utterance }: StoredPart, places: Places): Spoken {
  const isSaid = start !== undefined && places === "utterance";
  return utterance === undefined || isSaid ? {} : { utterance };
}

function placeOf(part: StoredPart, places: Places): SpanRange | null {
  const { start, end } = part;
  if (start === undefined || end === undefined) return null;
  return { segment: segmentOf(part, places), start, end };
}

function placedText(part: StoredPart, places: Places): AnswerPart {
  const { text, label } = part;
  return {
    text,
    position: placeOf(part, places),
    ...(label === undefined ? {} : { label }),
    ...spokenOf(part, places),
  };
}

/** Reads one kind out of a stored value; null when it has another shape. */
type Reader = (stored: StoredValue, context: AnswerContext) => AnswerValue | null;

const READERS: Readonly<Record<AnswerKind, Reader>> = {
  choice: (stored) =>
    "paths" in stored ? { kind: "choice", label: stored.paths[0]?.at(-1) ?? null } : null,
  tree: (stored) =>
    "paths" in stored
      ? { kind: "tree", selected: stored.paths.flatMap((path) => path.slice(-1)) }
      : null,
  scores: (stored, { dimensions }) => {
    if (!("scores" in stored)) return null;
    const byName = new Map(stored.scores.map(({ dimension, value }) => [dimension, value]));
    return { kind: "scores", values: dimensions.map((name) => byName.get(name) ?? null) };
  },
  spans: (stored, { places }) =>
    "spans" in stored
      ? {
          kind: "spans",
          spans: stored.spans.map((span) => {
            const { label, text } = span;
            const place = placeOf(span, places);
            const said = { label, text, ...spokenOf(span, places) };
            return place === null ? said : { ...place, ...said };
          }),
        }
      : null,
  triples: (stored, { places }) =>
    "triples" in stored
      ? {
          kind: "triples",
          triples: stored.triples.map(({ subject, relation, object, type }) => ({
            e1: placedText(subject, places),
            rel: placedText(relation, places),
            e2: placedText(object, places),
            type: type ?? null,
          })),
        }
      : null,
  text: (stored) => ("text" in stored ? { kind: "text", text: stored.text } : null),
};

/** The value a control starts with from a stored one; empty from none or from another shape. */
export function fromStored(
  kind: AnswerKind,
  stored: StoredValue | null,
  context: AnswerContext,
): AnswerValue {
  if (stored === null) return emptyValue(kind, context);
  const read = READERS[kind](stored, context);
  if (read === null) return emptyValue(kind, context);
  return isEmpty(stored) ? { ...read, isStored: true } : read;
}

function keyPart({ text, position, utterance }: AnswerPart): unknown {
  const said = utterance ?? null;
  if (position === null) return [said, text];
  return [said, position.segment, position.start, position.end];
}

/** What makes two relations the same one: the places, or the words where there is none, and the type. */
export function relationKey({ e1, rel, e2, type }: AnswerTriple): string {
  return JSON.stringify([keyPart(e1), keyPart(rel), type, keyPart(e2)]);
}
