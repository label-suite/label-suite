/**
 * The one settings checker of the frontend (design D1; api-contract §共用的檢查規則).
 * It checks one output type's settings fragment against that type's
 * declaration and returns every problem as `{ outputType, path, code }`. The
 * rules belong to field kinds, never to output types, so a new output type
 * built from existing kinds needs no code here (Hard Rule 5). The backend's
 * `validate_output_settings` implements the same rules; both answer the shared
 * case list `backend/tests/unit/task/output_settings_cases.json`.
 *
 * Order: field by field in declaration order, the problems of one field in
 * the code order below (stable, so items keep their order); then the
 * fragment-level rejected, retired and unknown keys, each in the fragment's
 * key order. A pure function: it never changes its input.
 */
import type {
  ChoiceField,
  DimensionListField,
  NumberField,
  TaskDimensionKeys,
  TaskOutputSettings,
  TextField,
} from "@/api/generated/label-suite.schemas";

/** The problem codes, in the order the problems of one field are listed. */
export const settingsProblemCodes = [
  "required",
  "wrong_type",
  "blank_item",
  "invalid_color",
  "duplicate_id",
  "not_an_option",
  "below_minimum",
  "not_an_integer",
  "blank_text",
  "too_long",
  "min_not_below_max",
  "step_not_positive",
  "too_few_items",
  "rejected_key",
  "retired_key",
  "unknown_key",
] as const;

export type SettingsProblemCode = (typeof settingsProblemCodes)[number];

/** Where a problem is, from a key of the fragment, e.g. `["dimensions", 1, "step"]`. */
export type SettingsPath = readonly (string | number)[];

/** One problem of a settings fragment. */
export interface SettingsProblem {
  /** The output type's key. */
  outputType: string;
  /** Where the problem is; empty when the fragment is not an object. */
  path: SettingsPath;
  /** What is wrong. */
  code: SettingsProblemCode;
}

type SettingField = TaskOutputSettings["fields"][number];
type Found = [SettingsPath, SettingsProblemCode][];

const RANK = new Map<SettingsProblemCode, number>(settingsProblemCodes.map((code, i) => [code, i]));
const COLOR = /^#[0-9A-Fa-f]{6}$/;
const DIMENSION_PARTS = ["name", "min", "max", "step"] as const;
const PLAIN_KEYS: TaskDimensionKeys = { name: "name", min: "min", max: "max", step: "step" };

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A finite JSON number; a boolean, NaN or Infinity is not one. */
function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** Blank after trimming white space, as Python's `str.strip`. */
function isBlank(value: string): boolean {
  return value.trim() === "";
}

function empty(field: SettingField, path: SettingsPath): Found {
  return field.required ? [[path, "required"]] : [];
}

function nameProblems(
  path: SettingsPath,
  item: Readonly<Record<string, unknown>>,
  blank: SettingsProblemCode,
): Found {
  const name = item.name;
  if (typeof name !== "string") return [[[...path, "name"], "wrong_type"]];
  return isBlank(name) ? [[[...path, "name"], blank]] : [];
}

function labelProblems(path: SettingsPath, item: unknown, nullableColor: boolean): Found {
  if (!isRecord(item)) return [[path, "wrong_type"]];
  const found = nameProblems(path, item, "blank_item");
  const color = item.color;
  if ((color === null || color === undefined) && nullableColor) return found;
  if (typeof color !== "string") return [...found, [[...path, "color"], "wrong_type"]];
  return COLOR.test(color) ? found : [...found, [[...path, "color"], "invalid_color"]];
}

function labelList(field: SettingField, path: SettingsPath, value: unknown): Found {
  if (!Array.isArray(value)) return [[path, "wrong_type"]];
  const found = value.flatMap((item: unknown, i) => labelProblems([...path, i], item, false));
  return value.length > 0 ? found : empty(field, path);
}

