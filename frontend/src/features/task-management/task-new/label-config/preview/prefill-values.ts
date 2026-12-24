/**
 * What each preview starts from in a prefilled value (ui-design §從資料集帶入;
 * spec task-label-config 「從資料集帶入預設值」), read by shape only (Hard
 * Rule 5). A value of another shape, or none, starts the preview empty.
 */
import { placed, type TextSlot, type Triple } from "@/components/answer-controls/relation-triples";
import type { SpanRange } from "@/components/answer-controls/span-rules";

import type { PrefillPosition, PrefillValue } from "../../dataset/prefill-scan";

/** One prefilled span: a range and its label. */
export interface PrefilledSpan extends SpanRange {
  /** Its label. */
  label: string;
}

/**
 * A checked position as the previews keep it: its text is a number or none.
 * The position check leaves no `invalid` one, so reading it as none only
 * narrows the type.
 */
export function prefilledRange({ segment, start, end }: PrefillPosition): SpanRange {
  return { segment: typeof segment === "number" ? segment : null, start, end };
}

/** The spans of a `spans` value, positions already checked (design D7). */
export function prefilledSpans(value: PrefillValue | null | undefined): PrefilledSpan[] {
  return value?.shape === "spans"
    ? value.value.map((span) => ({ ...prefilledRange(span), label: span.label }))
    : [];
}

/** The string of a `label` value, the answer or the one label to preselect. */
export function prefilledText(value: PrefillValue | null | undefined): string | null {
  return value?.shape === "label" ? value.value : null;
}

/**
 * The node ids a multi-label value selects: a flat list's labels, or each
 * path's last segment (the tree's ids are the path segments).
 */
export function prefilledSelection(value: PrefillValue | null | undefined): string[] {
  if (value?.shape === "label_list") return [...value.value];
  if (value?.shape === "label_paths")
    return value.value.flatMap((path) => {
      const last = path.at(-1);
      return last === undefined ? [] : [last];
    });
  return [];
}

/**
 * Each dimension's starting value: a `number` value for the one dimension,
 * a `number_map` value by dimension name; empty for anything else.
 */
export function prefilledNumbers(value: PrefillValue | null | undefined): {
  single: number | null;
  byName: ReadonlyMap<string, number>;
} {
  return {
    single: value?.shape === "number" ? value.value : null,
    byName: new Map(value?.shape === "number_map" ? value.value : []),
  };
}

/** One prefilled triple: its two ends always have a place, its relation may not. */
export interface PrefilledTriple extends Omit<Triple, "e1" | "e2"> {
  /** The first argument. */
  e1: TextSlot;
  /** The second argument. */
  e2: TextSlot;
}

/** The triples a prefilled value brings; none for any other shape. */
export function prefilledTriples(value: PrefillValue | null | undefined): PrefilledTriple[] {
  if (value?.shape !== "triples") return [];
  return value.value.map((triple) => ({
    e1: { ...prefilledRange(triple.e1), text: triple.e1.text },
    rel: {
      text: triple.rel.text,
      position: triple.rel.position === null ? null : prefilledRange(triple.rel.position),
    },
    e2: { ...prefilledRange(triple.e2), text: triple.e2.text },
    type: triple.relationType,
  }));
}

/** Prefilled triples as the relation control takes them. */
export function asTriples(triples: readonly PrefilledTriple[]): Triple[] {
  return triples.map(({ e1, e2, ...rest }) => ({ ...rest, e1: placed(e1), e2: placed(e2) }));
}
