/**
 * The messages between the page and a dataset Worker (task-new-basics design
 * D2, revised after the Codex review of 714ed48b), and the validation of what
 * a Worker sends back. A Worker reads one file and answers with progress,
 * `analyzing`, then either a compact `FileSummary` or the preview text; it
 * never sends the parsed file.
 */
import type { DatasetReadOutcome, FileSummary, PreviewPage } from "./analyze-dataset";
import type { ColumnSummary, RecordRef, SourceSummary, ValueType } from "./field-profile";
import {
  isPlainObject,
  type AppendContext,
  type DatasetBlockReason,
  type RecordSourceCandidate,
  type SourcePath,
} from "./record-source";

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

const BLOCK_REASONS: readonly DatasetBlockReason[] = [
  "format",
  "size",
  "encoding",
  "notJson",
  "columns",
];
const VALUE_TYPES: readonly ValueType[] = ["string", "number", "boolean", "array", "object"];

function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isStrings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isPath(value: unknown): value is SourcePath {
  return (
    Array.isArray(value) &&
    value.every((step) => typeof step === "string" || typeof step === "number")
  );
}

function isCandidate(value: unknown): value is RecordSourceCandidate {
  return (
    isPlainObject(value) && isPath(value.path) && isNumber(value.count) && isNumber(value.score)
  );
}

function isRef(value: unknown): value is RecordRef {
  return isPlainObject(value) && (typeof value.id === "string" || isNumber(value.row));
}

function isColumn(value: unknown): value is ColumnSummary {
  return (
    isPlainObject(value) &&
    Array.isArray(value.types) &&
    value.types.every((type) => VALUE_TYPES.some((known) => known === type)) &&
    isNumber(value.present) &&
    isNumber(value.missing) &&
    Array.isArray(value.missingRefs) &&
    value.missingRefs.every(isRef)
  );
}

function isField(value: unknown): value is [string, ColumnSummary] {
  return Array.isArray(value) && typeof value[0] === "string" && isColumn(value[1]);
}

function isSourceSummary(value: unknown): value is SourceSummary {
  return (
    isPlainObject(value) &&
    isNumber(value.count) &&
    isStrings(value.columns) &&
    Array.isArray(value.fields) &&
    value.fields.every(isField) &&
    Array.isArray(value.firstRefs) &&
    value.firstRefs.every(isRef) &&
    isStrings(value.objectArrayColumns) &&
    Array.isArray(value.tableRows) &&
    Array.isArray(value.titleRows) &&
    Array.isArray(value.shapeRows)
  );
}

function readSummary(value: unknown): FileSummary | null {
  if (!isPlainObject(value)) return null;
  const { candidates, sourcePath, source } = value;
  if (!Array.isArray(candidates) || !candidates.every(isCandidate)) return null;
  if (sourcePath !== null && !isPath(sourcePath)) return null;
  if (source !== null && !isSourceSummary(source)) return null;
  return { candidates, sourcePath, source };
}

function readOutcome(value: unknown): DatasetReadOutcome | null {
  if (!isPlainObject(value)) return null;
  if (value.status === "blocked") {
    const reason = BLOCK_REASONS.find((known) => known === value.reason);
    return reason === undefined ? null : { status: "blocked", reason };
  }
  if (value.status !== "accepted") return null;
  const summary = readSummary(value.summary);
  return summary === null ? null : { status: "accepted", summary };
}

function readPage(value: unknown): PreviewPage | null | undefined {
  if (value === null) return null;
  if (!isPlainObject(value)) return undefined;
  const { text, index, count } = value;
  return typeof text === "string" && isNumber(index) && isNumber(count)
    ? { text, index, count }
    : undefined;
}

/** Validates a Worker message; null for anything unexpected. */
export function readWorkerMessage(data: unknown): DatasetWorkerMessage | null {
  if (!isPlainObject(data) || !isNumber(data.requestId)) return null;
  const { requestId } = data;
  switch (data.type) {
    case "analyzing":
      return { type: "analyzing", requestId };
    case "progress":
      return isNumber(data.loaded) && isNumber(data.total)
        ? { type: "progress", requestId, loaded: data.loaded, total: data.total }
        : null;
    case "preview": {
      const page = readPage(data.page);
      return page === undefined ? null : { type: "preview", requestId, page };
    }
    case "result": {
      const outcome = readOutcome(data.outcome);
      return outcome === null ? null : { type: "result", requestId, outcome };
    }
    default:
      return null;
  }
}
