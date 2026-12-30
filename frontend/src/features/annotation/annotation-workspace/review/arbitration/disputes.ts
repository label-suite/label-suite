/** What a ruling goes by, from the unit and the settings on the screen (annotation-arbitration D5). */
import { finalAnswer, type FinalAnswer, type RuledOutputType } from "@/lib/final-answer";

import type { OutputType } from "../../answering/answer-blocks";
import { limitFor, mayOverlap } from "../../answering/output-rules";
import type { KeptReview } from "../review-snapshot";
import { rulingOf } from "./unsaved-rulings";

/** What the settings ask of an answer that is put together from two. */
export function ruledTypeOf(output: OutputType): RuledOutputType {
  const { key, entitySource, answerRules } = output;
  return {
    ...{ key, entitySource },
    mayOverlap: mayOverlap(output),
    // The other limit is of the characters of a text.
    maxEntries: answerRules.selectionSetting === null ? 0 : limitFor(output),
  };
}

const settled = new WeakMap<KeptReview, FinalAnswer>();

/** What the choices of now end with; null when nothing is in dispute that he can rule on. */
export function finalAnswerOf(review: KeptReview): FinalAnswer | null {
  const { unit, outputTypes, rulings } = review;
  if (unit.arbitration === null) return null;
  const known = settled.get(review);
  if (known !== undefined) return known;
  const choices = unit.arbitration.items.map((_, index) => rulingOf(rulings, index).choice);
  const found = finalAnswer(
    unit.answer.outputs,
    unit.arbitration,
    choices,
    outputTypes.map(ruledTypeOf),
  );
  settled.set(review, found);
  return found;
}