function nodeProblems(
  path: SettingsPath,
  node: Readonly<Record<string, unknown>>,
  seen: Set<string>,
): Found {
  const found = labelProblems(path, node, true);
  const id = node.id;
  if (typeof id !== "string") found.push([[...path, "id"], "wrong_type"]);
  else if (seen.has(id)) found.push([[...path, "id"], "duplicate_id"]);
  seen.add(String(id));
  if (!Array.isArray(node.children)) found.push([[...path, "children"], "wrong_type"]);
  return found;
}

/** Walks the tree in pre-order, so a repeated id is reported at the later node. */
function labelTree(field: SettingField, path: SettingsPath, value: unknown): Found {
  if (!Array.isArray(value)) return [[path, "wrong_type"]];
  const found: Found = [];
  const seen = new Set<string>();
  const stack: [SettingsPath, unknown][] = value
    .map((node: unknown, i): [SettingsPath, unknown] => [[...path, i], node])
    .reverse();
  for (let next = stack.pop(); next !== undefined; next = stack.pop()) {
    const [nodePath, node] = next;
    if (!isRecord(node)) {
      found.push([nodePath, "wrong_type"]);
      continue;
    }
    found.push(...nodeProblems(nodePath, node, seen));
    const children = node.children;
    if (Array.isArray(children)) {
      stack.push(
        ...children
          .map((child: unknown, i): [SettingsPath, unknown] => [
            [...nodePath, "children", i],
            child,
          ])
          .reverse(),
      );
    }
  }
  return value.length > 0 ? found : empty(field, path);
}

function tagList(field: SettingField, path: SettingsPath, value: unknown): Found {
  if (!Array.isArray(value)) return [[path, "wrong_type"]];
  const found: Found = [];
  value.forEach((tag: unknown, i) => {
    if (typeof tag !== "string") found.push([[...path, i], "wrong_type"]);
    else if (isBlank(tag)) found.push([[...path, i], "blank_item"]);
  });
  return value.length > 0 ? found : empty(field, path);
}

function choice(field: ChoiceField, path: SettingsPath, value: unknown): Found {
  if (typeof value !== "string") return [[path, "wrong_type"]];
  return field.options.some((option) => option.value === value) ? [] : [[path, "not_an_option"]];
}

function partProblem(
  part: (typeof DIMENSION_PARTS)[number],
  value: unknown,
): SettingsProblemCode | null {
  if (value === null || value === undefined) return "required";
  if (part === "name") {
    if (typeof value !== "string") return "wrong_type";
    return isBlank(value) ? "blank_text" : null;
  }
  return isNumber(value) ? null : "wrong_type";
}

function dimension(
  path: SettingsPath,
  values: Readonly<Record<string, unknown>>,
  keys: TaskDimensionKeys,
): Found {
  const found: Found = [];
  for (const part of DIMENSION_PARTS) {
    const code = partProblem(part, values[keys[part]]);
    if (code !== null) found.push([[...path, keys[part]], code]);
  }
  const low = values[keys.min];
  const high = values[keys.max];
  const step = values[keys.step];
  if (isNumber(low) && isNumber(high) && low >= high) {
    found.push([[...path, keys.min], "min_not_below_max"]);
  }
  if (isNumber(step) && step <= 0) found.push([[...path, keys.step], "step_not_positive"]);
  return found;
}

function dimensionList(field: DimensionListField, path: SettingsPath, value: unknown): Found {
  if (!Array.isArray(value)) return [[path, "wrong_type"]];
  const found: Found = [];
  if (value.length < field.minItems) found.push([path, "too_few_items"]);
  value.forEach((item: unknown, i) => {
    if (isRecord(item)) found.push(...dimension([...path, i], item, PLAIN_KEYS));
    else found.push([[...path, i], "wrong_type"]);
  });
  return found;
}

function numberProblems(field: NumberField, path: SettingsPath, value: unknown): Found {
  if (!isNumber(value)) return [[path, "wrong_type"]];
  const found: Found = [];
  if (field.minimum !== null && value < field.minimum) found.push([path, "below_minimum"]);
  if (field.integer && !Number.isInteger(value)) found.push([path, "not_an_integer"]);
  return found;
}

