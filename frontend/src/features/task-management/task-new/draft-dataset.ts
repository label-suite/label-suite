/**
 * The merged dataset of the New Task draft (spec 03-02 §上傳資料集, §資料列來源):
 * every read file counts as one dataset. The page holds no records: each file
 * keeps the Worker's candidates and one compact summary per record source it
 * has been read under, and the dataset is merged from those. Candidates are
 * the union of the files' sources, counted over every file and ordered by
 * their best score; under the chosen source the profile and the views are
 * the files' summaries merged in file order, and a file with no records there
 * is named and left out of the total.
 *
 * A draft's basics may start with imported files (dataset-classify design D8):
 * they are one more summary, first in order. They fix the record source, and
 * only their columns are listed, never saying which others a new file has.
 */
import {
  NO_VIEWS,
  mergeSummaries,
  type ColumnSummary,
  type DatasetProfile,
  type MergedSummary,
  type RecordViews,
  type SourceSummary,
} from "./dataset/field-profile";
import { sourceKey, type RecordSourceCandidate, type SourcePath } from "./dataset/record-source";
import type { FirstRecordView } from "./dataset/record-views";

/** One record source of the merged dataset. */
export interface MergedSource {
  /** Where it sits. */
  path: SourcePath;
  /** Its `sourceKey`. */
  key: string;
  /** Records under it, over every file. */
  count: number;
}

/** What the page keeps of one read file. */
export interface ReadFile {
  /** The file name. */
  name: string;
  /** The file's record sources with their counts. */
  candidates: readonly RecordSourceCandidate[];
  /** Its summary per `sourceKey` read so far; null where it gives no records. */
  summaries: ReadonlyMap<string, SourceSummary | null>;
}

/**
 * The label settings' preview record (task-new-output-settings design D4): the first
 * record of the first file that gives records under the chosen source, with
 * that file's columns, since the view's cells follow them.
 */
export interface DatasetFirstRecord {
  /** The columns the view's cells follow, in order. */
  columns: string[];
  /** The view; null when the file's summary had no room for it (every cell omitted). */
  view: FirstRecordView | null;
}

/** The merged dataset under the chosen source. */
export interface DraftDataset {
  /** The record sources, best first. */
  candidates: MergedSource[];
  /** Every read file has been summarized under the chosen source. */
  complete: boolean;
  /** Bounded views of the first records under the chosen source, every file in order. */
  views: RecordViews;
  /** Columns holding an array of objects in some record. */
  objectArrayColumns: string[];
  /** The merged profile; null when there are no records (or the dataset is not complete). */
  profile: DatasetProfile | null;
  /** Read files that give no records under the chosen source. */
  filesWithoutRecords: string[];
  /** The label settings' preview record; null when there are no records. */
  firstRecord: DatasetFirstRecord | null;
}

/** The imported files that stay, as one summary. */
export interface ImportedSummary {
  /** Their record source, which a new file has to have as well. */
  path: SourcePath;
  /** The files, for the limits on their number and size. */
  files: readonly { name: string; size: number }[];
  /** What their records give; its columns are the ones a role can be given to. */
  summary: SourceSummary;
  /** The columns whose counts are not known exactly. */
  partial: ReadonlySet<string>;
}

/** The dataset before any file is read. */
export const EMPTY_DATASET: DraftDataset = {
  candidates: [],
  complete: true,
  views: NO_VIEWS,
  objectArrayColumns: [],
  profile: null,
  filesWithoutRecords: [],
  firstRecord: null,
};

/** The union of the files' record sources, counted over every file, best score first. */
export function mergeSources(files: readonly ReadFile[]): MergedSource[] {
  const merged = new Map<string, { path: SourcePath; score: number; count: number }>();
  for (const file of files) {
    for (const candidate of file.candidates) {
      const key = sourceKey(candidate.path);
      const seen = merged.get(key);
      if (seen === undefined) {
        merged.set(key, { path: candidate.path, score: candidate.score, count: candidate.count });
      } else {
        seen.count += candidate.count;
        seen.score = Math.max(seen.score, candidate.score);
      }
    }
  }
  return [...merged.entries()]
    .sort(([, a], [, b]) => b.score - a.score)
    .map(([key, { path, count }]) => ({ key, path, count }));
}

