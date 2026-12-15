/**
 * The check of a whole task configuration (design D5; api-contract §整份設定與
 * `ConfigProblem`). A whole configuration is
 * `{ input_type, item_names?, outputs: [{ type, config }] }`, the content of
 * step two's settings editor. It wraps `validateLabelConfig` for each
 * `config`, prefixing its paths with `["outputs", i, "config"]`, and adds the
 * rules that span the whole document: the first step's selection, item names
 * and the entity-source record. The rules read the declarations only, never an
 * output type's name (Hard Rule 5). The settings editor's save, an upload, the
 * dataset prefill and step two's leave conditions all call this one checker.
 * The backend's `validate_task_config` implements the same rules; both answer
 * `backend/tests/unit/task/task_config_cases.json`.
 */
import type {
  TaskCreationOptionsData,
  TaskOutputSettings,
} from "@/api/generated/label-suite.schemas";

import {
  type SettingsPath,
  type SettingsProblemCode,
  validateLabelConfig,
} from "./validate-label-config";

/** The problem codes of the whole configuration; a fragment keeps its own codes. */
export const configProblemCodes = [
  "wrong_type",
  "required",
  "unknown_key",
  "unknown_output_type",
  "duplicate_output",
  "selection_mismatch",
  "item_names_invalid",
  "source_mismatch",
] as const;

export type ConfigProblemCode = (typeof configProblemCodes)[number];

/** One problem of a whole configuration. */
export interface ConfigProblem {
  /** Where the problem is, from the root; empty for the root itself. */
  path: SettingsPath;
  /** A whole-config code, or the fragment problem's own code. */
  code: ConfigProblemCode | SettingsProblemCode;
  /** The output type whose fragment holds the problem, else `null`. */
  outputType: string | null;
}

/** The first step's choice the configuration must mirror. */
export interface TaskSelection {
  /** The chosen input type's key. */
  inputType: string;
  /** The chosen output types' keys; their order is not checked. */
  outputTypes: readonly string[];
}

/** What a whole configuration is checked against. */
export interface TaskConfigCatalog {
  /** Every output type's settings declaration, by key; `fields` end with the shared ones. */
  declarations: Readonly<Record<string, TaskOutputSettings>>;
  /** For each input type with item names, how many it takes. */
  itemNameCounts: Readonly<Record<string, number>>;
  /** The most code points of one item name. */
  itemNameMaxLength: number;
}

type Found = [SettingsPath, ConfigProblemCode][];

const ROOT_KEYS = new Set(["input_type", "item_names", "outputs"]);
const OUTPUT_KEYS = ["type", "config"] as const;

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The catalog of the creation options, in their language. */
export function taskConfigCatalog(options: TaskCreationOptionsData): TaskConfigCatalog {
  return {
    declarations: Object.fromEntries(
      options.categories.flatMap((category) =>
        category.outputTypes.map((type) => [type.key, type.settings] as const),
      ),
    ),
    itemNameCounts: Object.fromEntries(
      options.inputTypes.flatMap((type) =>
        type.itemNameFallbacks === null ? [] : [[type.key, type.itemNameFallbacks.length] as const],
      ),
    ),
    itemNameMaxLength: options.limits.itemNameMaxLength,
  };
}

function declarationOf(catalog: TaskConfigCatalog, key: unknown): TaskOutputSettings | undefined {
  if (typeof key !== "string" || !Object.hasOwn(catalog.declarations, key)) return undefined;
  return catalog.declarations[key];
}

/** The known output types the document lists, as a set. */
function listedTypes(outputs: readonly unknown[], catalog: TaskConfigCatalog): Set<string> {
  const types = new Set<string>();
  for (const item of outputs) {
    if (!isRecord(item)) continue;
    const key = item.type;
    if (typeof key === "string" && declarationOf(catalog, key) !== undefined) types.add(key);
  }
  return types;
}

function sameSet(a: ReadonlySet<string>, b: readonly string[]): boolean {
  const other = new Set(b);
  return a.size === other.size && [...a].every((key) => other.has(key));
}

function rootProblems(
  document: Readonly<Record<string, unknown>>,
  selection: TaskSelection,
  catalog: TaskConfigCatalog,
): Found {
  const found: Found = [];
  if (!Object.hasOwn(document, "input_type")) found.push([["input_type"], "required"]);
  else if (document.input_type !== selection.inputType) {
    found.push([["input_type"], "selection_mismatch"]);
  }
  const outputs = document.outputs;
  if (!Object.hasOwn(document, "outputs")) found.push([["outputs"], "required"]);
  else if (!Array.isArray(outputs)) found.push([["outputs"], "wrong_type"]);
  else if (!sameSet(listedTypes(outputs, catalog), selection.outputTypes)) {
    found.push([["outputs"], "selection_mismatch"]);
  }
  for (const key of Object.keys(document)) {
    if (!ROOT_KEYS.has(key)) found.push([[key], "unknown_key"]);
  }
  return found;
}

