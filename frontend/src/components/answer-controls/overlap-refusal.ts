/** What a span control says and draws when a selection may not cross the marks that exist. */
import { colorFor } from "./answer-settings";
import { type SourceItem, textAt } from "./source-text";
import { type LabelledSpan, sameRange, type SpanRange } from "./span-rules";
import type { SourceHighlight, SourceMark } from "./span-sources";

/** A selection that was refused. */
export interface Refusal {
  /** Where it was. */
  range: SpanRange;
  /** The marks in its way. */
  blocking: readonly LabelledSpan[];
  /** It is what is selected now, so a type has nothing to mark; else the one before it is. */
  stands: boolean;
}

/** One mark as a sentence names it. */
export interface NamedMark {
  /** The type's name. */
  label: string;
  /** The marked text, at most {@link NAMED_LENGTH} characters of it. */
  text: string;
}

/** How a page words that a selection crosses `marks`. */
export type OverlapMessage = (marks: readonly NamedMark[]) => string;

/** The most characters of a marked text a sentence repeats. */
const NAMED_LENGTH = 30;

/** `text` for a sentence: cut with 「…」 after {@link NAMED_LENGTH} characters. */
export function shortened(text: string): string {
  const characters = Array.from(text.slice(0, NAMED_LENGTH * 2 + 2));
  return characters.length > NAMED_LENGTH ? `${characters.slice(0, NAMED_LENGTH).join("")}…` : text;
}

/** The marks in the way of `refusal`, as a sentence names them. */
export function namedMarks(refusal: Refusal, items: readonly SourceItem[]): NamedMark[] {
  return refusal.blocking.map((mark) => ({
    label: mark.label,
    text: shortened(textAt(items, mark)),
  }));
}

/** The same type on the same place. */
export function sameMark(a: LabelledSpan, b: LabelledSpan): boolean {
  return a.label === b.label && sameRange(a, b);
}

/** True when every mark in the way contains the selection: the marks are outlined instead. */
function isInside({ range, blocking }: Refusal): boolean {
  return blocking.every((mark) => mark.start <= range.start && range.end <= mark.end);
}

/** What the texts show: the marks in their colours, the ones in the way outlined, and the selection. */
export function drawnMarks(
  marks: readonly LabelledSpan[],
  labels: readonly { name: string; color: string | null }[],
  pending: SpanRange | null,
  refusal: Refusal | null,
): { marks: SourceMark[]; highlight: SourceHighlight | null } {
  const inside = refusal !== null && isInside(refusal);
  const drawn = marks.map((mark) => ({
    ...mark,
    color: colorFor(labels, mark.label),
    outlined: inside && refusal.blocking.some((each) => sameMark(each, mark)),
  }));
  if (refusal !== null && refusal.stands)
    return { marks: drawn, highlight: inside ? null : { ...refusal.range, tone: "error" } };
  return { marks: drawn, highlight: pending === null ? null : { ...pending, tone: "pending" } };
}

/**
 * What the texts show of entities. Where the page says whether they may cross
 * (`refuseOverlap`), a short one is drawn over a long one, so neither hides the other.
 */
export function drawnEntities(
  entities: readonly LabelledSpan[],
  labels: readonly { name: string; color: string | null }[],
  { pending, refusal }: { pending: SpanRange | null; refusal: Refusal | null },
  refuseOverlap: boolean | undefined,
): ReturnType<typeof drawnMarks> {
  const length = ({ start, end }: SpanRange) => end - start;
  const ordered =
    refuseOverlap === undefined ? entities : [...entities].sort((a, b) => length(b) - length(a));
  return drawnMarks(ordered, labels, pending, refusal);
}
