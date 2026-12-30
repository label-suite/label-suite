/**
 * The answer under review as the correction holds it (spec 04-02
 * §逐輸出類型的直接修正入口, Q93; annotation-review-unit ui-design §修正區). It
 * starts with what the annotator submitted, and taking 「無法判定」 back leads
 * there again and never to a prefill.
 */
import type { ReviewedOutputData } from "@/api/generated/label-suite.schemas";

import type { AnswerItem, OutputType } from "../answering/answer-blocks";
import { storedAnswer } from "../answering/output-starts";
import type { OutputAnswer } from "../answering/use-item-answer";

/**
 * What the correction starts with.
 *
 * @param outputTypes The task's output types, in order.
 * @param item The item.
 * @param reviewed What the annotator submitted, or what he sent himself and changes now.
 */
export function startOfCorrection(
  outputTypes: readonly OutputType[],
  item: AnswerItem,
  reviewed: readonly Omit<ReviewedOutputData, "answerMark">[],
): OutputAnswer[] {
  // One that was submitted as bypassed has no value, so it starts over with nothing.
  return storedAnswer(outputTypes, item, [], reviewed).map((each) => ({
    ...each,
    start: { ...each.start, value: each.value },
  }));
}

/** What is left of a correction once some of the answers under it are others. */
export interface MergedCorrection {
  /** The correction. */
  outputs: OutputAnswer[];
  /** The output types whose correction was not kept. */
  dropped: ReadonlySet<string>;
}

/**
 * Puts a correction over a newer reading of the unit: it stays where the answer
 * under it is the same one. Relations that were bypassed with their entities
 * go the way of the entities, for the two are one tick.
 *
 * @param outputTypes The task's output types, in order.
 * @param kept The correction.
 * @param fresh What a correction of the newer reading starts with.
 * @param changed The output types whose answer is another one now.
 */
export function mergedCorrection(
  outputTypes: readonly OutputType[],
  kept: readonly OutputAnswer[],
  fresh: readonly OutputAnswer[],
  changed: ReadonlySet<string>,
): MergedCorrection {
  const dropped = new Set(changed);
  const outputs = fresh.map((start) => {
    const own = kept.find(({ key }) => key === start.key);
    const source = outputTypes.find(({ key }) => key === start.key)?.entitySource ?? "";
    if (own?.withheld === true && !changed.has(source)) return { ...own, start: start.start };
    if (own !== undefined && !own.withheld && !changed.has(start.key)) {
      return { ...own, start: start.start };
    }
    dropped.add(start.key);
    return start;
  });
  return { outputs, dropped };
}
