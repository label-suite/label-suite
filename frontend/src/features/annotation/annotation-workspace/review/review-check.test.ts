/**
 * What becomes of a review before it is sent (annotation-review-submission D2;
 * spec review-submission 「兩邊跑同一份案例」). The platform is held to the same
 * list (`backend/tests/unit/task/test_review_outcome.py`).
 */
import { describe, expect, it } from "vitest";

import caseList from "../../../../../../backend/tests/contracts/review_outcome_cases.json";

import { itemOf, outputsOf } from "../answering/answer-cases.test-helper";
import type { StoredOutput } from "../submission/stored-answer";
import { formOf } from "./answer-diff";
import {
  blockOf,
  consequenceOf,
  reviewOutcome,
  type ReviewOutcome,
  type SentReviewOutput,
} from "./review-check";

/** One review of the shared list. */
interface OutcomeCase {
  name: string;
  task: string;
  item: string;
  runType: string;
  annotator: readonly StoredOutput[];
  sent: readonly SentReviewOutput[];
  problems: ReviewOutcome["problems"];
  result: ReviewOutcome["result"];
}

const cases = caseList.cases as unknown as readonly OutcomeCase[];
const SHAPES = ["labels", "scores", "spans", "relations", "text"] as const;
const outcomeOf = ({ sent, annotator, task, item }: OutcomeCase) =>
  reviewOutcome(sent, annotator, outputsOf(task), itemOf(item));

/** Which shapes, decisions and results the cases are about. */
function covered(of: readonly OutcomeCase[]): Set<string> {
  return new Set(
    of.flatMap(({ task, sent, problems, result }) => [
      ...sent.flatMap(({ outputType, decision }) => {
        const output = outputsOf(task).find(({ key }) => key === outputType);
        if (output === undefined) throw new Error(`no output type ${outputType}`);
        return [`${formOf(output).presentation} ${String(decision)}`, String(decision)];
      }),
      ...problems.map(({ code }) => code),
      result?.state ?? "blocked",
    ]),
  );
}

describe("兩邊跑同一份案例", () => {
  it.each(cases)("$name", (each) => {
    const before = structuredClone(each);
    const found = outcomeOf(each);

    expect(found.problems).toEqual(each.problems);
    expect(found.result).toEqual(each.result);
    // Neither side is written into, and what is wrong never holds what anyone wrote.
    expect(each).toEqual(before);
    expect(JSON.stringify(found.problems)).not.toContain("CANARY");
  });

  it.each(cases.filter(({ result }) => result !== null))(
    "the sentence beside the button says the same: $name",
    (each) => {
      const { edited } = outcomeOf(each);
      const decisions = Object.fromEntries(
        each.sent.map(({ outputType, decision, reason }) => [outputType, { decision, reason }]),
      );
      const keys = each.sent.map(({ outputType }) => outputType);

      expect(consequenceOf(decisions, edited, keys)).toBe(each.result?.state);
    },
  );

  it("has every shape with each decision, every reason and both results", () => {
    const wanted = [
      ...SHAPES.flatMap((shape) => [`${shape} accept`, `${shape} modify`]),
      ...["accept", "modify", "bypass", "null", "finalized", "disputed", "blocked"],
      ...["decision_required", "answer_required", "answer_unchanged"],
    ];

    expect(cases.length).toBeGreaterThanOrEqual(60);
    expect([...covered(cases)]).toEqual(expect.arrayContaining(wanted));
  });

  it.each(SHAPES)("a list without %s would be noticed", (shape) => {
    const left = cases.filter(({ task }) =>
      outputsOf(task).every((output) => formOf(output).presentation !== shape),
    );

    expect(covered(left)).not.toContain(`${shape} accept`);
  });
});

describe("一次只說一種", () => {
  const problems = (...codes: ReviewOutcome["problems"][number]["code"][]) =>
    codes.map((code, index) => ({ field: `outputs.${String(index)}`, code }));

  it.each([
    [["answer_unchanged", "answer_required", "decision_required"], "undecided", [2]],
    [["answer_unchanged", "answer_required", "answer_required"], "empty", [1, 2]],
    [["answer_unchanged", "too_long"], "unchanged", [0]],
    [["too_long"], "invalid", [0]],
  ] as const)("%j is %s", (codes, reason, places) => {
    expect(blockOf(problems(...codes))).toEqual({ reason, places });
  });

  it("names an output type once, however much of it is wrong, and nothing when all is well", () => {
    const twice = [
      { field: "outputs.1.value.spans.0", code: "unknown_option" },
      { field: "outputs.1.value.spans.3", code: "unknown_option" },
    ] as const;

    expect(blockOf(twice)).toEqual({ reason: "invalid", places: [1] });
    expect(blockOf([])).toBeNull();
    expect(blockOf([{ field: "outputs", code: "input_missing" }])).toEqual({
      reason: "invalid",
      places: [],
    });
  });
});