/** Every file's summary under one source, and the files without records there. */
function summariesUnder(
  files: readonly ReadFile[],
  key: string,
): { summaries: SourceSummary[]; filesWithoutRecords: string[] } {
  const summaries: SourceSummary[] = [];
  const filesWithoutRecords: string[] = [];
  for (const file of files) {
    const summary = file.summaries.get(key) ?? null;
    if (summary === null || summary.count === 0) filesWithoutRecords.push(file.name);
    else summaries.push(summary);
  }
  return { summaries, filesWithoutRecords };
}

const NOT_COUNTED: ColumnSummary = {
  types: [],
  present: 0,
  missing: 0,
  emptyLists: 0,
  missingRefs: [],
};

/** `summary` with only `columns`; one it lacks is not counted, since the platform compares them. */
function onlyColumns(summary: SourceSummary, columns: readonly string[]): SourceSummary {
  const fields = new Map(summary.fields);
  return {
    ...summary,
    columns: [...columns],
    fields: columns.map((column) => [column, fields.get(column) ?? NOT_COUNTED]),
    objectArrayColumns: summary.objectArrayColumns.filter((column) => columns.includes(column)),
  };
}

/** The imported files' summary merged with the new files'. */
function mergeImported(imported: ImportedSummary, added: readonly SourceSummary[]): MergedSummary {
  const { columns } = imported.summary;
  const merged = mergeSummaries([
    imported.summary,
    ...added.map((summary) => onlyColumns(summary, columns)),
  ]);
  const unknown = new Set(imported.partial);
  for (const summary of added) {
    for (const column of columns) if (!summary.columns.includes(column)) unknown.add(column);
  }
  const fields = new Map(merged.profile.fields);
  for (const column of unknown) {
    const field = fields.get(column);
    if (field !== undefined) fields.set(column, { ...field, partial: true });
  }
  return { ...merged, profile: { ...merged.profile, fields } };
}

/** The dataset of the imported files that stay and the new ones, under the imported source. */
function deriveImported(files: readonly ReadFile[], imported: ImportedSummary): DraftDataset {
  const key = sourceKey(imported.path);
  const { summaries, filesWithoutRecords } = summariesUnder(files, key);
  const merged =
    imported.summary.count === 0 ? mergeSummaries(summaries) : mergeImported(imported, summaries);
  return {
    candidates: [{ path: imported.path, key, count: merged.profile.total }],
    complete: true,
    views: merged.views,
    objectArrayColumns: merged.objectArrayColumns,
    profile: merged.profile.total === 0 ? null : merged.profile,
    filesWithoutRecords,
    firstRecord: null,
  };
}

/** The merged dataset under `sourcePath`, or under the imported files' own source. */
export function deriveDataset(
  files: readonly ReadFile[],
  sourcePath: SourcePath | null,
  imported: ImportedSummary | null = null,
): DraftDataset {
  if (imported !== null) return deriveImported(files, imported);
  if (files.length === 0) return EMPTY_DATASET;
  const candidates = mergeSources(files);
  if (sourcePath === null) return { ...EMPTY_DATASET, candidates };
  const key = sourceKey(sourcePath);
  if (files.some((file) => !file.summaries.has(key))) {
    return { ...EMPTY_DATASET, candidates, complete: false };
  }
  const { summaries, filesWithoutRecords } = summariesUnder(files, key);
  if (summaries.length === 0) return { ...EMPTY_DATASET, candidates, filesWithoutRecords };
  const merged = mergeSummaries(summaries);
  const [first] = summaries;
  return {
    candidates,
    complete: true,
    views: merged.views,
    objectArrayColumns: merged.objectArrayColumns,
    profile: merged.profile,
    filesWithoutRecords,
    firstRecord: first === undefined ? null : { columns: first.columns, view: first.firstRecord },
  };
}
