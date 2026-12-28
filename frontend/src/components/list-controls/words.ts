/**
 * The rules behind the words of the list controls (list-controls design D5).
 * The words themselves are in the `listControls` namespace.
 */
import type { SortDirection, SortKind } from "@/lib/list-sort";

/** The key of what a direction is called for values of `kind`. */
export function directionKey(kind: SortKind, direction: SortDirection): string {
  return `directions.${kind}.${direction}`;
}

/** Which way a column of `kind` goes when it is first picked: dates from the newest. */
export function firstDirection(kind: SortKind): SortDirection {
  return kind === "date" ? "desc" : "asc";
}

/**
 * `label` as it stands inside a sentence. Chinese keeps a space between its own
 * words and letters or digits: 已依樣本 ID 排序, 清除 IAA 狀態篩選.
 */
export function spacedLabel(label: string, language: string): string {
  if (language !== "zh-TW") return label;
  return label.replace(/^(?=[A-Za-z0-9])/, " ").replace(/(?<=[A-Za-z0-9])$/, " ");
}
