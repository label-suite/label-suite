/**
 * Which marks of an answer the page does not draw (dialogue-answering
 * system-design §提示要的個數). It is worked out from the answer as it is now,
 * and not from the prefill, so it is right for a draft that is opened again
 * and once a mark is deleted.
 */
import type { AnswerSpan, PlacedSpan } from "./answer-values";
import type { PlacedTexts } from "./dialogue-values";

/** The marks to draw, and how many are kept without being drawn. */
export interface UndrawnMarks {
  /** The ones to draw, in the answer's order. */
  drawn: readonly PlacedSpan[];
  /** How many share characters with one that is drawn, in the same turn. */
  overlapping: number;
  /** How many have no place in the item. */
  unplaced: number;
}

/**
 * The marks that may be drawn beside each other: from the start of each turn
 * on, one is drawn when it shares nothing with the one drawn before; of two
 * that begin together the first of the list is, as sorting keeps their order.
 */
function apart(spans: readonly PlacedSpan[]): Set<PlacedSpan> {
  const inOrder = spans
    .map((span) => ({ span, segment: span.segment ?? 0, start: span.start }))
    .sort((a, b) => a.segment - b.segment || a.start - b.start);
  const drawn = new Set<PlacedSpan>();
  let [turn, reach] = [-1, 0];
  for (const { span, segment, start } of inOrder) {
    if (segment === turn && start < reach) continue;
    drawn.add(span);
    [turn, reach] = [segment, span.end];
  }
  return drawn;
}

/**
 * Tells the marks to draw from the ones that only stand in the list. Marks
 * that overlap are both drawn in a plain text, and one alone in a dialogue.
 *
 * @param spans The marks of the answer.
 * @param item The item's texts and how a place names one of them.
 */
export function undrawnMarks(
  spans: readonly AnswerSpan[],
  { texts, places }: PlacedTexts,
): UndrawnMarks {
  const isDialogue = places === "utterance";
  const placed = spans.filter(
    (span): span is PlacedSpan =>
      span.start !== undefined && (!isDialogue || texts[span.segment ?? -1] !== undefined),
  );
  const alone = isDialogue ? apart(placed) : null;
  const drawn = alone === null ? placed : placed.filter((span) => alone.has(span));
  return {
    drawn,
    overlapping: placed.length - drawn.length,
    unplaced: spans.length - placed.length,
  };
}
