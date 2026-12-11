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
 * for an appended file, records under the current source with the same
 * first-level key set as the files already uploaded.
 */
import { summarizeRecords, type SourceSummary } from "./field-profile";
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
  type RecordSourceCandidate,
  type SourcePath,
} from "./record-source";

/** What the page asks of one file. */
export interface SummaryRequest {
  /** For an appended file: the current source and columns it must match; null otherwise. */
  append: AppendContext | null;
  /** The source to summarize; null for the file's own best one (or the append source). */
  sourcePath: SourcePath | null;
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

/** The result of the per-file checks. */
export type DatasetReadOutcome =
  { status: "accepted"; summary: FileSummary } | { status: "blocked"; reason: DatasetBlockReason };

/** The single-file preview's text is cut here, so one enormous record cannot flood the page. */
export const PREVIEW_MAX_CHARACTERS = 200_000;

/** Runs the checks on the decoded text and summarizes the requested source. */
export function analyzeDatasetText(text: string, request: SummaryRequest): DatasetReadOutcome {
  const parsed = parseDatasetText(text);
  if (!parsed.ok) return { status: "blocked", reason: "notJson" };
  const { append } = request;
  if (append !== null) {
    const records = extractRecords(parsed.root, append.sourcePath);
    if (records === null || !sameKeySet(recordColumns(records), append.columns)) {
      return { status: "blocked", reason: "columns" };
    }
  }
  const candidates = findRecordSources(parsed.root);
  const sourcePath = request.sourcePath ?? append?.sourcePath ?? candidates[0]?.path ?? null;
  const records = sourcePath === null ? null : extractRecords(parsed.root, sourcePath);
  return {
    status: "accepted",
    summary: {
      candidates,
      sourcePath,
      source: records === null ? null : summarizeRecords(records),
    },
  };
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
 * The single-file preview: the record `previewRecord` picks, as indented
 * JSON, cut at `PREVIEW_MAX_CHARACTERS`. Text that does not parse gives null.
 */
export function previewDatasetText(text: string, current: SourcePath | null): string | null {
  const parsed = parseDatasetText(text);
  if (!parsed.ok) return null;
  const record = previewRecord(parsed.root, findRecordSources(parsed.root), current);
  return previewJson(record);
}

/** A record as the preview shows it: indented JSON, cut at the limit. */
export function previewJson(record: unknown): string {
  const json = JSON.stringify(record, null, 2);
  return json.length > PREVIEW_MAX_CHARACTERS ? `${json.slice(0, PREVIEW_MAX_CHARACTERS)}…` : json;
}
