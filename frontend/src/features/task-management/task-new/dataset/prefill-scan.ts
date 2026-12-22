/**
 * The Worker's prefill job (system-design §從資料集帶入的資料從哪裡來 第 1–3 條;
 * api-contract §帶入的資料不經 API; design D6, D7). It reads one file's records
 * under the current record source and keeps, for each output column only, a
 * bounded summary: the column's shape, what that shape aggregates over every
 * record, the rows where a multi-label selects at least c nodes, the data
 * errors, and the first record's complete pre-annotations.
 *
 * Only `outputColumns` are read (Hard Rule 6): an input, context or unused
 * column never reaches the summary, and neither does any input text or its
 * length, so positions are not checked here (the page does, design D7).
 *
 * A column is a shape only when every non-missing value has that shape;
 * otherwise it is `mixed` (a data error only when flat labels and label paths
 * mix, else it simply matches nothing). Rows count from 1 within the file; the
 * page adds the earlier files' counts.
 */
import { classifyValue, type ClassifiedValue, type PrefillValue } from "./prefill-shapes";
import { PrefillTreeBuilder, type PrefillTreeNode } from "./prefill-tree";
import {
  decodeDatasetText,
  extractRecords,
  parseDatasetText,
  type DatasetRecord,
  type SourcePath,
} from "./record-source";

export type {
  PrefillEnd,
  PrefillPosition,
  PrefillRelation,
  PrefillSegment,
  PrefillSpan,
  PrefillTriple,
  PrefillValue,
} from "./prefill-shapes";
export type { PrefillTreeNode } from "./prefill-tree";

/** How many data errors one file keeps; `errorCount` still counts them all. */
export const PREFILL_ERRORS_MAX = 100;
/** How many characters a first-record string keeps. */
export const PREFILL_TEXT_MAX = 10_000;
/** How many keys a number map aggregates. */
export const PREFILL_KEYS_MAX = 1_000;

/**
 * A column's shape: one the declarations name, `mixed`, `unknown`, or `empty`
 * when no record holds a value (so a later file decides the shape).
 */
export type PrefillColumnShape =
  | "label"
  | "label_list"
  | "label_paths"
  | "spans"
  | "triples"
  | "number"
  | "number_map"
  | "mixed"
  | "unknown"
  | "empty";

/** Why a row's value cannot be prefilled. */
export type PrefillErrorCode =
  "mixed_shapes" | "non_string_segment" | "other_parent" | "not_from_root" | "too_many_values";

/** One data error. */
export interface PrefillError {
  /** The row, from 1. */
  row: number;
  /** What is wrong. */
  code: PrefillErrorCode;
}

/** A number-map key's range over every record. */
export interface PrefillRange {
  /** The key. */
  key: string;
  /** The smallest value. */
  min: number;
  /** The largest value. */
  max: number;
  /** Whether some value has a fraction. */
  fractional: boolean;
}

/** One output column's bounded summary. */
export interface PrefillColumnSummary {
  /** Its shape. */
  shape: PrefillColumnShape;
  /** Distinct labels (`label`) or semantic types (`triples`), with the row each first appears. */
  values: [string, number][];
  /** The merged tree (`label_list`, `label_paths`). */
  tree: PrefillTreeNode[];
  /** Each key's range (`number_map`), keys in first-seen order. */
  ranges: PrefillRange[];
  /** Item c-1 is the first row selecting at least c nodes. */
  selectionCounts: number[];
  /** The first data errors, at most `errorsMax`. */
  errors: PrefillError[];
  /** How many data errors there are. */
  errorCount: number;
}

/** The first record's complete pre-annotations, one entry per output column. */
export interface PrefillFirstRecord {
  /** Each column's value; null when it is missing or of no recognised shape. */
  values: [string, PrefillValue | null][];
}

/** One file's prefill summary. */
export interface PrefillFileSummary {
  /** How many records the file has under the source. */
  recordCount: number;
  /** Each output column's summary, in the asked order. */
  columns: [string, PrefillColumnSummary][];
  /** The file's first record under the source; null when it has none. */
  firstRecord: PrefillFirstRecord | null;
}

/** The bounds the page sends with the job. */
export interface PrefillLimits {
  /** A label tree's deepest level. */
  maxDepth: number;
  /** A label tree's most nodes. */
  maxNodes: number;
  /** A node id's most characters; checked on the page, carried for the contract. */
  maxTextLength: number;
  /** The most distinct values a label column may have. */
  distinctValuesMax: number;
  /** How many errors a file keeps. */
  errorsMax: number;
}

/** What one prefill job asks. */
export interface PrefillScanRequest {
  /** The current record source. */
  sourcePath: SourcePath;
  /** The output columns' names; nothing else is read. */
  outputColumns: readonly string[];
  /** The bounds. */
  limits: PrefillLimits;
}

type Kept = Exclude<ClassifiedValue["shape"], "mixed_lists">;
const LIST_SHAPES = new Set<string>(["label_list", "label_paths"]);

/** One column's running summary. */
class ColumnScan {
  private first: Kept | null = null;
  private mixed = false;
  private readonly values = new Map<string, number>();
  private readonly ranges = new Map<string, PrefillRange>();
  private readonly tree: PrefillTreeBuilder;
  private readonly selectionCounts: number[] = [];
  private readonly errors: PrefillError[] = [];
  private errorCount = 0;
  private overflow = false;

  constructor(private readonly limits: PrefillLimits) {
    this.tree = new PrefillTreeBuilder(limits);
  }

  private error(row: number, code: PrefillErrorCode): void {
    this.errorCount += 1;
    if (this.errors.length < this.limits.errorsMax) this.errors.push({ row, code });
  }

