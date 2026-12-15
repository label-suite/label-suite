/**
 * What each preview starts from in a prefilled value (ui-design §從資料集帶入;
 * spec task-label-config 「從資料集帶入預設值」), read by shape only (Hard
 * Rule 5). A value of another shape, or none, starts the preview empty.
 */
import type { PrefillValue } from "../../dataset/prefill-scan";

/** One prefilled span: a range and its label. */
export interface PrefilledSpan {
  /** Where it starts. */
  start: number;
  /** Where it ends, exclusive. */
  end: number;
  /** Its label. */
  label: string;
}

/** The spans of a `spans` value, positions already checked (design D7). */
export function prefilledSpans(value: PrefillValue | null | undefined): PrefilledSpan[] {
  return value?.shape === "spans"
    ? value.value.map(({ start, end, label }) => ({ start, end, label }))
    : [];
}

/** The string of a `label` value, the answer or the one label to preselect. */
export function prefilledText(value: PrefillValue | null | undefined): string | null {
  return value?.shape === "label" ? value.value : null;
}

/**
 * The node ids a multi-label value selects: a flat list's labels, or each
 * path's last segment (the tree's ids are the path segments).
 */
export function prefilledSelection(value: PrefillValue | null | undefined): string[] {
  if (value?.shape === "label_list") return [...value.value];
  if (value?.shape === "label_paths")
    return value.value.flatMap((path) => {
      const last = path.at(-1);
      return last === undefined ? [] : [last];
    });
  return [];
}

/**
 * Each dimension's starting value: a `number` value for the one dimension,
 * a `number_map` value by dimension name; empty for anything else.
 */
export function prefilledNumbers(value: PrefillValue | null | undefined): {
  single: number | null;
  byName: ReadonlyMap<string, number>;
} {
  return {
    single: value?.shape === "number" ? value.value : null,
    byName: new Map(value?.shape === "number_map" ? value.value : []),
  };
}
