/**
 * Step three's condition of the current draft (design D6; spec task-creation
 * 「抽樣筆數沒過時下一步不能點」): the count as typed against the dataset's total.
 */
import { describe, expect, it } from "vitest";

import { draftStepThree } from "./draft-conditions";
import { BLANK_DRAFT, type TaskNewDraft } from "./draft-transitions";
import { EMPTY_DATASET } from "./draft-dataset";

function withTotal(total: number): TaskNewDraft {
  return {
    ...BLANK_DRAFT,
    dataset: { ...EMPTY_DATASET, profile: { columns: ["text"], total, fields: new Map() } },
  };
}

describe("draftStepThree", () => {
  it("checks the count as typed against the dataset's total", () => {
    expect(draftStepThree(withTotal(100), "99")).toEqual({ result: "ok", total: 100, max: 99 });
    expect(draftStepThree(withTotal(100), "100")).toEqual({
      result: "notLess",
      total: 100,
      max: 99,
    });
  });

  it("has a total of 0 without a dataset, so any count is blocked", () => {
    expect(draftStepThree(BLANK_DRAFT, "1")).toEqual({ result: "notLess", total: 0, max: -1 });
  });
});
