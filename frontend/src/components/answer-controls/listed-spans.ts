/** The marks of an answer as the rows of the marked list. */
import { colorFor } from "./answer-settings";
import type { MarkedSpan } from "./marked-span-list";
import { nameOf, type SourceItem, textsAt, turnNumbersOf } from "./source-text";
import { isPlaced, type ListedSpan } from "./span-rules";

/**
 * A row for each mark, in the answer's order. One without a place has the words
 * it came with, and the number of its turn when that is known. One in a turn that
 * is not there has the words it was stored with.
 */
export function listedSpans(
  items: readonly SourceItem[],
  labels: readonly { name: string; color: string | null }[],
  marks: readonly (ListedSpan & { text?: string })[],
): MarkedSpan[] {
  const placed = marks.filter(isPlaced);
  const texts = textsAt(items, placed);
  const words = new Map(placed.map((mark, index) => [mark, texts[index] || (mark.text ?? "")]));
  const numbers = turnNumbersOf(items);
  return marks.map((mark) => {
    const own = { label: mark.label, color: colorFor(labels, mark.label) };
    if (!isPlaced(mark))
      return { ...own, text: mark.text, turn: numbers?.[(mark.utterance ?? 0) - 1] ?? null };
    const { segment, start, end } = mark;
    return {
      ...own,
      start,
      end,
      text: words.get(mark) ?? "",
      itemName: nameOf(items, segment),
      turn: segment === null ? null : (numbers?.[segment] ?? null),
    };
  });
}
