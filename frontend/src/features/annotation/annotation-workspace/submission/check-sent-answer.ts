/**
 * What is wrong with a whole answer, before it is sent (spec 04-02
 * §作答完整性與提交阻擋; annotation-submission design D7, api-contract
 * §ANNOTATION_INVALID). It names the same places with the same codes as the
 * platform (`answer_check.py`); `answer_check_cases.json` holds both to one
 * list. An output type is known by what the task declares for it, never by its
 * name (Hard Rule 5), and an error never holds what anyone wrote.
 */
import { textLength } from "@/components/answer-controls/text-positions";

import { isMarkable, type AnswerItem, type OutputType } from "../answering/answer-blocks";
import { controlOf } from "../answering/output-controls";
import { rulesOf } from "../answering/output-rules";
import { entriesOf, entryErrors, type AnswerError } from "./entry-faults";
import { linkedAnswer } from "./sent-answer";
import type { StoredOutput } from "./stored-answer";

export type { AnswerError, AnswerErrorCode } from "./entry-faults";

/** The most characters of the reason for 「無法判定」 (§「無法判定」 第 15 條). */
export const BYPASS_REASON_MAX_LENGTH = 500;

/** What is done with the answer; a draft may have parts that are not answered. */
export type AnswerAction = "draft" | "submission";

/** One output of the answer with what it is checked against. */
interface Judged {
  /** Its position, like `outputs.0`. */
  where: string;
  sent: StoredOutput;
  asked: OutputType;
  item: AnswerItem;
  action: AnswerAction;
}

function valueErrors({ where, sent, asked, item, action }: Judged): AnswerError[] {
  const { value } = sent;
  const required: AnswerError[] =
    action === "submission" ? [{ field: where, code: "required" }] : [];
  if (value === null) return required;
  const { kind } = controlOf(asked);
  const rules = rulesOf(asked, item);
  const misshapen: AnswerError[] = [{ field: `${where}.value`, code: "invalid_shape" }];
  if ("text" in value) {
    if (kind !== "text") return misshapen;
    const errors = value.text.trim() === "" ? required : [];
    return rules.limit > 0 && textLength(value.text) > rules.limit
      ? [...errors, { field: where, code: "too_long" }]
      : errors;
  }
  const { maxPaths, positionsRequired } = asked.answerRules;
  const entries = entriesOf(value, kind, rules, positionsRequired);
  if (entries === null) return misshapen;
  const { name: list, keys } = entries;
  if (maxPaths !== null && keys.length > maxPaths)
    return [{ field: `${where}.value.${list}`, code: "invalid_shape" }];
  const isComplete =
    kind === "scores" ? rules.dimensions.every(({ name }) => keys.includes(name)) : keys.length > 0;
  return [
    ...(isComplete ? [] : required),
    ...(rules.limit > 0 && keys.length > rules.limit
      ? [{ field: where, code: "too_many" } as const]
      : []),
    ...entryErrors(where, entries),
  ];
}

function bypassErrors({ where, sent, asked, action }: Judged): AnswerError[] {
  const { value, bypassReason } = sent;
  if (value !== null) return [{ field: `${where}.value`, code: "invalid_shape" }];
  const errors: AnswerError[] = asked.allowsBypass
    ? []
    : [{ field: where, code: "bypass_not_allowed" }];
  const reason = `${where}.bypassReason`;
  if (action === "submission" && bypassReason.trim() === "")
    errors.push({ field: reason, code: "bypass_reason_required" });
  if (textLength(bypassReason) > BYPASS_REASON_MAX_LENGTH)
    errors.push({ field: reason, code: "too_long" });
  return errors;
}

/** What was found of an output, and what it was judged by. */
const found = new WeakMap<StoredOutput, { judged: Judged; errors: AnswerError[] }>();

/** Judges an output; one that is the very same object as before is not looked at again. */
function outputErrors(judged: Judged): AnswerError[] {
  const before = found.get(judged.sent);
  if (
    before?.judged.where === judged.where &&
    before.judged.asked === judged.asked &&
    before.judged.item === judged.item &&
    before.judged.action === judged.action
  )
    return before.errors;
  const errors = judgedAnew(judged);
  found.set(judged.sent, { judged, errors });
  return errors;
}

function judgedAnew(judged: Judged): AnswerError[] {
  const { where, sent, asked, item, action } = judged;
  const isBegun =
    sent.value !== null &&
    Object.values(sent.value).some((each: unknown[] | string) => each.length);
  if (
    !isMarkable(item) &&
    controlOf(asked).marksText === true &&
    (action === "submission" || isBegun)
  )
    return [{ field: where, code: "not_answerable_yet" }];
  return sent.bypassed ? bypassErrors(judged) : valueErrors(judged);
}

/** What is wrong with an output's place in the answer, whatever it holds. */
function placeError(
  index: number,
  sent: readonly string[],
  asked: readonly string[],
): AnswerError | null {
  const field = `outputs.${String(index)}`;
  const key = sent[index] ?? "";
  const before = sent.slice(0, index);
  if (before.includes(key)) return { field, code: "duplicate" };
  if (!asked.includes(key)) return { field: `${field}.outputType`, code: "unknown_option" };
  const later = asked.slice(asked.indexOf(key));
  return before.some((each) => later.includes(each)) ? { field, code: "invalid_shape" } : null;
}

/**
 * Everything that is wrong with an answer, so that he hears it all at once.
 *
 * @param answer The answer as it is sent, one entry per output type.
 * @param outputs The task's output types, in order; none when its settings are incomplete.
 * @param item The item it answers.
 * @param action A draft may have parts that are not answered, and reasons that are missing.
 */
export function checkSentAnswer(
  answer: readonly StoredOutput[],
  outputs: readonly OutputType[],
  item: AnswerItem,
  action: AnswerAction,
): AnswerError[] {
  if (outputs.length === 0) return [{ field: "outputs", code: "settings_incomplete" }];
  const errors: AnswerError[] = [];
  const asked = outputs.map(({ key }) => key);
  const sent = answer.map(({ outputType }) => outputType);
  if (!asked.every((key) => sent.includes(key)))
    errors.push({ field: "outputs", code: "invalid_shape" });
  if (action === "submission" && item.missing.length > 0)
    errors.push({ field: "outputs", code: "input_missing" });
  linkedAnswer(answer, outputs).forEach((each, index) => {
    const wrong = placeError(index, sent, asked);
    const own = outputs.find(({ key }) => key === each.outputType);
    if (wrong !== null) errors.push(wrong);
    // What follows its entities is told where their reason is written.
    else if (own !== undefined && each === answer[index])
      errors.push(
        ...outputErrors({
          where: `outputs.${String(index)}`,
          sent: each,
          asked: own,
          item,
          action,
        }),
      );
  });
  const told = new Map(errors.map((error) => [`${error.field} ${error.code}`, error]));
  return [...told.values()];
}