function itemNameProblems(
  document: Readonly<Record<string, unknown>>,
  count: number | undefined,
  maxLength: number,
): Found {
  if (count === undefined) {
    return Object.hasOwn(document, "item_names") ? [[["item_names"], "item_names_invalid"]] : [];
  }
  const names = document.item_names;
  if (!Array.isArray(names) || names.length !== count) {
    return [[["item_names"], "item_names_invalid"]];
  }
  return names.flatMap((name: unknown, i): Found => {
    // Code points, as the backend's len() counts them.
    const valid = typeof name === "string" && Array.from(name).length <= maxLength;
    return valid ? [] : [[["item_names", i], "item_names_invalid"]];
  });
}

function sourceProblems(
  declaration: TaskOutputSettings,
  outputType: string,
  path: SettingsPath,
  config: unknown,
  chosen: ReadonlySet<string>,
): ConfigProblem[] {
  const source = declaration.entitySource;
  if (source === null || !isRecord(config)) return [];
  if (chosen.has(source.outputType) === Object.hasOwn(config, source.key)) return [];
  return [{ path: [...path, source.key], code: "source_mismatch", outputType }];
}

interface OutputContext {
  /** The output types already listed before this item. */
  seen: Set<string>;
  /** The known output types the document lists. */
  chosen: ReadonlySet<string>;
  /** The declarations to check against. */
  catalog: TaskConfigCatalog;
}

function outputShapeProblems(path: SettingsPath, item: Readonly<Record<string, unknown>>) {
  return [
    ...OUTPUT_KEYS.filter((key) => !Object.hasOwn(item, key)).map((key): ConfigProblem => ({
      path: [...path, key],
      code: "required",
      outputType: null,
    })),
    ...Object.keys(item)
      .filter((key) => !(OUTPUT_KEYS as readonly string[]).includes(key))
      .map((key): ConfigProblem => ({
        path: [...path, key],
        code: "unknown_key",
        outputType: null,
      })),
  ];
}

function outputProblems(index: number, item: unknown, context: OutputContext): ConfigProblem[] {
  const path: SettingsPath = ["outputs", index];
  if (!isRecord(item)) return [{ path, code: "wrong_type", outputType: null }];
  const found = outputShapeProblems(path, item);
  const key = item.type;
  const declaration = declarationOf(context.catalog, key);
  if (declaration === undefined || typeof key !== "string") {
    if (Object.hasOwn(item, "type")) {
      found.push({ path: [...path, "type"], code: "unknown_output_type", outputType: null });
    }
    return found;
  }
  if (context.seen.has(key)) {
    found.push({ path: [...path, "type"], code: "duplicate_output", outputType: null });
  }
  context.seen.add(key);
  if (!Object.hasOwn(item, "config")) return found;
  const configPath: SettingsPath = [...path, "config"];
  found.push(...sourceProblems(declaration, key, configPath, item.config, context.chosen));
  for (const problem of validateLabelConfig(key, declaration, item.config)) {
    found.push({ path: [...configPath, ...problem.path], code: problem.code, outputType: key });
  }
  return found;
}

/**
 * Checks a whole task configuration against the first step and the declarations.
 *
 * @param document the whole configuration, normally a JSON object
 * @param selection the first step's input type and output types; the document
 *   mirrors them and cannot change them
 * @param catalog the declarations and item-name counts to check against
 * @returns every problem: the root's (`input_type`, `outputs`, unknown keys),
 *   then `item_names`, then each output in order with its own problems first,
 *   its type, its entity-source record, and its fragment's problems under
 *   `["outputs", i, "config"]`; empty when there is none. A pure function.
 */
export function validateTaskConfig(
  document: unknown,
  selection: TaskSelection,
  catalog: TaskConfigCatalog,
): ConfigProblem[] {
  if (!isRecord(document)) return [{ path: [], code: "wrong_type", outputType: null }];
  const count = Object.hasOwn(catalog.itemNameCounts, selection.inputType)
    ? catalog.itemNameCounts[selection.inputType]
    : undefined;
  const found: ConfigProblem[] = [
    ...rootProblems(document, selection, catalog),
    ...itemNameProblems(document, count, catalog.itemNameMaxLength),
  ].map(([path, code]) => ({ path, code, outputType: null }));
  const outputs = document.outputs;
  if (!Array.isArray(outputs)) return found;
  const context: OutputContext = {
    seen: new Set(),
    chosen: listedTypes(outputs, catalog),
    catalog,
  };
  outputs.forEach((item: unknown, index) => found.push(...outputProblems(index, item, context)));
  return found;
}
