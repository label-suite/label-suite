/**
 * The changes `DatasetEditing` makes when a Worker answers or the dialogue is
 * switched: pure, so that class holds only the jobs and when to ask for them.
 */
import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";

import { finishSplitCheck, type FileColumns } from "../dataset-classification/classification-state";
import type { FileSummary, PreviewPage } from "./dataset/analyze-dataset";
import { overRecordLimit, type DatasetBlock } from "./dataset/dataset-limits";
import type { TrackedJob } from "./dataset/dataset-worker-client";
import { sourceKey } from "./dataset/record-source";
import type { SplitCheckResult } from "./dataset/split-check";
import { currentRoles, inputFieldCount, refreshDerived, type DatasetDraft } from "./dataset-draft";
import { declineDialogue, detectDialogue, restartDialogue } from "./field-preview/dialogue-detect";

/** Each file's columns under the chosen source. */
export function fileColumns(draft: DatasetDraft): FileColumns[] {
  const { sourcePath } = draft;
  if (sourcePath === null) return [];
  const key = sourceKey(sourcePath);
  return draft.files.map((file) => ({
    id: file.id,
    columns: file.summaries.get(key)?.columns ?? [],
  }));
}

/** Why a read file's records do not fit beside the other files'; null when they do. */
export function recordsBlock(
  draft: DatasetDraft,
  fileId: string,
  { sourcePath, source }: FileSummary,
  options: TaskCreationOptionsData | null,
): DatasetBlock | null {
  if (sourcePath === null || source === null) return null;
  const key = sourceKey(sourcePath);
  const others = draft.files.filter((file) => file.id !== fileId);
  const total = others.reduce((sum, file) => sum + (file.summaries.get(key)?.count ?? 0), 0);
  return overRecordLimit(source.count, total, options?.limits ?? null);
}

/** Ticks or unticks the dialogue proposal; ticking detects and prefills afresh. */
export function toggleDialogue<D extends DatasetDraft>(
  draft: D,
  enabled: boolean,
  options: TaskCreationOptionsData | null,
): D {
  if (!enabled) return { ...draft, dialogue: declineDialogue(draft.dialogue) };
  const detection = detectDialogue(
    draft.dataset.views.shapeRows,
    draft.dataset.profile?.columns ?? [],
    currentRoles(draft).roles,
    inputFieldCount(draft, options),
  );
  return refreshDerived(
    { ...draft, dialogue: restartDialogue(draft.dialogue, detection) },
    options,
  );
}

/** Takes a preview page; an answer for a preview closed or reopened since is stale. */
export function withPreviewPage<D extends DatasetDraft>(
  draft: D,
  fileId: string,
  page: PreviewPage | null,
  job: TrackedJob,
): D {
  const shown = draft.preview;
  if (shown?.fileId !== fileId || shown.jobId !== job.id) return draft;
  if (page === null) return { ...draft, preview: { ...shown, count: 0, jobId: null } };
  const pages = [...shown.pages, page.text];
  return { ...draft, preview: { ...shown, pages, count: page.count, jobId: null } };
}

/** Takes a split check's answer; one nobody waits for any more changes nothing. */
export function withSplitCheck<D extends DatasetDraft>(
  draft: D,
  fileId: string,
  result: SplitCheckResult | null,
  job: TrackedJob,
): D {
  if (job.kind !== "splitCheck") return draft;
  const target = { fileId, column: job.column };
  const classification = finishSplitCheck(draft.classification, target, job.id, result);
  return classification === draft.classification ? draft : { ...draft, classification };
}
