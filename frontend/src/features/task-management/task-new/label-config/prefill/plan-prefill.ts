/**
 * Matches the merged output columns to the chosen output types and seeds
 * their settings (system-design §從資料集帶入的資料從哪裡來 第 5 條、§帶入的種法;
 * design D6; clarification Q1, Q11). A pure function on the main thread.
 *
 * - A column goes to a type only when its shape matches exactly one chosen
 *   type's `prefill.shapes` (`label` and `text` are one candidate set); no
 *   match or several is no prefill and no error, and two columns matching one
 *   type both go nowhere (Q11).
 * - A matched column with data errors blocks that type's prefill; the errors
 *   carry the row, the column and the type. A column mixing flat labels and
 *   paths is matched by the type that takes either.
 * - A matched column with a record without a value (in any file) still seeds
 *   the settings, but prefills nothing and lists no error; with a data error
 *   too it seeds nothing either (spec 03-02 第 14, 15 條, Q52). Matching comes
 *   first: such a column keeps its place, and no other column takes it.
 * - Seeding follows the shape and the seeded field's kind only (Hard Rule 5).
 *   The seeded whole config is checked with `validateTaskConfig`; any problem
 *   and nothing is applied (`outputSettings` is null).
 */
import type { TaskOutputSettings } from "@/api/generated/label-suite.schemas";

import type {
  PrefillColumnSummary,
  PrefillErrorCode,
  PrefillValue,
} from "../../dataset/prefill-scan";
import { toConfigDocument, type ConfigDraft } from "../config-document";
import type { OutputSettingsValue } from "../output-config";
import {
  validateTaskConfig,
  type ConfigProblem,
  type TaskConfigCatalog,
} from "../validate-task-config";
import type { MergedPrefill } from "./merge-prefill";
import { seedValue } from "./seed-settings";

/** One data error, as step two lists it. */
export interface PrefillDataError {
  /** The row, from 1, counted across files. */
  row: number;
  /** The output column. */
  column: string;
  /** What is wrong. */
  code: PrefillErrorCode;
  /** The output type it blocks. */
  outputType: string;
}

/** What the prefill does to step two. */
export interface PrefillPlan {
  /** The seeded settings of every chosen type; null when the check stopped them. */
  outputSettings: Record<string, OutputSettingsValue> | null;
  /** Each seeded setting as `[outputType, fieldKey]`. */
  seeded: [string, string][];
  /** Each matched type and its column, in the chosen order. */
  sources: [string, string][];
  /** The preview's first-record value of each matched, unblocked type whose column is complete. */
  firstValues: [string, PrefillValue | null][];
  /** The selection counts of each of those types that builds a tree. */
  selectionCounts: [string, number[]][];
  /** The data errors, in row order. */
  errors: PrefillDataError[];
  /** The check's problems with the seeded config; empty when it was applied. */
  problems: ConfigProblem[];
}

const UNUSABLE = new Set(["mixed", "unknown", "empty"]);
const LIST_SHAPES = new Set(["label_list", "label_paths"]);

function accepts(declaration: TaskOutputSettings, shape: string): boolean {
  const shapes: readonly string[] = declaration.prefill?.shapes ?? [];
  if (shapes.includes(shape)) return true;
  return shape === "label" && shapes.includes("text");
}

/** The chosen types a column could prefill. */
function candidates(
  column: PrefillColumnSummary,
  chosen: readonly [string, TaskOutputSettings][],
): string[] {
  if (column.shape === "mixed" && column.errors.some((item) => item.code === "mixed_shapes")) {
    return chosen
      .filter(([, declaration]) => [...LIST_SHAPES].some((shape) => accepts(declaration, shape)))
      .map(([key]) => key);
  }
  if (UNUSABLE.has(column.shape)) return [];
  return chosen.filter(([, declaration]) => accepts(declaration, column.shape)).map(([key]) => key);
}

/** Each type's one column, by Q11; a type matched by two columns gets none. */
function match(
  columns: readonly [string, PrefillColumnSummary][],
  chosen: readonly [string, TaskOutputSettings][],
): Map<string, string> {
  const byType = new Map<string, string[]>();
  for (const [name, column] of columns) {
    const found = candidates(column, chosen);
    const [only] = found;
    if (found.length === 1 && only !== undefined)
      byType.set(only, [...(byType.get(only) ?? []), name]);
  }
  const result = new Map<string, string>();
  for (const [key] of chosen) {
    const names = byType.get(key) ?? [];
    const [name] = names;
    if (names.length === 1 && name !== undefined) result.set(key, name);
  }
  return result;
}

/**
 * The first row selecting more nodes than `maxSelections` allows, with how
 * many it selects (S157), from the counts the Worker found once; null when
 * none does. A limit of 0, or one above the selectable count, is no limit.
 */
export function selectionOverflow(
  selectionCounts: readonly number[],
  maxSelections: number,
  selectableCount: number,
): { row: number; count: number } | null {
  if (maxSelections <= 0 || maxSelections > selectableCount) return null;
  const row = selectionCounts[maxSelections];
  if (row === undefined) return null;
  const extra = selectionCounts.slice(maxSelections).filter((item) => item === row).length;
  return { row, count: maxSelections + extra };
}

/**
 * Plans the prefill of step two.
 *
 * @param merged the merged summaries of every file
 * @param draft the draft's current config, which the plan never changes
 * @param catalog the declarations of the creation options
 * @param completeColumns the columns every record of every file has a value in
 */
export function planPrefill(
  merged: MergedPrefill,
  draft: ConfigDraft,
  catalog: TaskConfigCatalog,
  completeColumns: ReadonlySet<string>,
): PrefillPlan {
  const chosen = draft.outputTypeKeys.flatMap((key): [string, TaskOutputSettings][] => {
    const declaration = Object.hasOwn(catalog.declarations, key)
      ? catalog.declarations[key]
      : undefined;
    return declaration === undefined ? [] : [[key, declaration]];
  });
  const columns = new Map(merged.columns);
  const firstValues = new Map(merged.firstRecord?.values ?? []);
  const plan: PrefillPlan = {
    outputSettings: null,
    seeded: [],
    sources: [],
    firstValues: [],
    selectionCounts: [],
    errors: [],
    problems: [],
  };
  const settings: Record<string, OutputSettingsValue> = { ...draft.outputSettings };
  for (const [key, name] of match(merged.columns, chosen)) {
    const column = columns.get(name);
    const declaration = catalog.declarations[key];
    if (column === undefined || declaration === undefined) continue;
    plan.sources.push([key, name]);
    const complete = completeColumns.has(name);
    if (column.errors.length > 0) {
      const errors = complete ? column.errors : [];
      plan.errors.push(...errors.map((item) => ({ ...item, column: name, outputType: key })));
      continue;
    }
    if (complete) {
      plan.firstValues.push([key, firstValues.get(name) ?? null]);
      if (LIST_SHAPES.has(column.shape)) plan.selectionCounts.push([key, column.selectionCounts]);
    }
    const seed = seedValue(declaration, column);
    const current = settings[key];
    if (seed === null || current === undefined) continue;
    settings[key] = { ...current, [seed.key]: seed.value };
    plan.seeded.push([key, seed.key]);
  }
  plan.errors.sort((a, b) => a.row - b.row);
  const selection = { inputType: draft.inputTypeKey ?? "", outputTypes: draft.outputTypeKeys };
  plan.problems = validateTaskConfig(
    toConfigDocument({ ...draft, outputSettings: settings }, catalog),
    selection,
    catalog,
  );
  plan.outputSettings = plan.problems.length === 0 ? settings : null;
  return plan;
}
