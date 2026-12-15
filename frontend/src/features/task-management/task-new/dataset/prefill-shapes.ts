/**
 * The shape of one output-column value, for the dataset prefill (design D6;
 * clarification Q16). Runs in the Worker. A string is `label` (the page treats
 * `label` and `text` as one candidate set); a span is `{ start, end, label }`;
 * a triple is `{ e1, rel, e2, relation_type? }` or `{ subj, rel, obj,
 * relation_type? }` with both ends `{ start, end, text }`. Positions only have
 * to be finite numbers here: whether they are integers, ordered and inside the
 * text is checked on the page (design D7). Anything else is `unknown`: it
 * matches no output type and is no error.
 */
import type { PrefillShape } from "@/api/generated/label-suite.schemas";

import { isMissingValue } from "./field-profile";
import { isPlainObject } from "./record-source";

/** One span of a value. */
export interface PrefillSpan {
  /** Where it starts, a JavaScript string index. */
  start: number;
  /** Where it ends, exclusive. */
  end: number;
  /** Its label. */
  label: string;
}

/** One end of a triple. */
export interface PrefillEnd {
  /** Where it starts, a JavaScript string index. */
  start: number;
  /** Where it ends, exclusive. */
  end: number;
  /** Its text as the dataset writes it. */
  text: string;
}

/** One triple, with `subj` and `obj` read as `e1` and `e2`. */
export interface PrefillTriple {
  /** The first end. */
  e1: PrefillEnd;
  /** The relation. */
  rel: string;
  /** The second end. */
  e2: PrefillEnd;
  /** The semantic type, only when it is a non-empty string. */
  relationType: string | null;
}

/** A value of a recognised shape, as the first-record preview needs it. */
export type PrefillValue =
  | { shape: "label"; value: string }
  | { shape: "number"; value: number }
  | { shape: "label_list"; value: string[] }
  | { shape: "label_paths"; value: string[][] }
  | { shape: "spans"; value: PrefillSpan[] }
  | { shape: "triples"; value: PrefillTriple[] }
  | { shape: "number_map"; value: [string, number][] };

/**
 * What one value is: a recognised value; a label list or paths with a segment
 * that is not a string, or a path that is empty (`bad`); a list mixing flat
 * labels and paths (`mixed_lists`); or `unknown`.
 */
export type ClassifiedValue =
  | PrefillValue
  | { shape: "label_list" | "label_paths"; bad: "non_string_segment" | "not_from_root" }
  | { shape: "mixed_lists" }
  | { shape: "unknown" };

/** The shapes a Worker reports; `text` never, as strings are `label`. */
export type ReportedShape = Exclude<PrefillShape, "text">;

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function asSpan(item: unknown): PrefillSpan | null {
  if (!isPlainObject(item)) return null;
  const { start, end, label } = item;
  return finite(start) && finite(end) && typeof label === "string" ? { start, end, label } : null;
}

function asEnd(item: unknown): PrefillEnd | null {
  if (!isPlainObject(item)) return null;
  const { start, end, text } = item;
  return finite(start) && finite(end) && typeof text === "string" ? { start, end, text } : null;
}

function asTriple(item: unknown): PrefillTriple | null {
  if (!isPlainObject(item) || typeof item.rel !== "string") return null;
  const first = Object.hasOwn(item, "e1") ? item.e1 : item.subj;
  const second = Object.hasOwn(item, "e1") ? item.e2 : item.obj;
  const e1 = asEnd(first);
  const e2 = asEnd(second);
  if (e1 === null || e2 === null) return null;
  const type = item.relation_type;
  const relationType = typeof type === "string" && type.trim() !== "" ? type : null;
  return { e1, rel: item.rel, e2, relationType };
}

function every<T>(items: readonly unknown[], read: (item: unknown) => T | null): T[] | null {
  const found: T[] = [];
  for (const item of items) {
    const value = read(item);
    if (value === null) return null;
    found.push(value);
  }
  return found;
}

function paths(items: readonly unknown[][]): ClassifiedValue {
  if (items.some((path) => path.length === 0))
    return { shape: "label_paths", bad: "not_from_root" };
  const value = items.map((path) =>
    path.filter((step): step is string => typeof step === "string"),
  );
  if (value.some((path, i) => path.length !== items[i]?.length)) {
    return { shape: "label_paths", bad: "non_string_segment" };
  }
  return { shape: "label_paths", value };
}

function objects(items: readonly unknown[]): ClassifiedValue {
  const spans = every(items, asSpan);
  if (spans !== null) return { shape: "spans", value: spans };
  const triples = every(items, asTriple);
  return triples === null ? { shape: "unknown" } : { shape: "triples", value: triples };
}

function list(items: readonly unknown[]): ClassifiedValue {
  const nested = items.filter((item): item is unknown[] => Array.isArray(item));
  if (nested.length === items.length) return paths(nested);
  if (nested.length > 0) return { shape: "mixed_lists" };
  if (items.every((item): item is string => typeof item === "string")) {
    return { shape: "label_list", value: [...items] };
  }
  if (items.every(isPlainObject)) return objects(items);
  if (items.some(isPlainObject)) return { shape: "unknown" };
  return { shape: "label_list", bad: "non_string_segment" };
}

function numberMap(value: Readonly<Record<string, unknown>>): ClassifiedValue {
  const entries = Object.entries(value);
  const numbers = entries.filter((entry): entry is [string, number] => finite(entry[1]));
  return numbers.length === entries.length
    ? { shape: "number_map", value: numbers }
    : { shape: "unknown" };
}

/**
 * The shape of one value; null when it is a missing value (absent, null, a
 * blank string, an empty list or object), which every shape skips.
 */
export function classifyValue(value: unknown): ClassifiedValue | null {
  if (isMissingValue(value)) return null;
  if (typeof value === "string") return { shape: "label", value };
  if (finite(value)) return { shape: "number", value };
  if (Array.isArray(value)) return list(value);
  if (isPlainObject(value)) return numberMap(value);
  return { shape: "unknown" };
}
