/**
 * What a ruling goes by is read from the settings on the screen (Hard Rule 5):
 * the list of cases both sides run, with the output types as the workspace has
 * them, and one nobody ships.
 */
import { describe, expect, it } from "vitest";

import { finalAnswer, type AnsweredOutput, type Disputes } from "@/lib/final-answer";

import caseList from "../../../../../../../backend/tests/contracts/final_answer_cases.json";
import checkCases from "../../../../../../../backend/tests/contracts/answer_check_cases.json";
import { outputsOf } from "../../answering/answer-cases.test-helper";
import { ENTITY, MULTI, SEQUENCE, FREE_TEXT } from "../../answering/answering-fixtures.test-helper";
import { ruledTypeOf } from "./disputes";

interface Case {
  name: string;
  task: string;
  answer: AnsweredOutput[];
  arbitration: Disputes;
  selections: {
    choices: Parameters<typeof finalAnswer>[2];
    errors: unknown;
    leaving: unknown;
    undecidableWith: unknown;
  }[];
}
/** The two tasks that are in this list alone have the settings of others and are run in lib. */
const CASES = (caseList.cases as unknown as Case[]).filter(({ task }) => task in checkCases.tasks);

describe("ruledTypeOf", () => {
  it.each(CASES.map((each) => [each.name, each] as const))("%s", (_name, each) => {
    const types = outputsOf(each.task).map(ruledTypeOf);
    for (const { choices, errors, leaving, undecidableWith } of each.selections) {
      expect(finalAnswer(each.answer, each.arbitration, choices, types)).toMatchObject({
        ...{ misfits: errors, leaving, undecidableWith },
      });
    }
  });

  it("a sequence may never overlap, an entity where the task allows it, and a text has no number of entries", () => {
    const allowing = { ...ENTITY, settings: { ...ENTITY.settings, allow_overlapping: true } };
    const two = { ...MULTI, settings: { ...MULTI.settings, max_selections: 2 } };

    expect([SEQUENCE, ENTITY, allowing].map((each) => ruledTypeOf(each).mayOverlap)).toEqual([
      ...[false, false, true],
    ]);
    expect([MULTI, two, FREE_TEXT].map((each) => ruledTypeOf(each).maxEntries)).toEqual([0, 2, 0]);
  });
});
