/**
 * Sequence tagging never overlaps (spec 03-02 §邊界情況「圈選的範圍和既有的序列標註相交」
 * 「相鄰但不相交」「完全落在既有標記之內」). Offsets are half-open character
 * ranges (ADR-006 D3), so a span ending where the next starts does not touch it.
 */

/** A half-open character range. */
export interface SpanRange {
  /** The first character. */
  start: number;
  /** One past the last character. */
  end: number;
}

/** True when two half-open ranges share a character. */
export function rangesIntersect(a: SpanRange, b: SpanRange): boolean {
  return a.start < b.end && b.start < a.end;
}

/** The indexes of the existing spans a new selection would overlap; empty when it may be added. */
export function blockingSpans(spans: readonly SpanRange[], selection: SpanRange): number[] {
  return spans.flatMap((span, index) => (rangesIntersect(span, selection) ? [index] : []));
}
