/**
 * Which Worker jobs the New Task draft needs (task-new-basics design D2,
 * revised): every file already read must be summarized under the chosen
 * record source. A file without that summary is read again by a fresh Worker
 * and shows as queued until it answers; the page never derives it from a
 * parsed file of its own.
 */
import { sourceKey, type SourcePath } from "./dataset/record-source";
import type { DraftFile, TaskNewDraft } from "./draft-transitions";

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
export function missingSummaries(
  draft: TaskNewDraft,
  pending: ReadonlySet<string>,
): { draft: TaskNewDraft; jobs: SummaryJob[] } {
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
