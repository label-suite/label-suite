/**
 * Turns a declaration fragment of the shared case list
 * (`backend/tests/unit/task/output_settings_cases.json`, design D1) into the
 * checker's input. A case carries only what the rules read: `key`, `kind`,
 * `required` and the check parameters (`maxLength`, `minimum`, `integer`,
 * `minItems`, `dimensionKeys`; a `choice`'s `options` as plain values), with
 * the shared `allow_bypass` already last in `fields`. Everything filled in
 * here (labels, hints, defaults, the preview kind and flags) is never read by
 * the checker. The backend's twin is `output_settings_case_support.py`.
 */
import type { TaskDimensionKeys, TaskOutputSettings } from "@/api/generated/label-suite.schemas";

type SettingField = TaskOutputSettings["fields"][number];

/** One case of the shared list, as parsed from JSON. */
export interface SettingsCase {
  /** The case's name; also the test title. */
  name: string;
  /** The output type's key. */
  outputType: string;
  /** The declaration fragment. */
  declaration: unknown;
  /** The settings fragment to check. */
  settings: unknown;
  /** The problems the checker must return, in order. */
  expected: { path: (string | number)[]; code: string }[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(raw: Record<string, unknown>, name: string): string {
  const value = raw[name];
  if (typeof value !== "string") throw new Error(`case field ${name} is not a string`);
  return value;
}

function numberOrNull(raw: Record<string, unknown>, name: string): number | null {
  const value = raw[name];
  if (value === undefined || value === null) return null;
  if (typeof value !== "number") throw new Error(`case field ${name} is not a number`);
  return value;
}

function dimensionKeys(value: unknown): TaskDimensionKeys {
  if (!isRecord(value)) throw new Error("case dimensionKeys is not an object");
  return {
    name: text(value, "name"),
    min: text(value, "min"),
    max: text(value, "max"),
    step: text(value, "step"),
  };
}

/** A `label_tree`'s three limits; a case without them gets the shipped values. */
function treeLimits(raw: Record<string, unknown>) {
  return {
    maxDepth: numberOrNull(raw, "maxDepth") ?? 8,
    maxNodes: numberOrNull(raw, "maxNodes") ?? 500,
    maxTextLength: numberOrNull(raw, "maxTextLength") ?? 100,
  };
}

/** One case field fragment as a declared field; names are the key, defaults fixed. */
function fieldFromCase(raw: unknown): SettingField {
  if (!isRecord(raw)) throw new Error("case field is not an object");
  const key = text(raw, "key");
  const common = { key, label: key, hint: null, required: raw.required === true };
  switch (raw.kind) {
    case "label_list":
      return { ...common, kind: "label_list", addLabel: key, default: [] };
    case "label_tree":
      return {
        ...common,
        kind: "label_tree",
        addLabel: key,
        ...treeLimits(raw),
        default: [],
      };
    case "tag_list":
      return { ...common, kind: "tag_list", placeholder: null, default: [] };
    case "choice": {
      const values = Array.isArray(raw.options) ? raw.options : [];
      const options = values.map((value) => {
        if (typeof value !== "string") throw new Error("case option is not a string");
        return { value, label: value };
      });
      return { ...common, kind: "choice", options, default: options[0]?.value ?? "" };
    }
    case "boolean":
      return { ...common, kind: "boolean", default: false, alwaysOn: false };
    case "number":
      return {
        ...common,
        kind: "number",
        minimum: numberOrNull(raw, "minimum"),
        integer: raw.integer === true,
        default: null,
      };
    case "text":
      return { ...common, kind: "text", maxLength: numberOrNull(raw, "maxLength"), default: "" };
    case "dimension":
      return {
        ...common,
        kind: "dimension",
        dimensionKeys: dimensionKeys(raw.dimensionKeys),
        default: { name: "", min: 0, max: 1, step: 1 },
      };
    case "dimension_list":
      return {
        ...common,
        kind: "dimension_list",
        minItems: numberOrNull(raw, "minItems") ?? 1,
        default: [],
      };
    default:
      throw new Error(`case field ${key} has an unknown kind`);
  }
}

function strings(value: unknown, name: string): string[] {
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) {
    throw new Error(`case ${name} is not a list of strings`);
  }
  return value;
}

function entitySource(value: unknown): TaskOutputSettings["entitySource"] {
  if (value === undefined || value === null) return null;
  if (!isRecord(value)) throw new Error("case entitySource is not an object");
  return { key: text(value, "key"), outputType: text(value, "outputType") };
}

/** The checker's declaration for one case's fragment. */
export function declarationFromCase(declaration: unknown): TaskOutputSettings {
  if (!isRecord(declaration) || !Array.isArray(declaration.fields)) {
    throw new Error("case declaration has no fields");
  }
  return {
    preview: "slider",
    rendersInput: false,
    rendersEvidence: false,
    showsPreviewTitle: true,
    previewOrder: 1,
    fields: declaration.fields.map(fieldFromCase),
    rejectedKeys: strings(declaration.rejectedKeys, "rejectedKeys").map((key) => ({
      key,
      message: key,
    })),
    retiredKeys: strings(declaration.retiredKeys, "retiredKeys"),
    template: null,
    prefill: null,
    entitySource: entitySource(declaration.entitySource),
  };
}

/** Reads the parsed case list, failing loudly when a case is not shaped as expected. */
export function settingsCases(list: unknown): SettingsCase[] {
  if (!Array.isArray(list)) throw new Error("the case list is not an array");
  return list.map((item: unknown) => {
    if (!isRecord(item) || !Array.isArray(item.expected)) throw new Error("malformed case");
    const expected = item.expected.map((problem: unknown) => {
      if (!isRecord(problem) || !Array.isArray(problem.path)) throw new Error("malformed problem");
      const path = problem.path.map((step: unknown) => {
        if (typeof step !== "string" && typeof step !== "number") throw new Error("bad path");
        return step;
      });
      return { path, code: text(problem, "code") };
    });
    return {
      name: text(item, "name"),
      outputType: text(item, "outputType"),
      declaration: item.declaration,
      settings: item.settings,
      expected,
    };
  });
}
