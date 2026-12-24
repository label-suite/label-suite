import type { AnnotationWorkspacePrefillData } from "@/api/generated/label-suite.schemas";

import type { AnswerItem, OutputType } from "./answer-blocks";
import { controlOf } from "./output-controls";
import { rulesOf } from "./output-rules";
import { readPrefill } from "./read-prefill";
import type { OutputStart } from "./use-item-answer";

/**
 * What every output type starts with. Nothing is brought into a control that
 * marks the text when there is no whole text to mark: a conversation (#1318), or
 * a pair with an empty side, which cannot be submitted at all.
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
    const closed = marksText && (item.isTalk || item.missing.length > 0);
    const given = prefills.find(({ outputType }) => outputType === output.key)?.value;
    return {
      key: output.key,
      start: readPrefill(kind, closed ? null : (given ?? null), rulesOf(output, item)),
    };
  });
}
