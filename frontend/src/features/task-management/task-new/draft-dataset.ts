/**
 * The merged dataset of the New Task draft (spec 03-02 §上傳資料集, §資料列來源):
 * every read file counts as one dataset. Candidates are the union of each
 * file's record sources, counted over every file and ordered by their best
 * score; the records are those of every file under the chosen source, in file
 * order; a file with no records there is named and left out of the total.
 */
import { profileFields, type DatasetProfile } from "./dataset/field-profile";
import {
  extractRecords,
  sourceKey,
  type AcceptedDataset,
  type DatasetRecord,
  type SourcePath,
} from "./dataset/record-source";

/** One record source of the merged dataset. */
export interface MergedSource {
  /** Where it sits. */
  path: SourcePath;
  /** Its `sourceKey`. */
  key: string;
  /** Records under it, over every file. */
  count: number;
}

/** One read file's name and content. */
export interface ReadFile {
  /** The file name. */
  name: string;
  /** What the Worker returned. */
  dataset: AcceptedDataset;
}

/** The merged dataset under the chosen source. */
export interface DraftDataset {
  /** The record sources, best first. */
  candidates: MergedSource[];
  /** The records under the chosen source, every file in order. */
  records: DatasetRecord[];
  /** Their profile; null when there are none. */
  profile: DatasetProfile | null;
  /** Read files that give no records under the chosen source. */
  filesWithoutRecords: string[];
}

/** The dataset before any file is read. */
export const EMPTY_DATASET: DraftDataset = {
  candidates: [],
  records: [],
  profile: null,
  filesWithoutRecords: [],
};

/** The union of the files' record sources, best score first. */
export function mergeSources(files: readonly ReadFile[]): MergedSource[] {
  const best = new Map<string, { path: SourcePath; score: number }>();
  for (const { dataset } of files) {
    for (const candidate of dataset.candidates) {
      const key = sourceKey(candidate.path);
      const seen = best.get(key);
      if (seen === undefined || candidate.score > seen.score) {
        best.set(key, { path: candidate.path, score: candidate.score });
      }
    }
  }
  return [...best.entries()]
    .sort(([, a], [, b]) => b.score - a.score)
    .map(([key, { path }]) => ({
      key,
      path,
      count: files.reduce(
        (sum, file) => sum + (extractRecords(file.dataset.root, path)?.length ?? 0),
        0,
      ),
    }));
}

/** The merged dataset under `sourcePath`. */
export function deriveDataset(
  files: readonly ReadFile[],
  sourcePath: SourcePath | null,
): DraftDataset {
  if (files.length === 0) return EMPTY_DATASET;
  const candidates = mergeSources(files);
  if (sourcePath === null) return { ...EMPTY_DATASET, candidates };
  const records: DatasetRecord[] = [];
  const filesWithoutRecords: string[] = [];
  for (const file of files) {
    const found = extractRecords(file.dataset.root, sourcePath);
    if (found === null) filesWithoutRecords.push(file.name);
    // One push per record: spreading hundreds of thousands of records as
    // arguments would exceed the call stack.
    else for (const record of found) records.push(record);
  }
  return {
    candidates,
    records,
    profile: records.length > 0 ? profileFields(records) : null,
    filesWithoutRecords,
  };
}
