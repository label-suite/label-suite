/**
 * An answer a project leader wrote, checked before it goes out: the browser and
 * the platform run one list of cases (final-exceptions E11).
 */
import { describe, expect, it } from "vitest";

import caseList from "../../../../../../backend/tests/contracts/custom_answer_cases.json";

import type { AnswerMark } from "@/lib/answer-entries";

import { itemOf, outputsOf } from "../answering/answer-cases.test-helper";
import type { StoredOutput } from "../submission/stored-answer";
import { checkCustomAnswer } from "./custom-check";

interface CustomCase extends Pick<StoredOutput, "value" | "bypassed"> {
  name: string;
  task: string;
  item: string;
  outputType: string;
  given: AnswerMark[] | null;
  errors: { field: string; code: string }[];
}
const CASES = caseList.cases as unknown as CustomCase[];
const inOrder = (errors: readonly { field: string; code: string }[]) =>
  errors.map(({ field, code }) => `${field} ${code}`).sort();

describe("和平台同一份案例", () => {
  it.each(CASES.map((each) => [each.name, each] as const))("%s", (_name, each) => {
    const output = outputsOf(each.task).find(({ key }) => key === each.outputType);
    if (output === undefined) throw new Error("no such output type");
    const { value, bypassed, given } = each;
    const found = checkCustomAnswer({ value, bypassed }, output, itemOf(each.item), given);

    expect(inOrder(found)).toEqual(inOrder(each.errors));
    expect(JSON.stringify(found)).not.toContain("CANARY-");
  });

  it("no shape is left out, taken and not taken", () => {
    for (const isTaken of [true, false]) {
      const values = CASES.filter(({ errors }) => (errors.length === 0) === isTaken);
      for (const shape of ["paths", "scores", "text", "spans", "triples"])
        expect(JSON.stringify(values.map(({ value }) => value))).toContain(`"${shape}"`);
    }
  });
});
