/**
 * The settings editor's error line (ui-design §設定檔工具卡 錯誤列; clarification
 * Q8, Q28). A syntax error reads 「第 {行} 行第 {字} 字：{原因}」; a problem of
 * the whole config reads 「{輸出類型名稱} › {欄位路徑}：{原因}」, or
 * 「{路徑}：{原因}」 when it belongs to no output type. In the path a field is
 * named by its label, a tree node by its id (its place when it has none), a
 * dimension by its name, and any other list item by its place from 1.
 *
 * The reasons reuse the sentences the tree and the blocker already show; a
 * rejected key reads its declaration's own message; the rest come from
 * `labelConfig.configTools.reasons` (Q28).
 */
import { useTranslation } from "react-i18next";

import type { TaskOutputSettings } from "@/api/generated/label-suite.schemas";

import type { EditorProblem } from "../config-editor";
import { treeMessageOf } from "../settings/taxonomy-tree-model";
import {
  settingsProblemCodes,
  type SettingsPath,
  type SettingsProblemCode,
} from "../validate-label-config";
import type { ConfigProblem, TaskConfigCatalog } from "../validate-task-config";

/** An output type as the error line names it. */
export interface NamedOutputType {
  /** The output type's key. */
  key: string;
  /** Its name in the interface language. */
  name: string;
}

/** What the error line reads besides the problem. */
export interface ConfigErrorContext {
  /** The declarations the problem's field and limits come from. */
  catalog: TaskConfigCatalog;
  /** The chosen output types' names; another type is named by its key. */
  types: readonly NamedOutputType[];
  /** The parsed editor text, for node ids and dimension names; anything else names by place. */
  document: unknown;
  /**
   * Where the three choices are made, for a selection mismatch: New Task's
   * 「第一步」 when absent, the settings tab's 「基本資料」 (task-settings-edit design D10).
   */
  place?: string;
}

type Translate = (key: string, options?: Record<string, unknown>) => string;
type SettingField = TaskOutputSettings["fields"][number];

/** The output prefix every fragment problem's path starts with. */
const CONFIG_PREFIX_LENGTH = 3;

const GENERIC_REASONS: Readonly<Record<string, string>> = {
  syntax: "syntax",
  duplicate_key: "duplicateKey",
  alias: "alias",
  tag: "tag",
  wrong_type: "wrongType",
  required: "required",
  unknown_key: "unknownKey",
  unknown_output_type: "unknownOutputType",
  duplicate_output: "duplicateOutput",
  item_names_invalid: "itemNamesInvalid",
  source_mismatch: "sourceMismatch",
  blank_item: "blankItem",
  not_an_option: "notAnOption",
  below_minimum: "belowMinimum",
  not_an_integer: "notAnInteger",
  blank_text: "blankText",
  retired_key: "retiredKey",
};

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The value at `path` in `value`, or undefined where the path leaves it. */
function at(value: unknown, path: SettingsPath): unknown {
  let current = value;
  for (const segment of path) {
    if (typeof segment === "number")
      current = Array.isArray(current) ? current[segment] : undefined;
    else current = isRecord(current) ? current[segment] : undefined;
  }
  return current;
}

function placeOf(index: number): string {
  return String(index + 1);
}