  /** Keeps a new distinct value; the first one past the limit is the column's one error for it. */
  private distinct(value: string, row: number): void {
    if (this.values.has(value) || this.overflow) return;
    if (this.values.size < this.limits.distinctValuesMax) {
      this.values.set(value, row);
      return;
    }
    this.overflow = true;
    this.error(row, "too_many_values");
  }

  private selections(row: number, paths: readonly (readonly string[])[]): void {
    const result = this.tree.addRow(paths, row);
    if (typeof result === "string") {
      this.error(row, result);
      return;
    }
    const most = Math.min(result, this.limits.maxNodes);
    while (this.selectionCounts.length < most) this.selectionCounts.push(row);
  }

  private range(key: string, value: number): void {
    const known = this.ranges.get(key);
    const fractional = !Number.isInteger(value);
    if (known === undefined) {
      if (this.ranges.size < PREFILL_KEYS_MAX) {
        this.ranges.set(key, { key, min: value, max: value, fractional });
      }
      return;
    }
    known.min = Math.min(known.min, value);
    known.max = Math.max(known.max, value);
    known.fractional ||= fractional;
  }

  private aggregate(value: ClassifiedValue, row: number): void {
    if ("bad" in value) {
      this.error(row, value.bad);
      return;
    }
    switch (value.shape) {
      case "label":
        this.distinct(value.value, row);
        return;
      case "label_list":
        this.selections(
          row,
          value.value.map((label) => [label]),
        );
        return;
      case "label_paths":
        this.selections(row, value.value);
        return;
      case "triples":
        for (const triple of value.value) {
          if (triple.relationType !== null) this.distinct(triple.relationType, row);
        }
        return;
      case "number_map":
        for (const [key, number] of value.value) this.range(key, number);
        return;
      default:
        return;
    }
  }

  /** Adds one row's value. */
  add(raw: unknown, row: number): void {
    const value = classifyValue(raw);
    if (value === null) return;
    if (value.shape === "mixed_lists") {
      this.mixed = true;
      this.error(row, "mixed_shapes");
      return;
    }
    this.first ??= value.shape;
    if (value.shape !== this.first) {
      this.mixed = true;
      if (LIST_SHAPES.has(value.shape) && LIST_SHAPES.has(this.first)) {
        this.error(row, "mixed_shapes");
      }
      return;
    }
    this.aggregate(value, row);
  }

  summary(): PrefillColumnSummary {
    return {
      shape: this.mixed ? "mixed" : (this.first ?? "empty"),
      values: [...this.values],
      tree: [...this.tree.nodes],
      ranges: [...this.ranges.values()].map((range) => ({ ...range })),
      selectionCounts: [...this.selectionCounts],
      errors: [...this.errors],
      errorCount: this.errorCount,
    };
  }
}

/** A string kept whole up to `PREFILL_TEXT_MAX`, never splitting a surrogate pair. */
function keepText(text: string): string {
  if (text.length <= PREFILL_TEXT_MAX) return text;
  const end = /[\uD800-\uDBFF]/.test(text.charAt(PREFILL_TEXT_MAX - 1))
    ? PREFILL_TEXT_MAX - 1
    : PREFILL_TEXT_MAX;
  return text.slice(0, end);
}

function firstValue(raw: unknown): PrefillValue | null {
  const value = classifyValue(raw);
  if (value === null || "bad" in value) return null;
  if (value.shape === "mixed_lists" || value.shape === "unknown") return null;
  return value.shape === "label" ? { shape: "label", value: keepText(value.value) } : value;
}

function cell(record: DatasetRecord, column: string): unknown {
  return Object.hasOwn(record, column) ? record[column] : undefined;
}

/**
 * One file's prefill summary under the request's source, from its parsed root.
 * A file with no records there has a count of 0, empty columns and no first record.
 */
export function scanPrefill(root: unknown, request: PrefillScanRequest): PrefillFileSummary {
  const records = extractRecords(root, request.sourcePath) ?? [];
  const scans = request.outputColumns.map(() => new ColumnScan(request.limits));
  records.forEach((record, index) => {
    request.outputColumns.forEach((column, i) => scans[i]?.add(cell(record, column), index + 1));
  });
  const first = records[0];
  return {
    recordCount: records.length,
    columns: request.outputColumns.map((column, i): [string, PrefillColumnSummary] => [
      column,
      scans[i]?.summary() ?? new ColumnScan(request.limits).summary(),
    ]),
    firstRecord:
      first === undefined
        ? null
        : {
            values: request.outputColumns.map((column) => [
              column,
              firstValue(cell(first, column)),
            ]),
          },
  };
}

/** `scanPrefill` on the decoded text; null when it is not JSON. */
export function scanPrefillText(
  text: string,
  request: PrefillScanRequest,
): PrefillFileSummary | null {
  const parsed = parseDatasetText(text);
  return parsed.ok ? scanPrefill(parsed.root, request) : null;
}

/** `scanPrefillText` on strictly decoded bytes; null when they are not UTF-8 JSON. */
export function scanPrefillBytes(
  bytes: Uint8Array,
  request: PrefillScanRequest,
): PrefillFileSummary | null {
  const decoded = decodeDatasetText(bytes);
  return decoded.ok ? scanPrefillText(decoded.text, request) : null;
}

/**
 * The preview record's pre-annotations (#760 design D4 「多檔」): the first
 * record of the first file, in the file list's order, that has records under
 * the source. Null when no file has one.
 */
export function firstPrefillRecord(
  files: readonly (PrefillFileSummary | null)[],
): PrefillFirstRecord | null {
  for (const file of files) {
    if (file !== null && file.recordCount > 0 && file.firstRecord !== null) return file.firstRecord;
  }
  return null;
}
