/**
 * What the controls hold and what is stored (annotation-answering ui-design
 * §不是元件的檔案). The stored value is one of the five shapes the data table
 * dictionary defines (§annotation_record 「answer_payload 的結構」): a name a
 * person chose is never a key, a key without a value is left out, and places
 * count characters. #1317 stores it and #1228 reads it.
 */
import type { PlacedText } from "@/components/answer-controls/relation-triples";
import { sameRange, type SpanRange } from "@/components/answer-controls/span-rules";

/** One marked range. */
export interface AnswerSpan extends SpanRange {
  /** Its label, or the entity's type. */
  label: string;
}

/** One relation; each part may have its text only. */
export interface AnswerTriple {
  /** The first argument. */
  e1: PlacedText;
  /** The words that relate them. */
  rel: PlacedText;
  /** The second argument. */
  e2: PlacedText;
  /** Its type; null when none is chosen. */
  type: string | null;
}

/** What one output type's control holds. */
export type AnswerValue =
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
  | { kind: "text"; text: string };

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
export interface AnswerContext {
  /** The item's texts; a span's segment is the index. */
  texts: readonly string[];
  /** Whether the item is a pair, so that a place says which text it is in. */
  isPair: boolean;
  /** The label tree's nodes; empty without a tree. */
  nodes: readonly AnswerNode[];
  /** The dimensions' names, in the settings' order. */
  dimensions: readonly string[];
  /** The entities the ends of a relation may be, with their types. */
  entities: readonly AnswerSpan[];
}

/** A piece of the text as it is stored. */
export interface StoredPart {
  text: string;
  label?: string;
  start?: number;
  end?: number;
  segment?: number;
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

/** Cuts ranges out of the texts; each text is taken apart once, however many ranges there are. */
export function cutter({
  texts,
  isPair,
}: Pick<AnswerContext, "texts" | "isPair">): (range: SpanRange) => string {
  const characters = new Map<number, string[]>();
  return ({ segment, start, end }) => {
    const index = isPair ? (segment ?? 0) : 0;
    const known = characters.get(index) ?? Array.from(texts[index] ?? "");
    characters.set(index, known);
    return known.slice(start, end).join("");
  };
}

function storedPlace({ segment, start, end }: SpanRange): Omit<StoredPart, "text"> {
  return { start, end, ...(segment === null ? {} : { segment }) };
}

/** A part as it is stored; its words are the ones at its place, when it has one. */
function storedPart(
  { text, position }: PlacedText,
  cut: (range: SpanRange) => string,
  entities: readonly AnswerSpan[],
): StoredPart {
  if (position === null) return { text };
  const label = entities.find((entity) => sameRange(entity, position))?.label;
  return {
    text: cut(position),
    ...(label === undefined ? {} : { label }),
    ...storedPlace(position),
  };
}

/** The value as it is stored; null when there is nothing to store yet. */
export function toStored(value: AnswerValue, context: AnswerContext): StoredValue | null {
  switch (value.kind) {
    case "choice":
      return value.label === null ? null : { paths: [[value.label]] };
    case "tree": {
      const paths = value.selected.flatMap((id) => {
        const node = context.nodes.find((each) => each.id === id);
        return node === undefined ? [] : [[...node.path]];
      });
      return paths.length === 0 ? null : { paths };
    }
    case "scores": {
      const scores = context.dimensions.flatMap((dimension, index) => {
        const score = value.values[index] ?? null;
        return score === null ? [] : [{ dimension, value: score }];
      });
      return scores.length === 0 ? null : { scores };
    }
    case "spans": {
      if (value.spans.length === 0) return null;
      const cut = cutter(context);
      return {
        spans: value.spans.map((span) => ({
          label: span.label,
          text: cut(span),
          ...storedPlace(span),
        })),
      };
    }
    case "triples": {
      if (value.triples.length === 0) return null;
      const cut = cutter(context);
      return {
        triples: value.triples.map(({ e1, rel, e2, type }) => ({
          subject: storedPart(e1, cut, context.entities),
          relation: storedPart(rel, cut, []),
          object: storedPart(e2, cut, context.entities),
          ...(type === null ? {} : { type }),
        })),
      };
    }
    case "text":
      return value.text === "" ? null : { text: value.text };
  }
}

function placeOf({ start, end, segment }: StoredPart): SpanRange | null {
  if (start === undefined || end === undefined) return null;
  return { segment: segment ?? null, start, end };
}

function placedText(part: StoredPart): PlacedText {
  return { text: part.text, position: placeOf(part) };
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
  // Every range an annotator marks has its place; one without cannot be drawn.
  spans: (stored) =>
    "spans" in stored
      ? {
          kind: "spans",
          spans: stored.spans.flatMap((span) => {
            const place = placeOf(span);
            return place === null ? [] : [{ ...place, label: span.label }];
          }),
        }
      : null,
  triples: (stored) =>
    "triples" in stored
      ? {
          kind: "triples",
          triples: stored.triples.map(({ subject, relation, object, type }) => ({
            e1: placedText(subject),
            rel: placedText(relation),
            e2: placedText(object),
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
  const read = stored === null ? null : READERS[kind](stored, context);
  return read ?? emptyValue(kind, context);
}

function keyPart({ text, position }: PlacedText): unknown {
  return position === null ? text : [position.segment, position.start, position.end];
}

/** What makes two relations the same one: the places, or the words where there is none, and the type. */
export function relationKey({ e1, rel, e2, type }: AnswerTriple): string {
  return JSON.stringify([keyPart(e1), keyPart(rel), type, keyPart(e2)]);
}