function textOf(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

/** A tree path after the field: node ids, without `children` and a trailing `id`. */
function treeSegments(rest: SettingsPath, tree: unknown): string[] {
  const words: string[] = [];
  let list: unknown = tree;
  rest.forEach((segment, i) => {
    const node: unknown = typeof segment === "number" && Array.isArray(list) ? list[segment] : null;
    if (typeof segment === "number") {
      words.push((isRecord(node) ? textOf(node.id) : null) ?? placeOf(segment));
      list = isRecord(node) ? node.children : undefined;
      return;
    }
    const last = i === rest.length - 1;
    if (segment === "children" && !last) return;
    if (segment === "id" && last) return;
    words.push(segment);
  });
  return words;
}

/** A list path after the field: a dimension by its name, other items by place. */
function listSegments(rest: SettingsPath, list: unknown): string[] {
  return rest.map((segment) => {
    if (typeof segment !== "number") return segment;
    const item: unknown = Array.isArray(list) ? list[segment] : undefined;
    return (isRecord(item) ? textOf(item.name) : null) ?? placeOf(segment);
  });
}

/** Where a fragment problem is, from its field on. */
function fragmentPath(
  rest: SettingsPath,
  field: SettingField | undefined,
  config: unknown,
): string[] {
  const [key, ...after] = rest;
  if (key === undefined) return [];
  const head = field?.label ?? String(key);
  const value = at(config, [key]);
  const tail =
    field?.kind === "label_tree" ? treeSegments(after, value) : listSegments(after, value);
  return [head, ...tail];
}

/** The name a dimension problem reads: the list item's, or the single dimension's. */
function dimensionName(
  declaration: TaskOutputSettings,
  rest: SettingsPath,
  config: unknown,
): string {
  const [key, index] = rest;
  if (typeof key === "string" && typeof index === "number") {
    return textOf(at(config, [key, index, "name"])) ?? "";
  }
  const field = declaration.fields.find((entry) => entry.kind === "dimension");
  return field?.kind === "dimension" ? (textOf(at(config, [field.dimensionKeys.name])) ?? "") : "";
}

const SETTINGS_CODES: ReadonlySet<string> = new Set(settingsProblemCodes);
const NOT_TREE_SENTENCES: ReadonlySet<string> = new Set([
  "rejected_key",
  "unknown_key",
  "retired_key",
]);

function isSettingsCode(code: string): code is SettingsProblemCode {
  return SETTINGS_CODES.has(code);
}

function treeReason(
  field: SettingField,
  rest: SettingsPath,
  code: ConfigProblem["code"],
  t: Translate,
): string | null {
  if (field.kind !== "label_tree" || !isSettingsCode(code) || NOT_TREE_SENTENCES.has(code)) {
    return null;
  }
  if (code === "wrong_type" && rest.length === 1) return null;
  const message = treeMessageOf(rest, code);
  if (message === null) return null;
  const max: Readonly<Record<string, number>> = {
    tooManyNodes: field.maxNodes,
    tooDeep: field.maxDepth,
    tooLong: field.maxTextLength,
  };
  return t(`labelConfig.tree.errors.${message}`, { max: max[message] ?? 0 });
}

/** What a fragment problem's own sentence reads. */
interface FragmentProblem {
  /** The output type's declaration. */
  declaration: TaskOutputSettings;
  /** Its name in the interface language. */
  typeName: string;
  /** The path from the field on. */
  rest: SettingsPath;
  /** The fragment as parsed. */
  config: unknown;
  /** The field the path starts at, if declared. */
  field: SettingField | undefined;
}

/** The sentences the blocker and the tree already have, by code (clarification Q28). */
const REUSED: Readonly<Record<string, (found: FragmentProblem, t: Translate) => string | null>> = {
  too_long: ({ field }, t) =>
    t("labelConfig.blocker.tooLong", {
      field: field?.label ?? "",
      max: field?.kind === "text" ? (field.maxLength ?? 0) : 0,
    }),
  min_not_below_max: ({ declaration, rest, config }, t) =>
    t("labelConfig.blocker.minNotBelowMax", { name: dimensionName(declaration, rest, config) }),
  step_not_positive: ({ declaration, rest, config }, t) =>
    t("labelConfig.blocker.stepNotPositive", { name: dimensionName(declaration, rest, config) }),
  too_few_items: ({ typeName }, t) => t("labelConfig.blocker.tooFewItems", { name: typeName }),
  invalid_color: (_found, t) => t("labelConfig.tree.errors.invalidColor"),
  rejected_key: ({ declaration, rest }) =>
    declaration.rejectedKeys.find((entry) => entry.key === rest[0])?.message ?? null,
};

/** The reason of a problem inside one output type's fragment; null for the generic one. */
function fragmentReason(code: ConfigProblem["code"], found: FragmentProblem, t: Translate) {
  const tree = found.field === undefined ? null : treeReason(found.field, found.rest, code, t);
  if (tree !== null) return tree;
  const reused = REUSED[code];
  return reused === undefined ? null : reused(found, t);
}

function genericReason(
  code: string,
  catalog: TaskConfigCatalog,
  t: Translate,
  place: string | undefined,
): string {
  if (code === "selection_mismatch") {
    return t("labelConfig.blocker.selectionMismatch", {
      place: place ?? t("labelConfig.selectionPlace"),
    });
  }
  const key = GENERIC_REASONS[code] ?? "wrongType";
  return t(`labelConfig.configTools.reasons.${key}`, { max: catalog.itemNameMaxLength });
}

function rootPath(path: SettingsPath): string[] {
  return path.map((segment) => (typeof segment === "number" ? placeOf(segment) : segment));
}

function configText(problem: ConfigProblem, context: ConfigErrorContext, t: Translate): string {
  const { catalog, types, document, place } = context;
  const type = problem.outputType;
  const declaration =
    type !== null && Object.hasOwn(catalog.declarations, type)
      ? catalog.declarations[type]
      : undefined;
  if (type === null || declaration === undefined) {
    const reason = genericReason(problem.code, catalog, t, place);
    const path = rootPath(problem.path);
    return path.length === 0
      ? reason
      : t("labelConfig.configTools.pathOnly", { path: path.join(" › "), reason });
  }
  const name = types.find((entry) => entry.key === type)?.name ?? type;
  const rest = problem.path.slice(CONFIG_PREFIX_LENGTH);
  const config = at(document, problem.path.slice(0, CONFIG_PREFIX_LENGTH));
  const field = declaration.fields.find((entry) => entry.key === rest[0]);
  const found = { declaration, typeName: name, rest, config, field };
  const reason =
    fragmentReason(problem.code, found, t) ?? genericReason(problem.code, catalog, t, place);
  const path = fragmentPath(rest, field, config);
  return path.length === 0
    ? t("labelConfig.configTools.pathOnly", { path: name, reason })
    : t("labelConfig.configTools.problemAt", { type: name, path: path.join(" › "), reason });
}

/**
 * The error line's words for the editor's first problem.
 *
 * @returns a function of the problem and what it reads; pure apart from the
 *   interface language
 */
export function useConfigErrorText(): (
  problem: EditorProblem,
  context: ConfigErrorContext,
) => string {
  const { t } = useTranslation("taskNew");
  const translate: Translate = (key, options) => t(key, options ?? {});
  return (problem, context) => {
    if (problem.kind === "config") return configText(problem.problem, context, translate);
    const { line, col, kind } = problem.error;
    return translate("labelConfig.configTools.syntaxAt", {
      line,
      col,
      reason: translate(`labelConfig.configTools.reasons.${GENERIC_REASONS[kind] ?? "syntax"}`),
    });
  };
}
