/**
 * New Task's preview and the platform prefill from the same columns (spec
 * annotation-prefill 「和新增任務的對應相同」; annotation-answering design D2):
 * both run `backend/tests/contracts/prefill_source_cases.json`, whose `about`
 * says how to read it. The backend's twins are
 * tests/unit/dataset/test_column_facts.py and tests/unit/task/test_prefill_source_cases.py.
 * A new case in the list needs no change here.
 */
import { describe, expect, it } from "vitest";

import caseList from "../../../../../../backend/tests/contracts/prefill_source_cases.json";
import { defaultSettings } from "../label-config/output-config";
import { mergePrefillSummaries } from "../label-config/prefill/merge-prefill";
import { planPrefill } from "../label-config/prefill/plan-prefill";
import { PREFILL_LIMITS, fileOf } from "../label-config/prefill/prefill.test-helper";
import { taskConfigCatalog } from "../label-config/validate-task-config";
import { OPTIONS_ZH } from "../task-new-fixtures.test-helper";
import { completeColumns, mergeSummaries, outputCounts, summarizeRecords } from "./field-profile";
import type { PrefillColumnSummary } from "./prefill-scan";

/** One output column over all files. */
interface Column {
  /** Its shape, by the platform's name (the page's own under `browser`). */
  shape: string;
  /** Whether every record has a value. */
  complete: boolean;
  /** False when a label or a step is no text, or a path is empty. */
  sound?: boolean;
}

/** What one side makes of a case. */
interface Outcome {
  columns: Record<string, Column>;
  /** The column each output type is prefilled from. */
  sources: Record<string, string>;
}

/** One case of the list. */
interface SourceCase {
  name: string;
  files: Record<string, unknown>[][];
  outputs: string[];
  outputTypes: string[];
  expected: Outcome;
  /** Only where the page differs. */
  browser?: Outcome;
}

// The list is checked in, and each case's own test fails when it is shaped otherwise.
const cases = caseList.cases as unknown as SourceCase[];

const CATALOG = taskConfigCatalog(OPTIONS_ZH);
const UNSOUND = new Set(["non_string_segment", "not_from_root"]);

/** What the page makes of a case's files. */
function onThePage({ files, outputs, outputTypes }: SourceCase) {
  const merged = mergePrefillSummaries(
    files.map((records) => fileOf(records, outputs)),
    PREFILL_LIMITS,
  );
  const { profile } = mergeSummaries(
    files.map((records) => {
      const summary = summarizeRecords(records);
      if (summary === null) throw new Error("the records exceed the summary budget");
      return summary;
    }),
  );
  const draft = {
    inputTypeKey: "single_item",
    outputTypeKeys: outputTypes,
    outputSettings: Object.fromEntries(
      outputTypes.map((key) => {
        const declaration = CATALOG.declarations[key];
        if (declaration === undefined) throw new Error(`no declaration for ${key}`);
        return [key, defaultSettings(declaration)];
      }),
    ),
    itemNames: [],
  };
  const plan = planPrefill(merged, draft, CATALOG, completeColumns(profile));
  const taken = new Set(plan.firstValues.map(([key]) => key));
  return {
    columns: new Map(merged.columns),
    fields: profile.fields,
    sources: Object.fromEntries(plan.sources.filter(([key]) => taken.has(key))),
  };
}

/** The platform's name for a column's shape; the page has two for mixtures. */
function shapeOf({ shape, errors }: PrefillColumnSummary): string {
  if (shape === "mixed" && errors.some(({ code }) => code === "mixed_shapes")) return "mixed_lists";
  return shape === "mixed" || shape === "unknown" ? "other" : shape;
}

/** The shape a case expects of the page, in the platform's names. */
function expectedShape({ shape }: Column): string {
  return shape === "mixed" || shape === "unknown" ? "other" : shape;
}

describe("和新增任務的對應相同", () => {
  it("has cases to compare", () => {
    expect(cases.length).toBeGreaterThan(50);
    expect(new Set(cases.map(({ name }) => name)).size).toBe(cases.length);
  });

  it.each(cases.map((item) => [item.name, item] as const))("%s", (_name, item) => {
    const page = onThePage(item);
    const expected = item.browser ?? item.expected;

    for (const [name, column] of Object.entries(expected.columns)) {
      const found = page.columns.get(name);
      const field = page.fields.get(name);
      if (found === undefined) throw new Error(`the page has no column ${name}`);
      expect(shapeOf(found)).toBe(expectedShape(column));
      expect(found.errors.some(({ code }) => UNSOUND.has(code))).toBe(column.sound === false);
      expect(field !== undefined && outputCounts(field).missing === 0).toBe(column.complete);
    }
    expect(page.sources).toEqual(expected.sources);
  });

  it("differs from the platform only for a triple without positions", () => {
    for (const { expected, browser } of cases.filter((item) => item.browser !== undefined)) {
      expect(Object.values(expected.columns).map(({ shape }) => shape)).toContain("triples");
      expect(browser?.sources).toEqual({});
    }
  });
});
