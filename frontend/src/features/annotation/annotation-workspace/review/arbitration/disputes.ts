/** What a ruling goes by, from the unit and the settings on the screen (annotation-arbitration D5). */
import type { ArbitrationData, ReviewedOutputData } from "@/api/generated/label-suite.schemas";
import {
  finalAnswer,
  type FinalAnswer,
  type Misfit,
  type RuledOutputType,
} from "@/lib/final-answer";

import type { OutputType } from "../../answering/answer-blocks";
import { limitFor, mayOverlap } from "../../answering/output-rules";
import type { KeptReview } from "../review-snapshot";
import { rulingOf, type Rulings } from "./unsaved-rulings";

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

/** What the rules of a ruling need to know; both who may rule have it. */
export interface RuledContent {
  /** What the annotator submitted. */
  answers: readonly ReviewedOutputData[];
  arbitration: ArbitrationData;
  outputTypes: readonly OutputType[];
  rulings: Rulings;
}

/** What the choices of now end with. */
export function answerRuled({
  answers,
  arbitration,
  outputTypes,
  rulings,
}: RuledContent): FinalAnswer {
  const choices = arbitration.items.map((_, index) => rulingOf(rulings, index).choice);
  return finalAnswer(answers, arbitration, choices, outputTypes.map(ruledTypeOf));
}

/** One item that keeps a ruling. */
export interface RulingProblem {
  /** Which item, from 0. */
  item: number;
  code: "ruling_required" | Misfit["code"];
}

/** What keeps the ruling, by the item; what is not chosen is told before what does not fit. */
export function rulingProblems(
  { items }: ArbitrationData,
  rulings: Rulings,
  answer: FinalAnswer | null,
): RulingProblem[] {
  const open = items.flatMap((_, item): RulingProblem[] =>
    rulingOf(rulings, item).choice === null ? [{ item, code: "ruling_required" }] : [],
  );
  return open.length > 0 ? open : [...(answer?.misfits ?? [])];
}

const settled = new WeakMap<KeptReview, FinalAnswer>();

/** What the choices of now end with; null when nothing is in dispute that he can rule on. */
export function finalAnswerOf(review: KeptReview): FinalAnswer | null {
  const { unit, outputTypes, rulings } = review;
  const { arbitration } = unit;
  if (arbitration === null) return null;
  const known = settled.get(review);
  if (known !== undefined) return known;
  const found = answerRuled({ answers: unit.answer.outputs, arbitration, outputTypes, rulings });
  settled.set(review, found);
  return found;
}
