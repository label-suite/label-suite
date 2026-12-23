/**
 * What the Worker makes of one file's text (task-new-basics design D2): the
 * per-file checks, then a compact `FileSummary` instead of the parsed file.
 * The page keeps the `File` and these summaries only (with bounded views of
 * the first records, never a record); to see the file under another record
 * source, or to preview its first record, it asks a fresh Worker to read the
 * file again.
 *
 * Check order, after the main thread has checked the extension and size:
 * strict UTF-8 (BOM stripped) → whole-document JSON or one record per line →
 * at most the allowed columns, none of its records too large → for an appended
 * file, records under the current source with the same
 * first-level key set as the files already uploaded.
 */
import { summarizeRecords, type SourceSummary } from "./field-profile";
import { firstRecordOver } from "./record-sizes";
import { SUMMARY_BUDGET, payloadWeight } from "./summary-budget";
import {
  decodeDatasetText,
  extractRecords,
  findRecordSources,
  parseDatasetText,
  previewRecord,
  recordColumns,
  sameKeySet,
  type AppendContext,
  type DatasetBlockReason,
  type DatasetRecord,
  type RecordSourceCandidate,
  type SourcePath,
} from "./record-source";

/** The limits on what a file holds, from the options' `limits`. */
export interface ReadLimits {
  /** `datasetMaxColumns`. */
  maxColumns: number;
  /** `datasetRecordMaxBytes`, as the record is written in the file. */
  maxRecordBytes: number;
}

/** What the page asks of one file. */
export interface SummaryRequest {
  /** For an appended file: the current source and columns it must match; null otherwise. */
  append: AppendContext | null;
  /** The source to summarize; null for the file's own best one (or the append source). */
  sourcePath: SourcePath | null;
  /** The limits to check; none are checked without them. */
  limits?: ReadLimits | null;
}

/** What one file gives the page. */
export interface FileSummary {
  /** Every record source of the file, best first, with its count. */
  candidates: RecordSourceCandidate[];
  /** The source summarized; null when the file has none. */
  sourcePath: SourcePath | null;
  /** The file under that source; null when it gives no records there. */
  source: SourceSummary | null;
}

/**
 * Why the Worker kept a file out: a check's reason, or `unreadable` when its
 * summary would exceed the budget even with no views (summary-budget.ts).
 */
export type OutcomeBlockReason = DatasetBlockReason | "unreadable";

/** The result of the per-file checks. */
export type DatasetReadOutcome =
  | { status: "accepted"; summary: FileSummary }
  | { status: "blocked"; reason: Exclude<OutcomeBlockReason, "recordSize"> }
  | {
      status: "blocked";
      reason: "recordSize";
      /** Which record of the list it is, from 1. */
      n: number;
    };

type Blocked = Extract<DatasetReadOutcome, { status: "blocked" }>;

/**
 * The single-file preview's page size. The preview shows the whole first
 * record (spec 「預覽單一檔案的第一筆紀錄」); the page asks for it a page at a
 * time, so it holds only the pages already shown.
 */
export const PREVIEW_PAGE_CHARACTERS = 1_000_000;

/** One page of the preview record's indented JSON. */
export interface PreviewPage {
  /** The page's text. */
  text: string;
  /** Its index, from 0. */
  index: number;
  /** How many pages the record has. */
  count: number;
}

/** How many record sources a summary lists, best first. */
export const MAX_SOURCE_CANDIDATES = 100;

/**
 * The whole summary within `budget`: the candidates and the path come first
 * (their `source: null` weighs the 1 the source then replaces), the source
 * fills what is left; unreadable when they and its essentials do not fit.
 */
function fitFileSummary(
  candidates: RecordSourceCandidate[],
  sourcePath: SourcePath | null,
  records: DatasetRecord[] | null,
  budget: number,
): DatasetReadOutcome {
  const outer = payloadWeight({ candidates, sourcePath, source: null }) - 1;
  if (outer > budget) return { status: "blocked", reason: "unreadable" };
  if (records === null)
    return { status: "accepted", summary: { candidates, sourcePath, source: null } };
  const source = summarizeRecords(records, budget - outer);
  return source === null
    ? { status: "blocked", reason: "unreadable" }
    : { status: "accepted", summary: { candidates, sourcePath, source } };
}

