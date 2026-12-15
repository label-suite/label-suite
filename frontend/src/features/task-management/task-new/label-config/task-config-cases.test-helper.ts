/**
 * Turns a case of the shared whole-config list
 * (`backend/tests/unit/task/task_config_cases.json`, design D5) into the
 * checker's input. Each case carries the first step's `selection`, the
 * `declarations` it needs in the reduced shape of `output_settings_cases.json`,
 * the selected input type's `itemNameFallbacks` (or `null`), the `document` and
 * the `expected` problems. The backend's twin is `task_config_case_support.py`.
 */
import type { TaskConfigCatalog, TaskSelection } from "./validate-task-config";
import { declarationFromCase } from "./validation-cases.test-helper";

/** The shipped item-name limit the backend's case support checks against. */
const ITEM_NAME_MAX_LENGTH = 100;

/** One case of the shared whole-config list, as parsed from JSON. */
export interface TaskConfigCase {
  /** The case's name; also the test title. */
  name: string;
  /** The first step's selection. */
  selection: TaskSelection;
  /** The declarations and item-name counts to check against. */
  catalog: TaskConfigCatalog;
  /** The whole configuration to check. */
  document: unknown;
  /** The problems the checker must return, in order. */
  expected: { path: (string | number)[]; code: string; outputType: string | null }[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(raw: Record<string, unknown>, name: string): string {
  const value = raw[name];
  if (typeof value !== "string") throw new Error(`case field ${name} is not a string`);
  return value;
}

function strings(value: unknown, name: string): string[] {
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) {
    throw new Error(`case ${name} is not a list of strings`);
  }
  return value;
}

function selectionFromCase(raw: unknown): TaskSelection {
  if (!isRecord(raw)) throw new Error("case selection is not an object");
  return {
    inputType: text(raw, "inputType"),
    outputTypes: strings(raw.outputTypes, "outputTypes"),
  };
}

function catalogFromCase(item: Record<string, unknown>, selection: TaskSelection) {
  const declarations = item.declarations;
  if (!isRecord(declarations)) throw new Error("case declarations is not an object");
  const fallbacks = item.itemNameFallbacks;
  const counts: Record<string, number> =
    fallbacks === null
      ? {}
      : { [selection.inputType]: strings(fallbacks, "itemNameFallbacks").length };
  return {
    declarations: Object.fromEntries(
      Object.entries(declarations).map(([key, raw]) => [key, declarationFromCase(raw)]),
    ),
    itemNameCounts: counts,
    itemNameMaxLength: ITEM_NAME_MAX_LENGTH,
  };
}

function expectedProblem(problem: unknown): TaskConfigCase["expected"][number] {
  if (!isRecord(problem) || !Array.isArray(problem.path)) throw new Error("malformed problem");
  const path = problem.path.map((step: unknown) => {
    if (typeof step !== "string" && typeof step !== "number") throw new Error("bad path");
    return step;
  });
  const outputType = problem.outputType;
  if (outputType !== null && typeof outputType !== "string") {
    throw new Error("bad outputType");
  }
  return { path, code: text(problem, "code"), outputType };
}

/** Reads the parsed case list, failing loudly when a case is not shaped as expected. */
export function taskConfigCases(list: unknown): TaskConfigCase[] {
  if (!Array.isArray(list)) throw new Error("the case list is not an array");
  return list.map((item: unknown) => {
    if (!isRecord(item) || !Array.isArray(item.expected)) throw new Error("malformed case");
    const selection = selectionFromCase(item.selection);
    return {
      name: text(item, "name"),
      selection,
      catalog: catalogFromCase(item, selection),
      document: item.document,
      expected: item.expected.map(expectedProblem),
    };
  });
}
