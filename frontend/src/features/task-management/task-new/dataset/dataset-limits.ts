/**
 * The dataset's limits as a file is chosen (spec 03-02 §上傳資料集 第 8、9 條,
 * Q44; api-contract §前端要配合的 第 4 件): the file that would take the dataset
 * over one is kept out, the others stay. Every number comes from the options'
 * `limits`; the platform checks the same again. What needs the file's content
 * (its columns and each record's size) is checked in the Worker.
 */
import type { TaskCreationLimits } from "@/api/generated/label-suite.schemas";

import type { DatasetReadFailure } from "./dataset-worker-client";

const BYTES_PER_MB = 1_048_576;

/** Why a file was kept out, with the numbers its sentence names. */
export interface DatasetBlock {
  /** The reason. */
  reason: DatasetReadFailure;
  /** The records in total, or which record it was. */
  n?: number;
  /** The limit, in megabytes for a size. */
  max?: number;
}

/**
 * The characters the platform takes in no file name: a path's or a shell's,
 * and what does not print (backend/app/core/upload_storage.py).
 */
const REFUSED_CHARACTER = /[\\/:<>"|?*\p{C}\p{Zl}\p{Zp}]|(?! )\p{Zs}/u;

/** True when the platform takes the file's name. */
export function isAcceptedName(name: string): boolean {
  return !REFUSED_CHARACTER.test(name);
}

/** `reason` with its limit; the numbers are left out where the sentence has none. */
export function blockWithLimit(
  reason: DatasetReadFailure,
  limits: TaskCreationLimits | null,
  n?: number,
): DatasetBlock {
  if (limits === null) return { reason, n };
  const max: Partial<Record<DatasetReadFailure, number>> = {
    files: limits.datasetFilesMaxCount,
    totalSize: limits.datasetTotalMaxBytes / BYTES_PER_MB,
    records: limits.datasetMaxRecords,
    columnLimit: limits.datasetMaxColumns,
    recordSize: limits.datasetRecordMaxBytes / BYTES_PER_MB,
  };
  return { reason, n, max: max[reason] };
}

/** Why `file` cannot join the files already there; null when it can. */
export function overFileLimits(
  file: Pick<File, "size">,
  others: readonly Pick<File, "size">[],
  limits: TaskCreationLimits | null,
): DatasetBlock | null {
  if (limits === null) return null;
  if (others.length >= limits.datasetFilesMaxCount) return blockWithLimit("files", limits);
  const total = others.reduce((sum, other) => sum + other.size, file.size);
  return total > limits.datasetTotalMaxBytes ? blockWithLimit("totalSize", limits) : null;
}

/** Why a file's records cannot join the others' under one source; null when they can. */
export function overRecordLimit(
  count: number,
  others: number,
  limits: TaskCreationLimits | null,
): DatasetBlock | null {
  const total = count + others;
  if (limits === null || total <= limits.datasetMaxRecords) return null;
  return blockWithLimit("records", limits, total);
}
