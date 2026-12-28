/**
 * What the classification shows of one file, taken from the Worker's compact
 * summary under the chosen record source: each first-level column with its
 * type and its bounded first value. Every column is listed, also one that is
 * empty or appears in a few records only.
 */
import {
  mergeSummaries,
  type FieldType,
  type SourceSummary,
} from "../task-new/dataset/field-profile";
import type { PreviewCell } from "../task-new/dataset/record-views";

/** One first-level column of a file. */
export interface ClassificationColumn {
  /** Its raw name. */
  name: string;
  /** The type of its values. */
  type: FieldType;
  /** Its value in the file's first record; null when that record has no such key. */
  first: PreviewCell | null;
}

/** One file to classify. */
export interface ClassificationFile {
  /** The file's id in the draft. */
  id: string;
  /** Its name. */
  name: string;
  /** Its columns, in first-seen order. */
  columns: readonly ClassificationColumn[];
}

/** The file as the classification shows it, from its summary under the chosen source. */
export function classificationFile(
  id: string,
  name: string,
  summary: SourceSummary,
): ClassificationFile {
  const { fields } = mergeSummaries([summary]).profile;
  const first = new Map(summary.tableRows[0]);
  return {
    id,
    name,
    columns: summary.columns.map((column) => ({
      name: column,
      type: fields.get(column)?.type ?? "empty",
      first: first.get(column) ?? null,
    })),
  };
}
