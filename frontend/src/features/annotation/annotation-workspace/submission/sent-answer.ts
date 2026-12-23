/**
 * The whole answer as it is sent (annotation-submission api-contract
 * §一筆作答). What is compared to tell whether anything was changed is made here
 * as well, so an answer that is opened and left alone is never a change.
 */
import type { AnswerItem, OutputType } from "../answering/answer-blocks";
import { placedSpans, toStored, type StoredValue } from "../answering/answer-values";
import { contextOf } from "../answering/output-rules";
import type { OutputAnswer } from "../answering/use-item-answer";
import type { StoredOutput } from "./stored-answer";

/**
 * Bypasses what takes its entities from a bypassed output type, for the same
 * reason (§「無法判定」 第 11 條). An output that does not follow one stays the
 * very same object.
 */
export function linkedAnswer(
  answer: readonly StoredOutput[],
  outputs: readonly OutputType[],
): StoredOutput[] {
  return answer.map((each) => {
    const source = outputs.find(({ key }) => key === each.outputType)?.entitySource ?? null;
    if (source === null || !outputs.some(({ key }) => key === source)) return each;
    const entities = answer.find(({ outputType, bypassed }) => bypassed && outputType === source);
    return entities === undefined
      ? each
      : { ...each, value: null, bypassed: true, bypassReason: entities.bypassReason };
  });
}

/** An empty value has one form only: none at all (design D7). */
function filled(value: StoredValue | null): StoredValue | null {
  if (value === null) return null;
  return Object.values(value).some((each: string | unknown[]) => each.length > 0) ? value : null;
}

/**
 * The answer as it is sent: every output type in the settings' order, the ones
 * that are not answered with null.
 *
 * @param answers What the controls hold.
 * @param outputs The task's output types, in order.
 * @param item The item.
 */
export function sentAnswer(
  answers: readonly OutputAnswer[],
  outputs: readonly OutputType[],
  item: AnswerItem,
): StoredOutput[] {
  const own = new Map(answers.map((each) => [each.key, each]));
  const sent = outputs.map((output): StoredOutput => {
    const answer = own.get(output.key);
    if (answer === undefined) throw new Error("an output type without an answer");
    const { value, bypassed, withheld, bypassReason } = answer;
    const marked = own.get(output.entitySource ?? "")?.value;
    const entities = marked?.kind === "spans" ? placedSpans(marked) : [];
    return {
      outputType: output.key,
      value:
        bypassed || withheld ? null : filled(toStored(value, contextOf(output, item, entities))),
      bypassed,
      bypassReason,
    };
  });
  return linkedAnswer(sent, outputs);
}
