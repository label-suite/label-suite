/**
 * Whether an output type is answered, and what is wrong with its answer
 * (spec 04-02 §作答完整性與提交阻擋 第 1 條; annotation-answering ui-design
 * §什麼時候檢查). Nothing is submitted yet; #1317 asks here before it does.
 */
import type { TFunction } from "i18next";

import { textLength } from "@/components/answer-controls/text-positions";

import type { AnswerSpan, AnswerValue } from "./answer-values";
import { placeProblem, type Places } from "./dialogue-values";
import type { OutputRules } from "./read-prefill";

/** One thing that keeps the answer from being submitted. */
export type AnswerProblem =
  | {
      /** Nothing is answered, or not all of it. */
      kind: "unanswered";
    }
  | {
      /** The prefilled score is out of the range and has not been given again. */
      kind: "scoreRefused";
      score: number;
      min: number;
      max: number;
    }
  | {
      /** A range is not in the text. */
      kind: "spanOutside";
      /** Which one of the list, from 1. */
      item: number;
      label: string;
      /** Which text it is in; null when there is one only. */
      segment: number | null;
    }
  | {
      /** A range is in a text the pair does not have, or in a turn the dialogue does not have. */
      kind: "spanWithoutText" | "spanWithoutTurn";
      item: number;
      label: string;
    };

/** One output type's answer with what it is judged by. */
export interface CheckedOutput extends Pick<OutputRules, "texts" | "places" | "dimensions"> {
  /** The answer. */
  value: AnswerValue;
  /** 「無法判定」 is ticked. */
  bypassed: boolean;
  /** The prefilled scores that were out of range. */
  refusedScores: readonly (number | null)[];
}

/** The state of one output type. */
export interface OutputCheck {
  /** Whether it is answered; a range that is wrong is an answer all the same. */
  answered: boolean;
  /** What is wrong, in order; empty when it can be submitted. */
  problems: readonly AnswerProblem[];
}

function isAnswered(value: AnswerValue): boolean {
  switch (value.kind) {
    case "choice":
      return value.label !== null;
    case "tree":
      return value.selected.length > 0;
    case "scores":
      return value.values.length > 0 && value.values.every((score) => score !== null);
    case "spans":
      return value.spans.length > 0;
    case "triples":
      return value.triples.length > 0;
    case "text":
      return value.text.trim() !== "";
  }
}

/** What is wrong with each dimension's score: a prefilled one out of range, until it is scored. */
export function scoreProblems(
  values: readonly (number | null)[],
  { dimensions, refusedScores }: Pick<CheckedOutput, "dimensions" | "refusedScores">,
): (AnswerProblem | null)[] {
  return dimensions.map(({ min, max }, index) => {
    const score = refusedScores[index] ?? null;
    if (score === null || (values[index] ?? null) !== null) return null;
    return { kind: "scoreRefused", score, min, max };
  });
}

function spanProblems(
  spans: readonly AnswerSpan[],
  { texts, places }: CheckedOutput,
): AnswerProblem[] {
  const lengths = texts.map(textLength);
  return spans.flatMap((span, index): AnswerProblem[] => {
    if (span.start === undefined) return [];
    const problem = placeProblem(span, lengths, places);
    if (problem === null) return [];
    const isWithout = problem === "missingSegment" || problem === "unknownSegment";
    return [spanProblem(span, index, isWithout, places)];
  });
}

/**
 * What is wrong with the place of one range.
 *
 * @param span The range.
 * @param index Which one of the list it is, from 0.
 * @param isWithout It names no text that is there; else it leaves the one it names.
 * @param places How a place names its text.
 */
export function spanProblem(
  span: AnswerSpan,
  index: number,
  isWithout: boolean,
  places: Places,
): AnswerProblem {
  const named = { item: index + 1, label: span.label };
  if (isWithout)
    return { kind: places === "utterance" ? "spanWithoutTurn" : "spanWithoutText", ...named };
  const segment = span.start === undefined || places === "text" ? null : span.segment;
  return { kind: "spanOutside", ...named, segment };
}

/** Judges one output type's answer; one that is bypassed needs nothing more. */
export function checkOutput(output: CheckedOutput): OutputCheck {
  const { value, bypassed } = output;
  if (bypassed) return { answered: true, problems: [] };
  const answered = isAnswered(value);
  const problems =
    value.kind === "scores"
      ? scoreProblems(value.values, output).filter((problem) => problem !== null)
      : value.kind === "spans"
        ? spanProblems(value.spans, output)
        : [];
  if (!answered && problems.length === 0) problems.push({ kind: "unanswered" });
  return { answered, problems };
}

/**
 * The sentence for a problem.
 *
 * @param problem What is wrong.
 * @param names The small titles of a pair's texts; empty when the item is not a pair.
 * @param t The workspace's words.
 */
export function problemText(
  problem: AnswerProblem,
  names: readonly string[],
  t: TFunction<"annotationWorkspace">,
): string {
  switch (problem.kind) {
    case "unanswered":
      return t("answer.unanswered");
    case "scoreRefused": {
      const { score, min, max } = problem;
      return t("answer.scoreRefused", { score, min, max });
    }
    case "spanWithoutText":
    case "spanWithoutTurn": {
      const { kind, item, label } = problem;
      return t(`answer.${kind}`, { item, label });
    }
    case "spanOutside": {
      const { item, label, segment } = problem;
      return segment === null
        ? t("answer.spanOutside", { item, label })
        : t("answer.spanOutsideNamed", { item, label, segment: names[segment] ?? "" });
    }
  }
}
