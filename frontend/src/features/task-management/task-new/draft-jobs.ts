/**
 * Which Worker jobs the New Task draft needs (task-new-basics design D2,
 * revised): every file already read must be summarized under the chosen
 * record source. A file without that summary is read again by a fresh Worker
 * and shows as queued until it answers; the page never derives it from a
 * parsed file of its own. The label settings' dataset prefill reads every read file
 * again for its Output columns (#761).
 */
import type { DatasetJob } from "./dataset/dataset-worker-client";
import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";

import { PREFILL_ERRORS_MAX, type PrefillLimits } from "./dataset/prefill-scan";
import { sourceKey, type SourcePath } from "./dataset/record-source";
import {
  currentRoles,
  type DatasetDraft,
  type DraftFile,
  type TaskNewDraft,
} from "./draft-transitions";
import { columnsWithRole } from "./field-role";

/** One summary to ask for. */
export interface SummaryJob {
  /** The file's row id. */
  fileId: string;
  /** The file itself. */
  file: File;
  /** The source to summarize. */
  sourcePath: SourcePath;
}

/** The key that marks a summary as asked for. */
export function pendingKey(fileId: string, sourcePath: SourcePath): string {
  return `${fileId}|${sourceKey(sourcePath)}`;
}

function needsSummary(file: DraftFile, key: string): boolean {
  return file.candidates !== null && !file.summaries.has(key);
}

/**
 * The summaries the chosen source still lacks and not yet asked for; those
 * files are marked queued. Returns the draft unchanged when there are none.
 */
export function missingSummaries<D extends DatasetDraft>(
  draft: D,
  pending: ReadonlySet<string>,
): { draft: D; jobs: SummaryJob[] } {
  const path = draft.sourcePath;
  if (path === null) return { draft, jobs: [] };
  const key = sourceKey(path);
  const jobs = draft.files
    .filter((file) => needsSummary(file, key) && !pending.has(pendingKey(file.id, path)))
    .map((file) => ({ fileId: file.id, file: file.file, sourcePath: path }));
  if (jobs.length === 0) return { draft, jobs };
  const asked = new Set(jobs.map((job) => job.fileId));
  return {
    draft: {
      ...draft,
      files: draft.files.map((file) =>
        asked.has(file.id) ? { ...file, status: "queued" as const, progress: 0 } : file,
      ),
    },
    jobs,
  };
}

/**
 * What the dataset prefill reads (system-design §從資料集帶入的資料從哪裡來
 * 第 1 條): the read files, the record source, and the Output and Input
 * columns. Null when there is no Output column, so nothing is read.
 */
export function prefillBasis(draft: TaskNewDraft): string | null {
  const { roles } = currentRoles(draft);
  const columns = draft.dataset.profile?.columns ?? [];
  const outputs = columnsWithRole(columns, roles, "output");
  if (draft.sourcePath === null || outputs.length === 0) return null;
  return JSON.stringify({
    files: draft.files.filter((file) => file.candidates !== null).map((file) => file.id),
    source: sourceKey(draft.sourcePath),
    outputs,
    inputs: columnsWithRole(columns, roles, "input"),
  });
}

/** The current source's Output columns; the prefill reads nothing else (Hard Rule 6). */
export function outputColumns(draft: TaskNewDraft): string[] {
  return columnsWithRole(draft.dataset.profile?.columns ?? [], currentRoles(draft).roles, "output");
}

/**
 * The bounds a prefill job is sent with: a `label_tree` field's three limits
 * (the shipped 8, 500 and 100 when no declaration has one), the options'
 * distinct-value limit and `PREFILL_ERRORS_MAX`.
 */
export function prefillLimits(options: TaskCreationOptionsData | null): PrefillLimits {
  const tree = (options?.categories ?? [])
    .flatMap((category) => category.outputTypes)
    .flatMap((type) => type.settings.fields)
    .find((field) => field.kind === "label_tree");
  return {
    maxDepth: tree?.kind === "label_tree" ? tree.maxDepth : 8,
    maxNodes: tree?.kind === "label_tree" ? tree.maxNodes : 500,
    maxTextLength: tree?.kind === "label_tree" ? tree.maxTextLength : 100,
    distinctValuesMax: options?.limits.prefillDistinctValuesMax ?? 500,
    errorsMax: PREFILL_ERRORS_MAX,
  };
}

/** True for a job that reads the file into the dataset, so its row shows how far it is. */
export function readsFile(job: DatasetJob): boolean {
  return job.kind === "read" || job.kind === "summarize";
}