/** The limit the records under `sourcePath` are over; null for none. */
function overLimits(
  text: string,
  sourcePath: SourcePath | null,
  records: DatasetRecord[] | null,
  limits: ReadLimits | null,
): Blocked | null {
  if (limits === null || sourcePath === null || records === null) return null;
  if (recordColumns(records).length > limits.maxColumns) {
    return { status: "blocked", reason: "columnLimit" };
  }
  const n = firstRecordOver(text, sourcePath, limits.maxRecordBytes);
  return n === null ? null : { status: "blocked", reason: "recordSize", n };
}

/**
 * Runs the checks on the decoded text and summarizes the requested source
 * within `budget`, which covers the whole `FileSummary`: the candidates and
 * the source path are counted first and the source fills what is left. When
 * they and the source's essentials do not fit, the file is unreadable.
 */
export function analyzeDatasetText(
  text: string,
  request: SummaryRequest,
  budget = SUMMARY_BUDGET,
): DatasetReadOutcome {
  const parsed = parseDatasetText(text);
  if (!parsed.ok) return { status: "blocked", reason: "notJson" };
  const { append, limits = null } = request;
  // The best sources only: a document can hold any number of arrays.
  const candidates = findRecordSources(parsed.root).slice(0, MAX_SOURCE_CANDIDATES);
  const sourcePath = request.sourcePath ?? append?.sourcePath ?? candidates[0]?.path ?? null;
  const records = sourcePath === null ? null : extractRecords(parsed.root, sourcePath);
  const over = overLimits(text, sourcePath, records, limits);
  if (over !== null) return over;
  if (append !== null) {
    const appended = extractRecords(parsed.root, append.sourcePath);
    if (appended === null || !sameKeySet(recordColumns(appended), append.columns)) {
      return { status: "blocked", reason: "columns" };
    }
  }
  return fitFileSummary(candidates, sourcePath, records, budget);
}

/** Decodes the bytes strictly, then runs `analyzeDatasetText`. */
export function analyzeDatasetBytes(
  bytes: Uint8Array,
  request: SummaryRequest,
): DatasetReadOutcome {
  const decoded = decodeDatasetText(bytes);
  if (!decoded.ok) return { status: "blocked", reason: "encoding" };
  return analyzeDatasetText(decoded.text, request);
}

/**
 * Where each page ends: page k is `[end(k-1), end(k))`, at most `size`
 * characters, its end stepped back by one when it would split a surrogate
 * pair. Pages never exceed the size and never overlap.
 */
function pageEnds(json: string, size: number): number[] {
  const ends: number[] = [];
  let start = 0;
  do {
    let end = Math.min(start + size, json.length);
    if (end < json.length && end - start > 1 && /[\uD800-\uDBFF]/.test(json.charAt(end - 1))) {
      end -= 1;
    }
    ends.push(end);
    start = end;
  } while (start < json.length);
  return ends;
}

/** The column's value in the current source's first record; undefined when it has none. */
function firstColumnValue(root: unknown, current: SourcePath | null, column: string): unknown {
  const first = current === null ? undefined : extractRecords(root, current)?.[0];
  return first !== undefined && Object.hasOwn(first, column) ? first[column] : undefined;
}

/**
 * Page `index` of the single-file preview: the record `previewRecord` picks,
 * as indented JSON, cut into pages of at most `size` characters that never
 * split a surrogate pair. With `column` it is only that column's value in the
 * current source's first record (「看內容」 of the classification). Null past the last page, or when the text does not parse.
 */
export function previewDatasetPage(
  text: string,
  current: SourcePath | null,
  index: number,
  size = PREVIEW_PAGE_CHARACTERS,
  column?: string,
): PreviewPage | null {
  const parsed = parseDatasetText(text);
  if (!parsed.ok) return null;
  const shown =
    column === undefined
      ? previewRecord(parsed.root, findRecordSources(parsed.root), current)
      : firstColumnValue(parsed.root, current, column);
  if (shown === undefined) return null;
  const json = JSON.stringify(shown, null, 2);
  const ends = pageEnds(json, size);
  const end = ends[index];
  if (!Number.isInteger(index) || index < 0 || end === undefined) return null;
  return { text: json.slice(ends[index - 1] ?? 0, end), index, count: ends.length };
}