function textProblems(field: TextField, path: SettingsPath, value: unknown): Found {
  if (typeof value !== "string") return [[path, "wrong_type"]];
  const found: Found = [];
  if (field.required && isBlank(value)) found.push([path, "blank_text"]);
  // maxLength counts Unicode code points, as the backend's len() does.
  if (field.maxLength !== null && Array.from(value).length > field.maxLength) {
    found.push([path, "too_long"]);
  }
  return found;
}

/** The checks of a present, non-null value, by the field's kind. */
function checkValue(field: SettingField, path: SettingsPath, value: unknown): Found {
  switch (field.kind) {
    case "label_list":
      return labelList(field, path, value);
    case "label_tree":
      return labelTree(field, path, value);
    case "tag_list":
      return tagList(field, path, value);
    case "choice":
      return choice(field, path, value);
    case "boolean":
      return typeof value === "boolean" ? [] : [[path, "wrong_type"]];
    case "number":
      return numberProblems(field, path, value);
    case "text":
      return textProblems(field, path, value);
    case "dimension_list":
      return dimensionList(field, path, value);
    case "dimension":
      return [];
  }
}

function checkField(field: SettingField, settings: Readonly<Record<string, unknown>>): Found {
  if (field.kind === "dimension") {
    const keys = field.dimensionKeys;
    if (!field.required && !DIMENSION_PARTS.some((part) => Object.hasOwn(settings, keys[part]))) {
      return [];
    }
    return dimension([], settings, keys);
  }
  const path: SettingsPath = [field.key];
  const value = settings[field.key];
  if (value !== null && value !== undefined) return checkValue(field, path, value);
  if (field.required) {
    return [[path, field.kind === "dimension_list" ? "too_few_items" : "required"]];
  }
  if (!Object.hasOwn(settings, field.key) || field.kind === "number") return [];
  return [[path, "wrong_type"]];
}

/** The fragment keys a field holds: four for a `dimension`, otherwise its key. */
function settingsKeys(field: SettingField): string[] {
  if (field.kind === "dimension") return DIMENSION_PARTS.map((part) => field.dimensionKeys[part]);
  return [field.key];
}

function settingsLevel(
  declaration: TaskOutputSettings,
  settings: Readonly<Record<string, unknown>>,
): Found {
  const declared = new Set(declaration.fields.flatMap(settingsKeys));
  const rejected = new Set(declaration.rejectedKeys.map((item) => item.key));
  const retired = new Set(declaration.retiredKeys);
  const extra = Object.keys(settings).filter((key) => !declared.has(key));
  return [
    ...extra
      .filter((key) => rejected.has(key))
      .map((key): Found[number] => [[key], "rejected_key"]),
    ...extra
      .filter((key) => retired.has(key) && !rejected.has(key))
      .map((key): Found[number] => [[key], "retired_key"]),
    ...extra
      .filter((key) => !rejected.has(key) && !retired.has(key))
      .map((key): Found[number] => [[key], "unknown_key"]),
  ];
}

function byRank(a: Found[number], b: Found[number]): number {
  return (RANK.get(a[1]) ?? 0) - (RANK.get(b[1]) ?? 0);
}

/**
 * Checks one output type's settings fragment against its declaration.
 *
 * @param outputType the output type's key, copied into every problem
 * @param declaration its declaration; `fields` already ends with the shared ones
 * @param settings the fragment, normally a JSON object
 * @returns every problem in the backend's order; empty when there is none
 */
export function validateLabelConfig(
  outputType: string,
  declaration: TaskOutputSettings,
  settings: unknown,
): SettingsProblem[] {
  if (!isRecord(settings)) return [{ outputType, path: [], code: "wrong_type" }];
  const found: Found = [
    ...declaration.fields.flatMap((field) => checkField(field, settings).sort(byRank)),
    ...settingsLevel(declaration, settings),
  ];
  return found.map(([path, code]) => ({ outputType, path, code }));
}
