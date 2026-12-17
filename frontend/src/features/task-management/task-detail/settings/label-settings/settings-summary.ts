/**
 * One output type's settings in words, for the label settings view
 * (task-settings-edit design D10; ui-design 文案第 7 項, W9; spec 03-03
 * §標記設定 第 3–13 條). The words follow the declared field kinds only,
 * never an output type's key (Hard Rule 5): yes or no, a choice's label,
 * label and tag names joined, each dimension as 「{name} {min}–{max}」, numbers
 * and texts as they are. A label tree
 * is not worded: it is drawn as an indented list instead. Empty fields and
 * the shared 「允許無法判定」 switch are left out.
 */
import type { TaskOutputSettings } from "@/api/generated/label-suite.schemas";

import type { OutputSettingsValue } from "../../../task-new/label-config/output-config";
import { BYPASS_KEY } from "../../../task-new/label-config/preview/output-preview-registry";

type SettingField = TaskOutputSettings["fields"][number];

/** One node of a label tree as the view lists it. */
export interface SummaryTreeNode {
  /** The node's name. */
  name: string;
  /** Its children, in order. */
  children: SummaryTreeNode[];
}

/** One label tree field to draw as a list. */
export interface SummaryTree {
  /** The field's label. */
  label: string;
  /** The top nodes. */
  nodes: SummaryTreeNode[];
}

/** One output type's summary. */
export interface SettingsSummary {
  /** The worded fields, in declared order: each field's label and value. */
  items: { label: string; value: string }[];
  /** The label tree fields, drawn as lists. */
  trees: SummaryTree[];
}

/** The words a summary needs from the locale. */
export interface SummaryWords {
  /** 「是」. */
  yes: string;
  /** 「否」. */
  no: string;
  /** What joins label and tag names. */
  separator: string;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function namesOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: unknown) => {
    if (typeof item === "string") return item.trim() === "" ? [] : [item];
    return isRecord(item) && typeof item.name === "string" && item.name !== "" ? [item.name] : [];
  });
}

function treeOf(value: unknown): SummaryTreeNode[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: unknown) =>
    isRecord(item) && typeof item.name === "string"
      ? [{ name: item.name, children: treeOf(item.children) }]
      : [],
  );
}

/** Each named dimension of a list as 「{name} {min}–{max}」; one without all three is left out. */
function rangesOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: unknown) => {
    if (!isRecord(item)) return [];
    const range = rangeText(scalar(item.name), scalar(item.min), scalar(item.max));
    return range === null ? [] : [range];
  });
}

/** 「{name} {min}–{max}」, or null when a part is missing. */
function rangeText(name: string | null, min: string | null, max: string | null): string | null {
  return name === null || min === null || max === null ? null : `${name} ${min}–${max}`;
}

function scalar(value: unknown): string | null {
  if (typeof value === "number") return String(value);
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

/** A field's words, or null when it has nothing to say. */
function fieldValue(field: SettingField, settings: OutputSettingsValue, words: SummaryWords) {
  if (field.kind === "dimension") {
    const keys = field.dimensionKeys;
    return rangeText(
      scalar(settings[keys.name]),
      scalar(settings[keys.min]),
      scalar(settings[keys.max]),
    );
  }
  const value = settings[field.key];
  switch (field.kind) {
    case "boolean":
      return typeof value === "boolean" ? (value ? words.yes : words.no) : null;
    case "choice":
      return field.options.find((option) => option.value === value)?.label ?? scalar(value);
    case "label_list":
    case "tag_list": {
      const names = namesOf(value);
      return names.length === 0 ? null : names.join(words.separator);
    }
    case "dimension_list": {
      const ranges = rangesOf(value);
      return ranges.length === 0 ? null : ranges.join(words.separator);
    }
    default:
      return scalar(value);
  }
}

/** The summary of `settings` under `declaration`. */
export function summarizeSettings(
  declaration: TaskOutputSettings,
  settings: OutputSettingsValue,
  words: SummaryWords,
): SettingsSummary {
  const summary: SettingsSummary = { items: [], trees: [] };
  for (const field of declaration.fields) {
    if (field.kind !== "dimension" && field.key === BYPASS_KEY) continue;
    if (field.kind === "label_tree") {
      const nodes = treeOf(settings[field.key]);
      if (nodes.length > 0) summary.trees.push({ label: field.label, nodes });
      continue;
    }
    const value = fieldValue(field, settings, words);
    if (value !== null) summary.items.push({ label: field.label, value });
  }
  return summary;
}

/** True when the declaration has a required field (the row's red star, Q66). */
export function hasRequiredField(declaration: TaskOutputSettings): boolean {
  return declaration.fields.some((field) => field.required);
}
