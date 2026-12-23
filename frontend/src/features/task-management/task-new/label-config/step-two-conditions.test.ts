/**
 * Step two's leave conditions (design D4; clarification Q1, Q25; spec
 * task-creation 「第二步的下一步由三個條件決定」).
 */
import { describe, expect, it } from "vitest";

import { OPTIONS_ZH } from "../task-new-fixtures.test-helper";
import { toConfigDocument, type ConfigDraft } from "./config-document";
import { defaultValues } from "./label-config.test-helper";
import { stepTwoConditions, type DataProblem, type StepTwoInputs } from "./step-two-conditions";
import { taskConfigCatalog, validateTaskConfig } from "./validate-task-config";

const CATALOG = taskConfigCatalog(OPTIONS_ZH);
const KEYS = ["relation_identification", "single_label"];

function problemsOf(values = defaultValues(KEYS)) {
  const draft: ConfigDraft = {
    inputTypeKey: "single_item",
    outputTypeKeys: KEYS,
    outputSettings: values,
    itemNames: [],
  };
  return validateTaskConfig(
    toConfigDocument(draft, CATALOG),
    { inputType: "single_item", outputTypes: KEYS },
    CATALOG,
  );
}

const DATA: DataProblem = {
  kind: "data_error",
  row: 2,
  column: "labels",
  code: "mixed_shapes",
  outputType: "multi_label",
};

function inputs(change: Partial<StepTwoInputs> = {}): StepTwoInputs {
  return {
    prefillReading: false,
    configProblems: problemsOf(),
    dataProblems: [],
    editorStatus: "synced",
    ...change,
  };
}

function broken() {
  const values = defaultValues(KEYS);
  return problemsOf({ ...values, single_label: { ...values.single_label, label_options: [] } });
}

describe("stepTwoConditions", () => {
  it("用預設值就能前進: proceeds on the defaults, empty semantic types included", () => {
    expect(stepTwoConditions(inputs())).toEqual({
      canProceed: true,
      reason: null,
      problem: null,
      problems: [],
    });
  });

  it("帶入讀取中下一步不能點: while the prefill reads, only that reason shows", () => {
    const conditions = stepTwoConditions(
      inputs({
        prefillReading: true,
        configProblems: broken(),
        dataProblems: [DATA],
        editorStatus: "unsaved",
      }),
    );

    expect(conditions).toEqual({
      canProceed: false,
      reason: { kind: "prefill_reading" },
      problem: null,
      problems: [],
    });
  });

  it("必填設定沒過時不能前進: a settings problem names the field, before data problems", () => {
    const conditions = stepTwoConditions(
      inputs({ configProblems: broken(), dataProblems: [DATA], editorStatus: "error" }),
    );

    expect(conditions.canProceed).toBe(false);
    expect(conditions.problem).toEqual({
      outputType: "single_label",
      path: ["label_options"],
      code: "required",
    });
    expect(conditions.reason).toEqual({
      kind: "settings",
      problem: { outputType: "single_label", path: ["label_options"], code: "required" },
    });
  });

  it("gives every settings problem for the fields, while the reason stays the first", () => {
    const values = defaultValues(KEYS);
    const conditions = stepTwoConditions(
      inputs({
        configProblems: problemsOf({
          ...values,
          single_label: { label_options: [{ name: "", color: "#10B981" }], allow_bypass: "no" },
        }),
      }),
    );

    expect(conditions.problems).toEqual([
      { outputType: "single_label", path: ["label_options", 0, "name"], code: "blank_item" },
      { outputType: "single_label", path: ["allow_bypass"], code: "wrong_type" },
    ]);
    expect(conditions.problem).toEqual(conditions.problems[0]);
  });

  it("a whole-config problem outside a fragment is its own reason", () => {
    const problem = {
      path: ["item_names", 0],
      code: "item_names_invalid",
      outputType: null,
    } as const;

    const conditions = stepTwoConditions(inputs({ configProblems: [problem] }));

    expect(conditions).toEqual({
      canProceed: false,
      reason: { kind: "config", problem },
      problem: null,
      problems: [],
    });
  });

  it("[03-02-S157] a data problem comes after settings problems and before the editor", () => {
    const conditions = stepTwoConditions(inputs({ dataProblems: [DATA], editorStatus: "unsaved" }));

    expect(conditions).toEqual({
      canProceed: false,
      reason: { kind: "data", problem: DATA },
      problem: null,
      problems: [],
    });
  });

  it.each(["unsaved", "error"] as const)(
    "[03-02-S76] (rule half) an editor that is %s asks to save first",
    (editorStatus) => {
      expect(stepTwoConditions(inputs({ editorStatus }))).toEqual({
        canProceed: false,
        reason: { kind: "editor_unsaved" },
        problem: null,
        problems: [],
      });
    },
  );

  it("帶入讀取失敗時改用預設值: a prefill that could not be read does not stop", () => {
    expect(stepTwoConditions(inputs({ prefillReading: false })).canProceed).toBe(true);
  });
});
