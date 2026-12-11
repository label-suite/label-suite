/**
 * The messages between the page and a dataset Worker (task-new-basics design
 * D2, revised after the Codex review of 714ed48b), and the validation of what
 * a Worker sends back. A Worker reads one file and answers with progress,
 * `analyzing`, then either a compact `FileSummary` or one preview page; it
 * never sends the parsed file or a record.
 *
 * Validation is exact (revised after the Codex re-review of d92b92be): every
 * object must have exactly its schema's keys, and every list and string stays
 * within its cap, so a Worker that misbehaves cannot hand the page more than
 * the bounded summary. Anything else is null, which the reader reports as
 * unreadable.
 */
import {
  MAX_SOURCE_CANDIDATES,
  type OutcomeBlockReason,
  PREVIEW_PAGE_CHARACTERS,
  type DatasetReadOutcome,
  type FileSummary,
  type PreviewPage,
} from "./analyze-dataset";
import {
  MISSING_REFS_CAP,
  type ColumnSummary,
  type RecordRef,
  type SourceSummary,
  type ValueType,
} from "./field-profile";
import {
  isPlainObject,
  type AppendContext,
  type RecordSourceCandidate,
  type SourcePath,
} from "./record-source";
import {
  CELL_RAW_MAX,
  CELL_TEXT_MAX,
  CHOSEN_TITLE_MAX,
  KEY_NAME_MAX,
  REF_MAX,
  SHAPE_ROWS,
  TABLE_ROWS,
  TITLE_ROWS,
  TITLE_TEXT_MAX,
  TURN_KEYS_MAX,
  type CellSummary,
  type ChosenTitle,
  type PreviewCell,
  type ShapeRow,
  type TableRow,
  type TitleCell,
  type TitleRow,
  type TurnKeyFlags,
  type TurnShape,
} from "./record-views";
import { SUMMARY_BUDGET, payloadWeight } from "./summary-budget";

/** What the page sends a Worker. */
export type DatasetWorkerRequest =
  | {
      /** Read the file, check it and summarize one source. */
      kind: "summarize";
      /** The job's id; every message back carries it. */
      requestId: number;
      file: File;
      append: AppendContext | null;
      sourcePath: SourcePath | null;
    }
  | {
      /** Read the file and send one page of the single-file preview's record. */
      kind: "preview";
      /** The job's id; every message back carries it. */
      requestId: number;
      file: File;
      sourcePath: SourcePath | null;
      /** The page, from 0. */
      page: number;
    };

/** What a Worker sends back. */
export type DatasetWorkerMessage =
  | { type: "progress"; requestId: number; loaded: number; total: number }
  | { type: "analyzing"; requestId: number }
  | { type: "result"; requestId: number; outcome: DatasetReadOutcome }
  | { type: "preview"; requestId: number; page: PreviewPage | null };

/** How many record sources a summary may list (the Worker keeps the best ones). */
export const MAX_CANDIDATES = MAX_SOURCE_CANDIDATES;
/** How many columns a summary may describe; a wider dataset is unreadable. */
export const MAX_COLUMNS = 1_000;
/** How many characters a column name or a path step may have. */
export const MAX_NAME = 1_000;
/** How many steps a record source's path may have. */
const MAX_PATH = 16;

const BLOCK_REASONS: readonly OutcomeBlockReason[] = [
  "format",
  "size",
  "encoding",
  "notJson",
  "columns",
  "unreadable",
];
const VALUE_TYPES: readonly ValueType[] = ["string", "number", "boolean", "array", "object"];

