/**
 * The texts a span control marks up and how a place in them reads: one unnamed
 * text for a single item, one named text per input column for an item pair.
 * The order is the segments' order.
 */
import type { SpanRange } from "./span-rules";
import { positionToIndex } from "./text-positions";

/** One input text's place and name. */
export interface SourceItemName {
  /** Which input column's text it is, from 0; null for a single item's one text. */
  segment: number | null;
  /** Its name, shown above it and beside its positions; null for a single item. */
  name: string | null;
}

/** What a span preview marks up. */
export type SourceText = { kind: "text"; text: string } | { kind: "omitted" };

/** One input text to mark up. */
export interface SourceItem extends SourceItemName {
  /** Its text, or that it could not be brought back. */
  source: SourceText;
}

/** The characters of `range` in its own text; empty when that text was omitted. */
export function textAt(items: readonly SourceItem[], range: SpanRange): string {
  const text = textOf(items, range.segment);
  return text.slice(positionToIndex(text, range.start), positionToIndex(text, range.end));
}

/** The name of `segment`'s text; null for a single item. */
export function nameOf(items: readonly SourceItemName[], segment: number | null): string | null {
  return items.find((item) => item.segment === segment)?.name ?? null;
}

/** The whole text of `segment`; empty when it was omitted. */
export function textOf(items: readonly SourceItem[], segment: number | null): string {
  const source = items.find((item) => item.segment === segment)?.source;
  return source?.kind === "text" ? source.text : "";
}
