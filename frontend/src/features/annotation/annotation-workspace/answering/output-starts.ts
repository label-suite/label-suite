import type { AnnotationWorkspacePrefillData } from "@/api/generated/label-suite.schemas";

import type { StoredOutput } from "../submission/stored-answer";
import { isMarkable, type AnswerItem, type OutputType } from "./answer-blocks";
import { fromStored } from "./answer-values";
import { controlOf } from "./output-controls";
import { contextOf, rulesOf } from "./output-rules";
import { readPrefill } from "./read-prefill";
import type { OutputAnswer, OutputStart } from "./use-item-answer";

/**
 * What the prefill gives every output type. Nothing is brought into a control that
 * marks the text when there is none it can mark: a dialogue (#1318), a list
 * of objects nobody can read, or a pair with an empty side, which cannot be submitted at all.
 *
 * @param outputs The task's output types, in order.
 * @param item The item.
 * @param prefills The item's prefills; one of an output type the task does not have is ignored.
 */
export function startsOf(
  outputs: readonly OutputType[],
  item: AnswerItem,
  prefills: readonly AnnotationWorkspacePrefillData[],
): OutputStart[] {
  return outputs.map((output) => {
    const { kind, marksText = false } = controlOf(output);
    const closed = marksText && (!isMarkable(item) || item.missing.length > 0);
    const given = prefills.find(({ outputType }) => outputType === output.key)?.value;
    return {
      key: output.key,
      start: readPrefill(kind, closed ? null : (given ?? null), rulesOf(output, item)),
    };
  });
}

/** The whole answer of an item nobody answered yet: its prefills. */
export function prefilledAnswer(starts: readonly OutputStart[]): OutputAnswer[] {
  return starts.map(({ key, start }) => ({
    key,
    value: start.value,
    bypassed: false,
    bypassReason: "",
    withheld: false,
    cleared: 0,
    refusedScores: start.refusedScores,
    prefilled: true,
    start,
  }));
}

/**
 * The whole answer as it was stored: what was empty stays empty, and no
 * prefill is brought in (§預填 第 1 條, Q79). Only an output type whose
 * 「無法判定」 is taken back starts over from its prefill.
 *
 * @param outputs The task's output types, in order.
 * @param item The item.
 * @param prefills The item's prefills.
 * @param stored The stored answer.
 */
export function storedAnswer(
  outputs: readonly OutputType[],
  item: AnswerItem,
  prefills: readonly AnnotationWorkspacePrefillData[],
  stored: readonly StoredOutput[],
): OutputAnswer[] {
  const starts = startsOf(outputs, item, prefills);
  const bypassed = new Set(
    stored.filter((each) => each.bypassed).map(({ outputType }) => outputType),
  );
  return outputs.flatMap((output, index): OutputAnswer[] => {
    const start = starts[index]?.start;
    if (start === undefined) return [];
    const own = stored.find(({ outputType }) => outputType === output.key);
    const source = output.entitySource ?? "";
    const withheld = bypassed.has(source) && outputs.some(({ key }) => key === source);
    const isBypassed = bypassed.has(output.key) && !withheld;
    return [
      {
        key: output.key,
        // The entities only give the ends of a relation their types when it is written.
        value: fromStored(controlOf(output).kind, own?.value ?? null, contextOf(output, item, [])),
        bypassed: isBypassed,
        bypassReason: isBypassed ? (own?.bypassReason ?? "") : "",
        withheld,
        cleared: 0,
        refusedScores: start.refusedScores.map(() => null),
        prefilled: false,
        start,
      },
    ];
  });
}
