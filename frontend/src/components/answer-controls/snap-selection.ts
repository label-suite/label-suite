/**
 * Selection snapping (system-design §前端要遵守的技術約束 第 6 條; spec 03-02
 * §每一種輸出類型的設定欄位 補充條「選取吸附」). `word` widens a drag, when the
 * mouse is released, to the `Intl.Segmenter` word boundaries that contain its
 * two ends, as the prototype's `snapSelectionToWordBoundaries` does. Without
 * the segmenter, or when it cannot be built, the drag lands as it was; the
 * setting itself is never rewritten. Offsets stay half-open (ADR-006 D3) and
 * in characters; the segmenter's string indexes never leave this file.
 */
import type { SpanRange } from "./span-rules";
import { indexToPosition, positionToIndex } from "./text-positions";

/** The `snap_unit` values; anything else snaps like `character`. */
export type SnapUnit = "character" | "word";

/** True when the browser can find the words of `locale`; else a drag lands where it was released. */
export function canFindWords(locale: string): boolean {
  return wordSegments("", locale) !== null;
}

function wordSegments(text: string, locale: string): { index: number; length: number }[] | null {
  const Segmenter: unknown = typeof Intl === "undefined" ? undefined : Intl.Segmenter;
  if (typeof Segmenter !== "function") return null;
  try {
    const segmenter = new Intl.Segmenter(locale, { granularity: "word" });
    return Array.from(segmenter.segment(text), (part) => ({
      index: part.index,
      length: part.segment.length,
    }));
  } catch {
    return null;
  }
}

/** Where a drag over `text` lands under `unit`, in the same text; the input is not changed. */
export function snapSelection(
  text: string,
  selection: SpanRange,
  unit: string,
  locale: string,
): SpanRange {
  if (unit !== "word") return { ...selection };
  const segments = wordSegments(text, locale);
  if (segments === null) return { ...selection };
  const from = positionToIndex(text, selection.start);
  const to = positionToIndex(text, selection.end);
  let start = from;
  let end = to;
  for (const segment of segments) {
    const segmentEnd = segment.index + segment.length;
    if (segment.index < from && segmentEnd > from) start = segment.index;
    if (segment.index < to && segmentEnd > to) end = segmentEnd;
  }
  return { ...selection, start: indexToPosition(text, start), end: indexToPosition(text, end) };
}
