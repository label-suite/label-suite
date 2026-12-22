/**
 * What step two reads from the draft's prefill (design D4, D5; spec S157): the
 * data problems with the selection overflow, and the previews' first values,
 * rejected annotations and sources by output type.
 */
import { describe, expect, it } from "vitest";

import type { TaskOutputSettings } from "@/api/generated/label-suite.schemas";

import { dataProblemsOf, previewPrefillFrom } from "./draft-preview";
import type { CheckedPrefill } from "./prefill/check-prefill-positions";
import type { PrefillPlan } from "./prefill/plan-prefill";

function plan(overrides: Partial<PrefillPlan>): PrefillPlan {
  return {
    outputSettings: null,
    seeded: [],
    sources: [["multi_label", "Output"]],
    firstValues: [],
    selectionCounts: [],
    errors: [],
    problems: [],
    ...overrides,
  };
}

function declaration(prefill: TaskOutputSettings["prefill"]): TaskOutputSettings {
  return {
    entitySource: null,
    fields: [],
    prefill,
    preview: "multi_label",
    previewOrder: 1,
    rejectedKeys: [],
    rendersEvidence: false,
    rendersInput: true,
    retiredKeys: [],
    showsPreviewTitle: false,
    template: "multi_label",
  } as unknown as TaskOutputSettings;
}

const LIMITED = declaration({
  seeds: "label_options",
  selectionLimit: "max_selections",
  shapes: [],
});
const TREE = [{ id: "a", children: [{ id: "b" }, "not a node"] }, { id: "c" }];

function source(settings: Record<string, unknown>, value: PrefillPlan | null) {
  return { outputSettings: { multi_label: settings }, prefill: { plan: value } } as never;
}

describe("dataProblemsOf", () => {
  it("has none before the prefill has a plan", () => {
    expect(dataProblemsOf(source({}, null), {})).toEqual([]);
  });

  it("lists the data errors and a selection overflow in row order", () => {
    const found = plan({
      errors: [{ row: 9, column: "Output", code: "too_many_values", outputType: "x" }],
      selectionCounts: [["multi_label", [1, 2, 3, 3]]],
    });

    const problems = dataProblemsOf(source({ max_selections: 2, label_options: TREE }, found), {
      multi_label: LIMITED,
    });

    expect(problems.map((problem) => problem.row)).toEqual([3, 9]);
    expect(problems[0]).toMatchObject({
      kind: "too_many_selected",
      column: "Output",
      max: 2,
      outputType: "multi_label",
    });
  });

  it("skips a type without a declaration, a limit, a tree key or an overflow", () => {
    const counts = plan({ selectionCounts: [["multi_label", [1, 2, 3]]] });
    const settings = { max_selections: 2, label_options: TREE };

    expect(dataProblemsOf(source(settings, counts), {})).toEqual([]);
    expect(dataProblemsOf(source(settings, counts), { multi_label: declaration(null) })).toEqual(
      [],
    );
    expect(
      dataProblemsOf(source({ max_selections: "two", label_options: TREE }, counts), {
        multi_label: LIMITED,
      }),
    ).toEqual([]);
    expect(
      dataProblemsOf(source({ max_selections: 9, label_options: TREE }, counts), {
        multi_label: LIMITED,
      }),
    ).toEqual([]);
    expect(
      dataProblemsOf(source({ max_selections: 2, label_options: "x" }, counts), {
        multi_label: LIMITED,
      }),
    ).toEqual([]);
  });

  it("names no column when the plan has no source for the type", () => {
    const counts = plan({ sources: [], selectionCounts: [["multi_label", [1, 2, 3]]] });

    const [problem] = dataProblemsOf(source({ max_selections: 2, label_options: TREE }, counts), {
      multi_label: LIMITED,
    });

    expect(problem).toMatchObject({ kind: "too_many_selected", column: "" });
  });
});

describe("previewPrefillFrom", () => {
  it("is empty without a plan and keeps the version", () => {
    const result = previewPrefillFrom({ plan: null, checked: null, version: 4 }, []);

    expect(result.version).toBe(4);
    expect(result.firstValues.size).toBe(0);
    expect(result.sources.size).toBe(0);
  });

  it("takes each type's accepted value, groups the rejected by type and the problems by type", () => {
    const checked: CheckedPrefill = {
      accepted: { values: [["Output", { shape: "label", value: "joy" }]] },
      rejected: [
        { column: "Output", segment: null, start: 1, end: 2, reason: "outOfRange" },
        { column: "Other", segment: null, start: 3, end: 4, reason: "missingSegment" },
      ],
    };
    const found = plan({
      sources: [
        ["multi_label", "Output"],
        ["sequence_tagging", "Spans"],
      ],
      firstValues: [
        ["multi_label", null],
        ["other_type", null],
      ],
    });
    const problem = {
      kind: "data_error",
      row: 1,
      column: "Output",
      code: "too_many_values",
      outputType: "multi_label",
    } as const;

    const result = previewPrefillFrom({ plan: found, checked, version: 1 }, [problem]);

    expect(result.firstValues.get("multi_label")).toEqual({ shape: "label", value: "joy" });
    expect(result.firstValues.get("other_type")).toBeNull();
    expect([...result.rejected.keys()]).toEqual(["multi_label"]);
    expect(result.problems.get("multi_label")).toEqual([problem]);
    expect(result.sources.get("sequence_tagging")).toBe("Spans");
  });
});
