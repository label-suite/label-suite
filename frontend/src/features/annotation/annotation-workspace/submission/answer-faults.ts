/**
 * What the errors of an answer say in each block, and in the one notice
 * (annotation-submission ui-design §送出被擋). The errors have a place and a
 * code only, so the words come from the answer on the page.
 */
import type { TFunction } from "i18next";

import type { AnswerItem, OutputType } from "../answering/answer-blocks";
import {
  problemText,
  scoreProblems,
  spanProblem,
  type AnswerProblem,
} from "../answering/answer-check";
import { rulesOf } from "../answering/output-rules";
import type { OutputAnswer } from "../answering/use-item-answer";
import type { AnswerError } from "./check-sent-answer";

/** What is wrong with one output type. */
export interface OutputFault {
  /** The output type's name. */
  name: string;
  /** Nothing is answered, or not all of it. */
  isUnanswered: boolean;
  /** 「無法判定」 has no reason. */
  lacksReason: boolean;
  /** What to say under the block; empty when the block says it already. */
  sentences: readonly string[];
  /** What the block says already, for the notice. */
  said: string | null;
}

/** How many sentences one block may have; the rest follow once these are put right. */
const MOST_SENTENCES = 5;

/** The position of the output type an error is in; null for one of the whole answer. */
function outputIndex({ field }: AnswerError): number | null {
  const found = /^outputs\.(\d+)/.exec(field);
  return found === null ? null : Number(found[1]);
}

/** What is wrong with the range an error of its place names; null for any other error. */
function placeProblemOf(
  { field, code }: AnswerError,
  { value }: OutputAnswer,
  { places }: AnswerItem,
): AnswerProblem | null {
  const index = Number(/\.value\.spans\.(\d+)$/.exec(field)?.[1] ?? -1);
  const span = value.kind === "spans" ? value.spans[index] : undefined;
  if (span === undefined || !POSITIONS.has(code)) return null;
  return spanProblem(span, index, code === "segment_missing", places);
}

const POSITIONS: ReadonlySet<string> = new Set(["out_of_text", "segment_missing"]);

/** The errors the answer itself is to be answered for, in words. */
function wordsOf(
  errors: readonly AnswerError[],
  own: OutputAnswer,
  item: AnswerItem,
  t: TFunction<"annotationWorkspace">,
): string[] {
  // The settings changed under the page: what it says of such an item, wherever it stands.
  if (errors.some(({ code }) => code === "not_markable")) return [t("answer.dialogueNotSet")];
  const problems = errors.map((error) => placeProblemOf(error, own, item));
  const words = problems.flatMap((problem) =>
    problem === null ? [] : [problemText(problem, item.placeNames, t)],
  );
  // A place of a relation, words that differ and everything the page cannot make have one sentence.
  return problems.includes(null) ? [...words, t("notice.invalid")] : words;
}

/**
 * Words the errors of every output type.
 *
 * @param errors What is wrong with the answer.
 * @param outputs The task's output types, in order.
 * @param answers What the controls hold.
 * @param item The item.
 * @param t The workspace's words.
 */
export function faultsOf(
  errors: readonly AnswerError[],
  outputs: readonly OutputType[],
  answers: readonly OutputAnswer[],
  item: AnswerItem,
  t: TFunction<"annotationWorkspace">,
): Map<string, OutputFault> {
  const faults = new Map<string, OutputFault>();
  outputs.forEach((output, index) => {
    const own = errors.filter((error) => outputIndex(error) === index);
    const answer = answers.find(({ key }) => key === output.key);
    if (own.length === 0 || answer === undefined) return;
    const has = (code: AnswerError["code"]) => own.some((error) => error.code === code);
    const others = own.filter(
      ({ code }) => code !== "required" && code !== "bypass_reason_required",
    );
    const { dimensions } = rulesOf(output, item);
    const values = answer.value.kind === "scores" ? answer.value.values : [];
    const refused = scoreProblems(values, {
      dimensions,
      refusedScores: answer.refusedScores,
    }).find((problem) => problem !== null);
    const said = refused === undefined ? null : problemText(refused, item.names, t);
    const unanswered = has("required") && said === null ? [t("answer.unanswered")] : [];
    const words = others.length === 0 ? [] : wordsOf(others, answer, item, t);
    faults.set(output.key, {
      name: output.name,
      isUnanswered: has("required") && said === null,
      lacksReason: has("bypass_reason_required"),
      sentences: [...new Set([...unanswered, ...words])].slice(0, MOST_SENTENCES),
      said: has("required") ? said : null,
    });
  });
  return faults;
}

/**
 * The one notice of everything that is wrong: that something is not answered,
 * and under it what lacks its reason; else the first of the others.
 */
export function noticeOfFaults(
  errors: readonly AnswerError[],
  faults: ReadonlyMap<string, OutputFault>,
  item: AnswerItem,
  t: TFunction<"annotationWorkspace">,
): { message: string; description?: string } {
  const all = [...faults.values()];
  const names = all.filter(({ lacksReason }) => lacksReason).map(({ name }) => name);
  const reasons =
    names.length === 0
      ? null
      : t("notice.reasonMissing", { list: names.join(t("answer.separator")) });
  if (all.some(({ isUnanswered }) => isUnanswered)) {
    const message = t("notice.incomplete");
    return reasons === null ? { message } : { message, description: reasons };
  }
  if (reasons !== null) return { message: reasons };
  const [field] = item.missing;
  if (field !== undefined && errors.some(({ code }) => code === "input_missing"))
    return { message: t("question.missingContent", { field }) };
  if (errors.some(({ code }) => code === "settings_incomplete"))
    return { message: t("question.incomplete") };
  const first = all.map(({ said, sentences }) => said ?? sentences[0]).find(Boolean);
  return { message: first ?? t("notice.invalid") };
}
