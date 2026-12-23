/**
 * The column classification's half of the New Task store (dataset-classify
 * design D8): changing it, and the background checks of the columns chosen as
 * the data split. Kept apart from `task-new-draft-store.ts` to keep that file
 * within its size limit; it changes the same draft through the store's
 * internals.
 */
import {
  finishSplitCheck,
  startSplitCheck,
  uncheckedSplits,
  type ClassificationState,
  type FileColumns,
} from "../../dataset-classification/classification-state";
import { sourceKey } from "../dataset/record-source";
import type { SplitCheckResult } from "../dataset/split-check";
import { releaseProtectedTitle, type TaskNewDraft } from "../draft-transitions";
import { getTaskNewDraft, taskNewStoreInternals as store } from "../task-new-draft-store";

function fileColumns(draft: TaskNewDraft): FileColumns[] {
  const { sourcePath } = draft;
  if (sourcePath === null) return [];
  const key = sourceKey(sourcePath);
  return draft.files.map((file) => ({
    id: file.id,
    columns: file.summaries.get(key)?.columns ?? [],
  }));
}

/** Reads every data split column nobody has checked yet, one job per column (S239). */
export function checkSplits(): void {
  const draft = getTaskNewDraft();
  const { sourcePath } = draft;
  if (sourcePath === null) return;
  for (const target of uncheckedSplits(draft.classification, fileColumns(draft))) {
    const file = draft.files.find((entry) => entry.id === target.fileId);
    if (file === undefined) continue;
    const { column } = target;
    const queued = store
      .reader()
      .enqueue(file.id, file.file, { kind: "splitCheck", sourcePath, column });
    if (!("jobId" in queued)) continue;
    store.update((current) => ({
      ...current,
      classification: startSplitCheck(current.classification, target, queued.jobId),
    }));
  }
}

/** Takes a split check's answer; one nobody waits for any more changes nothing. */
export function receiveSplitCheck(
  fileId: string,
  column: string,
  jobId: number,
  result: SplitCheckResult | null,
): void {
  store.update((current) => {
    const classification = finishSplitCheck(
      current.classification,
      { fileId, column },
      jobId,
      result,
    );
    return classification === current.classification ? current : { ...current, classification };
  });
}

/**
 * Applies a change to the classification. A list title whose column became
 * protected goes back to auto (spec 03-02 §清單標題 第 11 條), and a column
 * chosen as the data split is checked in the background.
 */
export function changeClassification(
  change: (state: ClassificationState) => ClassificationState,
): void {
  store.update((current) => {
    const classification = change(current.classification);
    return classification === current.classification
      ? current
      : releaseProtectedTitle({ ...current, classification });
  });
  checkSplits();
}
