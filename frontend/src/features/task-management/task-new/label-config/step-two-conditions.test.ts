/**
 * Step two's three leave conditions (design D5; spec task-creation 「離開第二步的三個條件」).
 */
import { describe, expect, it } from "vitest";

import { chosenOf, defaultValues } from "./label-config.test-helper";
import { NO_SETTINGS_EDITOR, stepTwoConditions } from "./step-two-conditions";
import { stepTwoProblems } from "./step-two-state";

const KEYS = ["relation_identification", "single_label"];

describe("stepTwoConditions", () => {
  it("沒有設定內容區時用預設值就能前進: proceeds on the defaults, empty semantic types included", () => {
    const conditions = stepTwoConditions(stepTwoProblems(chosenOf(KEYS)), NO_SETTINGS_EDITOR);

    expect(conditions).toEqual({ canProceed: true, problem: null });
  });

  it("[03-02-S76] (rule half) stops on an unsaved editor change and rewrites nothing", () => {
    const values = defaultValues(KEYS);
    const before = structuredClone(values);

    const conditions = stepTwoConditions(stepTwoProblems(chosenOf(KEYS, values)), {
      hasError: false,
      hasUnsaved: true,
    });

    expect(conditions.canProceed).toBe(false);
    expect(values).toEqual(before);
  });

  it("設定內容有錯時擋下前進: stops on an editor error", () => {
    expect(
      stepTwoConditions(stepTwoProblems(chosenOf(KEYS)), { hasError: true, hasUnsaved: false })
        .canProceed,
    ).toBe(false);
  });

  it("stops on a checker problem and names the first one", () => {
    const values = defaultValues(KEYS);
    const broken = { ...values, single_label: { ...values.single_label, label_options: [] } };

    expect(stepTwoConditions(stepTwoProblems(chosenOf(KEYS, broken)), NO_SETTINGS_EDITOR)).toEqual({
      canProceed: false,
      problem: { outputType: "single_label", path: ["label_options"], code: "required" },
    });
  });
});
