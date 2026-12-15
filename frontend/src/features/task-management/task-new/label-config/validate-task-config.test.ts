/**
 * The whole-config checker (design D5; spec task-label-config 「整份設定的檢查」
 * 「階層標籤的上限與三個入口共用的檢查」). The backend's `validate_task_config`
 * answers the same shared case list, so the two checkers cannot drift.
 */
import { describe, expect, it } from "vitest";

import caseList from "../../../../../../backend/tests/unit/task/task_config_cases.json";
import { OPTIONS_EN, OPTIONS_ZH } from "../task-new-fixtures.test-helper";
import { defaultSettings } from "./output-config";
import { taskConfigCases } from "./task-config-cases.test-helper";
import { configProblemCodes, taskConfigCatalog, validateTaskConfig } from "./validate-task-config";

const CASES = taskConfigCases(caseList);

describe("validateTaskConfig: the shared case list", () => {
  it("has a case for every config code and at least four clean cases", () => {
    const codes = new Set(
      CASES.flatMap((item) =>
        item.expected
          .filter((problem) => problem.outputType === null || problem.code === "source_mismatch")
          .map((problem) => problem.code),
      ),
    );

    expect([...codes].sort()).toEqual([...configProblemCodes].sort());
    expect(CASES.filter((item) => item.expected.length === 0).length).toBeGreaterThanOrEqual(4);
  });

  it.each(CASES.map((item) => [item.name, item] as const))("%s", (_name, item) => {
    const before = structuredClone(item.document);

    const problems = validateTaskConfig(item.document, item.selection, item.catalog);

    expect(problems).toEqual(item.expected);
    expect(item.document).toEqual(before);
  });
});

describe("validateTaskConfig: odd values", () => {
  const valid = CASES.find((item) => item.name === "a valid whole config has no problem");

  it.each([
    ["arrays where strings belong", { input_type: ["x"], outputs: [{ type: ["a"], config: [] }] }],
    [
      "non-objects and an object type",
      { input_type: "single_item", outputs: [null, 1, { type: { a: 1 } }] },
    ],
    ["null", null],
    [
      "a prototype key as a type",
      { input_type: "single_item", outputs: [{ type: "constructor", config: {} }] },
    ],
  ])("returns problems, not exceptions, for %s", (_name, document) => {
    if (valid === undefined) throw new Error("the clean case is missing");

    const problems = validateTaskConfig(document, valid.selection, valid.catalog);

    expect(problems.length).toBeGreaterThan(0);
  });
});

describe("taskConfigCatalog: the creation options", () => {
  it.each([
    ["zh-TW", OPTIONS_ZH],
    ["en", OPTIONS_EN],
  ] as const)("accepts the shipped defaults in %s", (_locale, options) => {
    const catalog = taskConfigCatalog(options);
    const keys = ["entity_recognition", "relation_identification"];
    const outputs = keys.map((key) => {
      const declaration = catalog.declarations[key];
      if (declaration === undefined) throw new Error(`no declaration for ${key}`);
      return { type: key, config: defaultSettings(declaration) };
    });
    const relation = outputs[1];
    if (relation === undefined) throw new Error("no relation output");
    relation.config.source_output = "entity_recognition";

    const problems = validateTaskConfig(
      { input_type: "item_pair", item_names: ["premise", ""], outputs },
      { inputType: "item_pair", outputTypes: keys },
      catalog,
    );

    expect(catalog.itemNameCounts).toEqual({ item_pair: 2 });
    expect(catalog.itemNameMaxLength).toBe(options.limits.itemNameMaxLength);
    expect(problems).toEqual([]);
  });
});
