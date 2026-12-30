/**
 * What is wrong with an answer a project leader wrote, before it is sent (spec
 * 04-02 §最終例外池 第 12 條; final-exceptions E8, E11). It names the same places
 * with the same codes as the platform (`custom_answer.py`), and both run
 * `custom_answer_cases.json`.
 *
 * It is judged alone, as an annotator's answer is, but 「無法判定」 asks for no
 * reason. What an empty control cannot make is not taken either: a mark without
 * a place, or an end of a relation that is no entity he was ever given. An error
 * holds a position and a code and nothing that anyone wrote.
 */
import type { AnswerMark, AnswerRelation } from "@/lib/answer-entries";
import { connector, type Connector } from "@/lib/final-answer";

import type { AnswerItem, OutputType } from "../answering/answer-blocks";
import { checkSentAnswer, type AnswerErrorCode } from "../submission/check-sent-answer";
import type { StoredOutput } from "../submission/stored-answer";

/** One thing that is wrong. */
export interface CustomError {
  /** Where, in the key names of the request, like `customAnswer.value.spans.0`. */
  field: string;
  code: AnswerErrorCode | "place_required" | "not_connectable";
}

const SENT_AT = "customAnswer";
const ENDS = ["subject", "object"] as const;
const PARTS = ["subject", "relation", "object"] as const;
/** Codes after which the entries cannot be read one by one, unless they are of one entry. */
const UNREADABLE: readonly string[] = ["invalid_shape", "not_markable"];

/** An end connects to one of the entities and says no other type. */
function isOffered({ typesOf }: Connector, end: AnswerMark): boolean {
  const types = typesOf(end);
  return types.size > 0 && (end.label === undefined || types.has(end.label));
}

/** What an annotator may send and an empty control cannot make; entries with a fault are left out. */
function* cannotBeMade(
  value: StoredOutput["value"],
  given: Connector | null,
  faults: ReadonlySet<string>,
): Generator<CustomError> {
  if (value === null || !("spans" in value || "triples" in value)) return;
  const isSpans = "spans" in value;
  const entries: readonly (AnswerMark | AnswerRelation)[] = isSpans ? value.spans : value.triples;
  for (const [index, entry] of entries.entries()) {
    const field = `${SENT_AT}.value.${isSpans ? "spans" : "triples"}.${String(index)}`;
    if (faults.has(field)) continue;
    const isRelation = "subject" in entry;
    const marks = isRelation ? PARTS.map((part) => entry[part]) : [entry];
    if (marks.some(({ start }) => start === undefined)) yield { field, code: "place_required" };
    else if (given !== null && isRelation && !ENDS.every((end) => isOffered(given, entry[end])))
      yield { field, code: "not_connectable" };
  }
}

/**
 * Everything that is wrong with an answer of his own, each once.
 *
 * @param sent What he would send.
 * @param output The one output type it answers.
 * @param item The item of the data.
 * @param given Of relations, every entity he was ever given to choose from; null for any other.
 */
export function checkCustomAnswer(
  sent: Pick<StoredOutput, "value" | "bypassed">,
  output: OutputType,
  item: AnswerItem,
  given: readonly AnswerMark[] | null,
): CustomError[] {
  const own = { outputType: output.key, ...sent, bypassReason: "" };
  const errors = checkSentAnswer([own], [output], item, "submission").flatMap(
    ({ field, code }): CustomError[] =>
      code === "bypass_reason_required"
        ? []
        : [
            {
              field: field.startsWith("outputs.0") ? field.replace("outputs.0", SENT_AT) : SENT_AT,
              code,
            },
          ],
  );
  const faults = new Set(
    errors.flatMap(({ field }) => (field.startsWith(`${SENT_AT}.value.`) ? field : [])),
  );
  const isReadable = errors.every(
    ({ field, code }) => faults.has(field) || !UNREADABLE.includes(code),
  );
  if (isReadable && !sent.bypassed)
    errors.push(...cannotBeMade(sent.value, given === null ? null : connector(given), faults));
  const told = new Map(errors.map((error) => [`${error.field} ${error.code}`, error]));
  return [...told.values()];
}
