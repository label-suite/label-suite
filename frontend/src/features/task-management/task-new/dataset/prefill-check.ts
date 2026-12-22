/**
 * The validation of a Worker's prefill answer (api-contract §帶入的資料不經 API),
 * exact like the rest of worker-messages.ts: every object has exactly its
 * schema's keys, every row is a positive count, and the whole summary stays
 * within `SUMMARY_BUDGET`, so a misbehaving Worker cannot hand the page more
 * than the bounded summary. Span and triple positions only have to be finite
 * numbers and a segment one of `PrefillSegment`: integers, order, range and
 * which texts exist are `checkPrefillPositions`' job on the page (design D7).
 */
import type {
  PrefillColumnSummary,
  PrefillEnd,
  PrefillError,
  PrefillFileSummary,
  PrefillFirstRecord,
  PrefillPosition,
  PrefillRange,
  PrefillRelation,
  PrefillSegment,
  PrefillSpan,
  PrefillTreeNode,
  PrefillTriple,
  PrefillValue,
} from "./prefill-scan";
import { MAX_COLUMNS, count, exact, finite, list, pair } from "./message-guards";
import { SUMMARY_BUDGET, summaryWeight } from "./summary-budget";

/** The longest list a summary may hold; the budget bounds the total. */
const LIST_MAX = SUMMARY_BUDGET;
/** A column name's most characters, as worker-messages.ts' `MAX_NAME`. */
const NAME_MAX = 1_000;

const SHAPES = [
  "label",
  "label_list",
  "label_paths",
  "spans",
  "triples",
  "number",
  "number_map",
  "mixed",
  "unknown",
  "empty",
] as const;
const ERROR_CODES = [
  "mixed_shapes",
  "non_string_segment",
  "other_parent",
  "not_from_root",
  "too_many_values",
] as const;

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isRow(value: unknown): value is number {
  return count(value) && value >= 1;
}

function isStrings(value: unknown): value is string[] {
  return list(value, LIST_MAX, isString);
}

function isRowedValue(value: unknown): value is [string, number] {
  return Array.isArray(value) && value.length === 2 && isString(value[0]) && isRow(value[1]);
}

function isNode(value: unknown): value is PrefillTreeNode {
  return (
    exact(value, ["id", "parent", "row"]) &&
    isString(value.id) &&
    (value.parent === null || isString(value.parent)) &&
    isRow(value.row)
  );
}

function isRange(value: unknown): value is PrefillRange {
  return (
    exact(value, ["key", "min", "max", "fractional"]) &&
    isString(value.key) &&
    finite(value.min) &&
    finite(value.max) &&
    typeof value.fractional === "boolean"
  );
}

function isError(value: unknown): value is PrefillError {
  return (
    exact(value, ["row", "code"]) &&
    isRow(value.row) &&
    ERROR_CODES.some((code) => code === value.code)
  );
}

function isColumn(value: unknown): value is PrefillColumnSummary {
  return (
    exact(value, [
      "shape",
      "values",
      "tree",
      "ranges",
      "selectionCounts",
      "errors",
      "errorCount",
    ]) &&
    SHAPES.some((shape) => shape === value.shape) &&
    list(value.values, LIST_MAX, isRowedValue) &&
    list(value.tree, LIST_MAX, isNode) &&
    list(value.ranges, LIST_MAX, isRange) &&
    list(value.selectionCounts, LIST_MAX, isRow) &&
    list(value.errors, LIST_MAX, isError) &&
    count(value.errorCount)
  );
}

function isSegment(value: unknown): value is PrefillSegment {
  return value === null || value === "invalid" || finite(value);
}

function isPosition(value: unknown): value is PrefillPosition {
  return (
    exact(value, ["segment", "start", "end"]) &&
    isSegment(value.segment) &&
    finite(value.start) &&
    finite(value.end)
  );
}

function isSpan(value: unknown): value is PrefillSpan {
  return (
    exact(value, ["segment", "start", "end", "label"]) &&
    isSegment(value.segment) &&
    finite(value.start) &&
    finite(value.end) &&
    isString(value.label)
  );
}

function isEnd(value: unknown): value is PrefillEnd {
  return (
    exact(value, ["segment", "start", "end", "text"]) &&
    isSegment(value.segment) &&
    finite(value.start) &&
    finite(value.end) &&
    isString(value.text)
  );
}

function isRelation(value: unknown): value is PrefillRelation {
  return (
    exact(value, ["text", "position"]) &&
    isString(value.text) &&
    (value.position === null || isPosition(value.position))
  );
}

function isTriple(value: unknown): value is PrefillTriple {
  return (
    exact(value, ["e1", "rel", "e2", "relationType"]) &&
    isEnd(value.e1) &&
    isRelation(value.rel) &&
    isEnd(value.e2) &&
    (value.relationType === null || isString(value.relationType))
  );
}

function isNumberEntry(value: unknown): value is [string, number] {
  return Array.isArray(value) && value.length === 2 && isString(value[0]) && finite(value[1]);
}

function isValue(value: unknown): value is PrefillValue {
  if (!exact(value, ["shape", "value"])) return false;
  const inner = value.value;
  switch (value.shape) {
    case "label":
      return isString(inner);
    case "number":
      return finite(inner);
    case "label_list":
      return isStrings(inner);
    case "label_paths":
      return list(inner, LIST_MAX, isStrings);
    case "spans":
      return list(inner, LIST_MAX, isSpan);
    case "triples":
      return list(inner, LIST_MAX, isTriple);
    case "number_map":
      return list(inner, LIST_MAX, isNumberEntry);
    default:
      return false;
  }
}

function isFirstValue(value: unknown): value is PrefillValue | null {
  return value === null || isValue(value);
}

function isFirstRecord(value: unknown): value is PrefillFirstRecord | null {
  if (value === null) return true;
  return (
    exact(value, ["values"]) &&
    list(value.values, MAX_COLUMNS, (entry): entry is [string, PrefillValue | null] =>
      pair(entry, NAME_MAX, isFirstValue),
    )
  );
}

/**
 * A Worker's prefill summary when it is exactly the schema within the budget;
 * null for a summary the Worker could not build; undefined for anything else.
 */
export function readPrefillSummary(value: unknown): PrefillFileSummary | null | undefined {
  if (value === null) return null;
  if (!exact(value, ["recordCount", "columns", "firstRecord"])) return undefined;
  const { recordCount, columns, firstRecord } = value;
  const valid =
    count(recordCount) &&
    list(columns, MAX_COLUMNS, (entry): entry is [string, PrefillColumnSummary] =>
      pair(entry, NAME_MAX, isColumn),
    ) &&
    isFirstRecord(firstRecord) &&
    summaryWeight(value) <= SUMMARY_BUDGET;
  return valid ? { recordCount, columns, firstRecord } : undefined;
}
