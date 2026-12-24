/**
 * Sequence tagging never overlaps (spec 03-02 §邊界情況「圈選的範圍和既有的序列標註相交」
 * 「相鄰但不相交」「完全落在既有標記之內」). Offsets are half-open character
 * ranges (ADR-006 D3), so a span ending where the next starts does not touch it.
 */

/** A half-open character range of one text. */
export interface TextRange {
  /** The first character. */
  start: number;
  /** One past the last character. */
  end: number;
}

/** A half-open character range, and the text it is in. */
export interface SpanRange extends TextRange {
  /** Which input column's text, from 0; null when the input type has one text. */
  segment: number | null;
}

/** A marked range and the type it is marked with. */
export interface LabelledSpan extends SpanRange {
  /** The type's name. */
  label: string;
}

/** A mark whose place is not known, as a prefilled entity may be: it is kept and listed, never drawn. */
export interface UnplacedSpan {
  /** The type's name. */
  label: string;
  /** The words it came with. */
  text: string;
  /** Which turn of a dialogue it is in, from 1, as it is stored; absent when not known. */
  utterance?: number;
  /** It has none. */
  start?: undefined;
}

/** A mark of an answer, with a place or without. */
export type ListedSpan = LabelledSpan | UnplacedSpan;

/** Whether a mark says where it is. */
export function isPlaced<Mark extends ListedSpan>(mark: Mark): mark is Mark & LabelledSpan {
  return mark.start !== undefined;
}

/** True when two half-open ranges of the same text share a character. */
export function rangesIntersect(a: SpanRange, b: SpanRange): boolean {
  return a.segment === b.segment && a.start < b.end && b.start < a.end;
}

/** True for the same start and end in the same text. */
export function sameRange(a: SpanRange, b: SpanRange): boolean {
  return a.segment === b.segment && a.start === b.start && a.end === b.end;
}

/** The indexes of the existing spans a new selection would overlap; empty when it may be added. */
export function blockingSpans(spans: readonly SpanRange[], selection: SpanRange): number[] {
  return spans.flatMap((span, index) => (rangesIntersect(span, selection) ? [index] : []));
}
