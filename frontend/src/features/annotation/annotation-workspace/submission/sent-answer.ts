/**
 * The whole answer as it is sent (annotation-submission api-contract
 * §一筆作答). What is compared to tell whether anything was changed is made here
 * as well, so an answer that is opened and left alone is never a change.
 */
import type { AnswerItem, OutputType } from "../answering/answer-blocks";
import {
  placedSpans,
  toStored,
  type AnswerValue,
  type StoredValue,
} from "../answering/answer-values";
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

/** An output as it was written last, and what it was written from. */
interface Written {
  output: OutputType;
  item: AnswerItem;
  /** The answer of the output type its entities come from. */
  marked: AnswerValue | undefined;
  sent: StoredOutput;
}

/**
 * What was written of each answer. A change of one output type leaves the
 * others the very same objects, and one of them may hold tens of thousands of
 * relations: it is neither written nor compared again.
 */
const written = new WeakMap<OutputAnswer, Written>();

function outputAsSent(
  output: OutputType,
  item: AnswerItem,
  answer: OutputAnswer,
  marked: AnswerValue | undefined,
): StoredOutput {
  const before = written.get(answer);
  if (before?.output === output && before.item === item && before.marked === marked)
    return before.sent;
  const { value, bypassed, withheld, bypassReason } = answer;
  const entities = marked?.kind === "spans" ? placedSpans(marked) : [];
  const isEmpty = bypassed || withheld;
  const sent = {
    outputType: output.key,
    value: isEmpty ? null : filled(toStored(value, contextOf(output, item, entities))),
    bypassed,
    bypassReason,
  };
  written.set(answer, { output, item, marked, sent });
  return sent;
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
    return outputAsSent(output, item, answer, own.get(output.entitySource ?? "")?.value);
  });
  return linkedAnswer(sent, outputs);
}
