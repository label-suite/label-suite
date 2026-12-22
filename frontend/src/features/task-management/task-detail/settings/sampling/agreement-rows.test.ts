/**
 * What each output type shows for its agreement metric (iaa-metric-registry
 * design D4; spec task-settings 「抽樣設定逐輸出類型列出指標與生效門檻」;
 * ui-design §每一列怎麼呈現): three states read from the data alone, and the
 * three ways a threshold is written.
 */
import { describe, expect, it } from "vitest";

import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";

import { OPTIONS_ZH } from "../../../task-new/task-new-fixtures.test-helper";
import { settingsData, thresholdsData } from "../settings-fixtures.test-helper";
import {
  agreementRows,
  fillableTypes,
  formatFullThreshold,
  formatThreshold,
  thresholdText,
} from "./agreement-rows";

function detailOf(outputTypes: string[], targets: Record<string, number> = {}, reset?: string[]) {
  const base = settingsData({ outputTypes });
  return {
    ...base,
    sampling: {
      ...base.sampling,
      agreementThresholds: thresholdsData(outputTypes, targets, reset),
    },
  };
}

/** The options with one more output type the screen has never heard of. */
function optionsWithProbe(): TaskCreationOptionsData {
  const [first, ...rest] = OPTIONS_ZH.categories;
  const [shape] = first?.outputTypes ?? [];
  if (first === undefined || shape === undefined) throw new Error("the options are empty");
  const probe = {
    ...shape,
    key: "probe_output",
    name: "探針類型",
    agreementMetric: { name: "測試指標甲", defaultThreshold: 0.65 },
  };
  return {
    ...OPTIONS_ZH,
    categories: [{ ...first, outputTypes: [...first.outputTypes, probe] }, ...rest],
  };
}

describe("agreementRows", () => {
  it("tells the three states apart and keeps the task's order", () => {
    const rows = agreementRows(
      detailOf(["free_text", "sequence_tagging", "entity_recognition"], {
        entity_recognition: 0.755,
      }),
      OPTIONS_ZH,
    );

    expect(rows).toEqual([
      {
        outputType: "free_text",
        typeName: "自由文字",
        metricName: null,
        defaultThreshold: null,
        effectiveThreshold: null,
        wasReset: false,
      },
      {
        outputType: "sequence_tagging",
        typeName: "序列標註",
        metricName: "Krippendorff 單位化 u-α",
        defaultThreshold: null,
        effectiveThreshold: null,
        wasReset: false,
      },
      {
        outputType: "entity_recognition",
        typeName: "實體辨識",
        metricName: "Pairwise Entity-level F1（strict）",
        defaultThreshold: 0.8,
        effectiveThreshold: 0.755,
        wasReset: false,
      },
    ]);
  });

  it("carries each output type's own reset mark", () => {
    const rows = agreementRows(
      detailOf(["entity_recognition", "relation_identification"], {}, ["entity_recognition"]),
      OPTIONS_ZH,
    );

    expect(rows.map((row) => row.wasReset)).toEqual([true, false]);
  });

  it("shows an output type outside the shipped eight from its data", () => {
    const detail = detailOf(["probe_output"]);
    const [stored] = detail.sampling.agreementThresholds;
    if (stored === undefined) throw new Error("no stored threshold");
    detail.sampling.agreementThresholds = [{ ...stored, effectiveThreshold: 0.65 }];

    expect(agreementRows(detail, optionsWithProbe())).toEqual([
      {
        outputType: "probe_output",
        typeName: "探針類型",
        metricName: "測試指標甲",
        defaultThreshold: 0.65,
        effectiveThreshold: 0.65,
        wasReset: false,
      },
    ]);
  });
});

describe("fillableTypes", () => {
  it("lists the output types with a registered default, in the task's order", () => {
    const types = ["relation_identification", "sequence_tagging", "free_text", "multi_label"];

    expect(fillableTypes(agreementRows(detailOf(types), OPTIONS_ZH))).toEqual([
      "relation_identification",
      "multi_label",
    ]);
  });
});

describe("the three ways to write a threshold", () => {
  it.each([
    [0.745, "0.75"],
    [0.285, "0.29"],
    [0.755, "0.76"],
    [0.9, "0.90"],
    [0, "0.00"],
    [1, "1.00"],
  ])("rounds %d half up to two decimals in the view: %s", (value, text) => {
    expect(formatThreshold(value)).toBe(text);
  });

  it.each([
    [0.9, "0.90"],
    [0.8, "0.80"],
    [0.798, "0.798"],
    [1e-7, "0.0000001"],
    [1e-101, `0.${"0".repeat(100)}1`],
    [1, "1.00"],
    [0, "0.00"],
  ])("writes %d whole with at least two decimals in the impact question: %s", (value, text) => {
    expect(formatFullThreshold(value)).toBe(text);
  });

  it.each([
    [0.9, "0.9"],
    [0, "0"],
    [1, "1"],
    [0.755, "0.755"],
    [1e-7, "0.0000001"],
    [0.798, "0.798"],
    [0.1, "0.1"],
    [1e-22, "0.0000000000000000000001"],
    [1.25e-7, "0.000000125"],
    [1e-101, `0.${"0".repeat(100)}1`],
    [Number.MIN_VALUE, `0.${"0".repeat(323)}5`],
  ])("writes %d as a plain decimal for the field: %s", (value, text) => {
    expect(thresholdText(value)).toBe(text);
    expect(Number(thresholdText(value))).toBe(value);
  });
});

/** Every non-test source of this folder, read as text. */
const SOURCES = import.meta.glob<string>("./*.{ts,tsx}", {
  eager: true,
  query: "?raw",
  import: "default",
});

describe("lint: no output type is hardcoded (Hard Rule 5)", () => {
  it("finds none of the shipped identifiers or names in settings/sampling/", () => {
    const files = Object.entries(SOURCES).filter(([path]) => !path.includes(".test"));
    const types = OPTIONS_ZH.categories.flatMap((category) => category.outputTypes);

    expect(files.length).toBeGreaterThan(5);
    expect(new Set(types.map((type) => type.key)).size).toBe(8);
    for (const [path, source] of files) {
      for (const type of types) {
        expect(source, `${path} names ${type.key}`).not.toContain(type.key);
        expect(source, `${path} names ${type.name}`).not.toContain(type.name);
      }
    }
  });
});