/** A plain object with exactly `keys`. */
function exact(
  value: unknown,
  keys: readonly string[],
): value is Readonly<Record<string, unknown>> {
  if (!isPlainObject(value)) return false;
  const own = Object.keys(value);
  return own.length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

/** A string of at most `max` characters; a cut text adds its ellipsis. */
function text(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length <= max + 1;
}

function count(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** An array of at most `max` items, each passing `item`. */
function list<T>(value: unknown, max: number, item: (entry: unknown) => entry is T): value is T[] {
  return Array.isArray(value) && value.length <= max && value.every(item);
}

/** A `[name, value]` pair. */
function pair<T>(
  value: unknown,
  nameMax: number,
  item: (entry: unknown) => entry is T,
): value is [string, T] {
  return Array.isArray(value) && value.length === 2 && text(value[0], nameMax) && item(value[1]);
}

function isName(value: unknown): value is string {
  return typeof value === "string" && value.length <= MAX_NAME;
}

function isPath(value: unknown): value is SourcePath {
  return list(value, MAX_PATH, (step): step is string | number => isName(step) || count(step));
}

function isCandidate(value: unknown): value is RecordSourceCandidate {
  return (
    exact(value, ["path", "count", "score"]) &&
    isPath(value.path) &&
    count(value.count) &&
    finite(value.score)
  );
}

function isRef(value: unknown): value is RecordRef {
  if (exact(value, ["id"])) return text(value.id, REF_MAX);
  return exact(value, ["row"]) && count(value.row) && value.row >= 1;
}

function isValueType(value: unknown): value is ValueType {
  return VALUE_TYPES.some((known) => known === value);
}

function isColumn(value: unknown): value is ColumnSummary {
  return (
    exact(value, ["types", "present", "missing", "missingRefs"]) &&
    list(value.types, VALUE_TYPES.length, isValueType) &&
    count(value.present) &&
    count(value.missing) &&
    list(value.missingRefs, MISSING_REFS_CAP, isRef)
  );
}

function isField(value: unknown): value is [string, ColumnSummary] {
  return pair(value, MAX_NAME, isColumn);
}

function isCellSummary(value: unknown): value is CellSummary {
  if (exact(value, ["kind", "length"])) return value.kind === "array" && count(value.length);
  return exact(value, ["kind", "text"]) && value.kind === "text" && text(value.text, CELL_TEXT_MAX);
}

function isCell(value: unknown): value is PreviewCell {
  return (
    exact(value, ["summary", "raw", "truncated"]) &&
    isCellSummary(value.summary) &&
    typeof value.raw === "string" &&
    value.raw.length <= CELL_RAW_MAX &&
    typeof value.truncated === "boolean"
  );
}

function isTableRow(value: unknown): value is TableRow {
  return list(value, MAX_COLUMNS, (entry): entry is [string, PreviewCell] =>
    pair(entry, MAX_NAME, isCell),
  );
}

function isChosen(value: unknown): value is ChosenTitle {
  if (exact(value, ["kind"])) return value.kind === "blank";
  return (
    exact(value, ["kind", "text"]) &&
    value.kind === "text" &&
    text(value.text, CHOSEN_TITLE_MAX * 2)
  );
}

function isTitleText(value: unknown): value is string {
  return text(value, TITLE_TEXT_MAX);
}

function isTitleCell(value: unknown): value is TitleCell {
  return (
    exact(value, ["chosen", "text", "turns"]) &&
    isChosen(value.chosen) &&
    isTitleText(value.text) &&
    list(value.turns, TURN_KEYS_MAX, (entry): entry is [string, string] =>
      pair(entry, KEY_NAME_MAX, isTitleText),
    )
  );
}

function isTitleRow(value: unknown): value is TitleRow {
  return (
    exact(value, ["id", "cells"]) &&
    (value.id === null || isTitleText(value.id)) &&
    list(value.cells, MAX_COLUMNS, (entry): entry is [string, TitleCell] =>
      pair(entry, MAX_NAME, isTitleCell),
    )
  );
}

function isFlags(value: unknown): value is TurnKeyFlags {
  return (
    exact(value, ["text", "turnId", "scalar", "filled"]) &&
    typeof value.text === "boolean" &&
    typeof value.turnId === "boolean" &&
    typeof value.scalar === "boolean" &&
    typeof value.filled === "boolean"
  );
}

function isTurnShape(value: unknown): value is TurnShape {
  if (value === null) return true;
  return (
    exact(value, ["keys"]) &&
    list(value.keys, TURN_KEYS_MAX, (entry): entry is [string, TurnKeyFlags] =>
      pair(entry, KEY_NAME_MAX, isFlags),
    )
  );
}

function isShapeRow(value: unknown): value is ShapeRow {
  return list(value, MAX_COLUMNS, (entry): entry is [string, TurnShape] =>
    pair(entry, MAX_NAME, isTurnShape),
  );
}

function isSourceSummary(value: unknown): value is SourceSummary {
  return (
    exact(value, [
      "count",
      "columns",
      "fields",
      "firstRefs",
      "objectArrayColumns",
      "tableRows",
      "titleRows",
      "shapeRows",
    ]) &&
    count(value.count) &&
    list(value.columns, MAX_COLUMNS, isName) &&
    list(value.fields, MAX_COLUMNS, isField) &&
    list(value.firstRefs, MISSING_REFS_CAP, isRef) &&
    list(value.objectArrayColumns, MAX_COLUMNS, isName) &&
    list(value.tableRows, TABLE_ROWS, isTableRow) &&
    list(value.titleRows, TITLE_ROWS, isTitleRow) &&
    list(value.shapeRows, SHAPE_ROWS, isShapeRow) &&
    payloadWeight(value) <= SUMMARY_BUDGET
  );
}

function readSummary(value: unknown): FileSummary | null {
  if (!exact(value, ["candidates", "sourcePath", "source"])) return null;
  const { candidates, sourcePath, source } = value;
  if (!list(candidates, MAX_CANDIDATES, isCandidate)) return null;
  if (sourcePath !== null && !isPath(sourcePath)) return null;
  if (source !== null && !isSourceSummary(source)) return null;
  // The budget covers the whole summary, not only its source.
  if (payloadWeight(value) > SUMMARY_BUDGET) return null;
  return { candidates, sourcePath, source };
}

function readOutcome(value: unknown): DatasetReadOutcome | null {
  if (exact(value, ["status", "reason"]) && value.status === "blocked") {
    const reason = BLOCK_REASONS.find((known) => known === value.reason);
    return reason === undefined ? null : { status: "blocked", reason };
  }
  if (!exact(value, ["status", "summary"]) || value.status !== "accepted") return null;
  const summary = readSummary(value.summary);
  return summary === null ? null : { status: "accepted", summary };
}

function readPage(value: unknown): PreviewPage | null | undefined {
  if (value === null) return null;
  if (!exact(value, ["text", "index", "count"])) return undefined;
  const { text: page, index, count: pages } = value;
  return typeof page === "string" &&
    page.length <= PREVIEW_PAGE_CHARACTERS &&
    count(index) &&
    count(pages) &&
    index < pages
    ? { text: page, index, count: pages }
    : undefined;
}

/** Validates a Worker message; null for anything unexpected. */
export function readWorkerMessage(data: unknown): DatasetWorkerMessage | null {
  if (!isPlainObject(data) || !count(data.requestId)) return null;
  const { requestId } = data;
  switch (data.type) {
    case "analyzing":
      return exact(data, ["type", "requestId"]) ? { type: "analyzing", requestId } : null;
    case "progress":
      return exact(data, ["type", "requestId", "loaded", "total"]) &&
        count(data.loaded) &&
        count(data.total)
        ? { type: "progress", requestId, loaded: data.loaded, total: data.total }
        : null;
    case "preview": {
      if (!exact(data, ["type", "requestId", "page"])) return null;
      const page = readPage(data.page);
      return page === undefined ? null : { type: "preview", requestId, page };
    }
    case "result": {
      if (!exact(data, ["type", "requestId", "outcome"])) return null;
      const outcome = readOutcome(data.outcome);
      return outcome === null ? null : { type: "result", requestId, outcome };
    }
    default:
      return null;
  }
}
