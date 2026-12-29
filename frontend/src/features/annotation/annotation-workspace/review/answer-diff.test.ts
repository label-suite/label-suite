/**
 * What two answers differ in, by the list of cases the platform runs too
 * (spec answer-diff 「平台與瀏覽器的結果相同」; annotation-review-unit D5): the
 * list is the only place that says what is expected.
 */
import { describe, expect, it } from "vitest";

import caseList from "../../../../../../backend/tests/contracts/answer_diff_cases.json";
import { EIGHT } from "../answering/answering-fixtures.test-helper";
import { compareAnswers, formOf, isSameAnswer, markWords, type AnswerForm } from "./answer-diff";
import type { StoredPart, StoredRelation } from "../answering/answer-values";

type Answer = Parameters<typeof compareAnswers>[0];

interface Case {
  name: string;
  source: string;
  format: AnswerForm;
  texts: string[];
  annotator: Answer;
  reviewer: Answer;
  items: { before: unknown; after: unknown; beforeWords: unknown; afterWords: unknown }[];
}

const CASES = caseList.cases as unknown as Case[];

/** The words of a span, or of the three parts of a relation; null for any other shape. */
function wordsOf(entry: unknown, { format, texts, annotator, reviewer }: Case): unknown {
  if (entry === null || annotator.bypassed || reviewer.bypassed) return null;
  if (format.presentation === "spans") return [markWords(entry as StoredPart, texts)];
  if (format.presentation !== "relations") return null;
  const { subject, relation, object } = entry as StoredRelation;
  return [subject, relation, object].map((part) => markWords(part, texts));
}

/** Every shape with the kind of text it is compared in. */
function shapesOf(cases: readonly Case[]): string[] {
  const shapes = cases.map(({ format, source }) =>
    [format.presentation, format.maxPaths === 1 ? "one" : "any", source].join(),
  );
  return [...new Set(shapes)].sort();
}

describe("兩邊跑同一份案例", () => {
  it.each(CASES.map((each) => [each.name, each] as const))("%s", (_name, each) => {
    const items = compareAnswers(each.annotator, each.reviewer, each.format);

    expect(
      items.map(({ before, after }) => ({
        before,
        after,
        beforeWords: wordsOf(before, each),
        afterWords: wordsOf(after, each),
      })),
    ).toEqual(each.items);
    expect(isSameAnswer(each.annotator, each.reviewer, each.format)).toBe(each.items.length === 0);
    expect(new Set(items.map(({ itemKey }) => itemKey)).size).toBe(items.length);
  });

  it("no shape is left out: every shipped one is there, and spans and relations in all three texts", () => {
    const shipped = EIGHT.map(formOf).map(
      ({ presentation, maxPaths }) => `${presentation},${maxPaths === 1 ? "one" : "any"},text`,
    );
    const placed = ["spans", "relations"].flatMap((shape) =>
      ["pair", "dialogue"].map((source) => `${shape},any,${source}`),
    );

    expect(shapesOf(CASES)).toEqual([...new Set([...shipped, ...placed])].sort());
    expect(CASES.some(({ texts }) => texts.join("").includes("😀"))).toBe(true);
  });
});

describe("虛構的輸出類型照樣比", () => {
  it("takes the form from what is registered and never from the name", () => {
    const named = EIGHT.map((output) => ({ ...output, key: "nobody_knows", name: "沒見過" }));

    expect(named.map(formOf)).toEqual(EIGHT.map(formOf));
  });
});
