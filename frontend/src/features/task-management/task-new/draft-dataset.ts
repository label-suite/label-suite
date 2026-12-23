/**
 * The merged dataset of the New Task draft (spec 03-02 §上傳資料集, §資料列來源):
 * every read file counts as one dataset. The page holds no records: each file
 * keeps the Worker's candidates and one compact summary per record source it
 * has been read under, and the dataset is merged from those. Candidates are
 * the union of the files' sources, counted over every file and ordered by
 * their best score; under the chosen source the profile and the views are
 * the files' summaries merged in file order, and a file with no records there
 * is named and left out of the total.
 */
import {
  NO_VIEWS,
  mergeSummaries,
  type DatasetProfile,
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

/** The merged dataset under `sourcePath`. */
export function deriveDataset(
  files: readonly ReadFile[],
  sourcePath: SourcePath | null,
): DraftDataset {
  if (files.length === 0) return EMPTY_DATASET;
  const candidates = mergeSources(files);
  if (sourcePath === null) return { ...EMPTY_DATASET, candidates };
  const key = sourceKey(sourcePath);
  if (files.some((file) => !file.summaries.has(key))) {
    return { ...EMPTY_DATASET, candidates, complete: false };
  }
  const summaries: SourceSummary[] = [];
  const filesWithoutRecords: string[] = [];
  for (const file of files) {
    const summary = file.summaries.get(key) ?? null;
    if (summary === null || summary.count === 0) filesWithoutRecords.push(file.name);
    else summaries.push(summary);
  }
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
