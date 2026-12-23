/**
 * The dataset prefill's pure transitions over the New Task draft
 * (system-design §從資料集帶入的資料從哪裡來, §狀態 從資料集帶入; clarification
 * Q4, Q25). The store runs the Worker jobs; these decide what the draft keeps.
 * When every file has answered, the summaries are merged, matched and seeded
 * (`planPrefill`), the preview record's positions are checked, and the seeded
 * settings replace the current ones unless the check refused them.
 */
import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";

import { completeColumns } from "./dataset/field-profile";
import type { PrefillFileSummary } from "./dataset/prefill-scan";
import { prefillLimits } from "./draft-jobs";
import { configDraftOf } from "./draft-settings";
import { inputFieldCount, type TaskNewDraft } from "./draft-transitions";
import { previewRecordOf } from "./label-config/draft-preview";
import { checkPrefillPositions, inputCells } from "./label-config/prefill/check-prefill-positions";
import { mergePrefillSummaries } from "./label-config/prefill/merge-prefill";
import { planPrefill } from "./label-config/prefill/plan-prefill";
import { IDLE_PREFILL } from "./label-config/prefill/prefill-state";
import { taskConfigCatalog } from "./label-config/validate-task-config";

/** The prefill starts reading `fileIds` for `basis` with the queued `jobIds`. */
export function startPrefill(
  draft: TaskNewDraft,
  basis: string,
  fileIds: readonly string[],
  jobIds: readonly number[],
): TaskNewDraft {
  return {
    ...draft,
    prefill: {
      ...IDLE_PREFILL,
      status: "reading",
      basis,
      fileIds,
      jobIds,
      version: draft.prefill.version,
    },
  };
}

/** Back to no prefill, as after a cancel; the next entry into the label settings reads again. */
export function resetPrefill(draft: TaskNewDraft): TaskNewDraft {
  if (draft.prefill.status === "idle" && draft.prefill.basis === null) return draft;
  return { ...draft, prefill: { ...IDLE_PREFILL, version: draft.prefill.version } };
}

/** One file's reading progress, as a share of every file. */
export function prefillProgress(
  draft: TaskNewDraft,
  fileId: string,
  percent: number,
): TaskNewDraft {
  const { prefill } = draft;
  const index = prefill.fileIds.indexOf(fileId);
  if (prefill.status !== "reading" || index < 0) return draft;
  const progress = Math.floor((index * 100 + percent) / prefill.fileIds.length);
  return progress === prefill.progress ? draft : { ...draft, prefill: { ...prefill, progress } };
}

function finish(draft: TaskNewDraft, options: TaskCreationOptionsData): TaskNewDraft {
  const { prefill } = draft;
  const files = prefill.fileIds.flatMap((id) => {
    const summary = prefill.summaries.get(id);
    return summary === undefined ? [] : [summary];
  });
  const merged = mergePrefillSummaries(files, prefillLimits(options));
  const plan = planPrefill(
    merged,
    configDraftOf(draft),
    taskConfigCatalog(options),
    completeColumns(draft.dataset.profile),
  );
  const checked = checkPrefillPositions(
    merged.firstRecord,
    inputFieldCount(draft, options) ?? 1,
    inputCells(previewRecordOf(draft)),
  );
  return {
    ...draft,
    outputSettings: plan.outputSettings ?? draft.outputSettings,
    prefill: {
      ...prefill,
      status: plan.outputSettings === null ? "failed" : "done",
      jobIds: [],
      progress: 100,
      plan,
      checked,
      version: prefill.version + 1,
    },
  };
}

/**
 * One file's prefill answer. A file that could not be read makes the whole
 * prefill unreadable (the defaults stay, Q25); the last answer finishes it.
 * An answer for another basis, or after a cancel, is ignored.
 */
export function receivePrefill(
  draft: TaskNewDraft,
  fileId: string,
  summary: PrefillFileSummary | null,
  options: TaskCreationOptionsData | null,
): TaskNewDraft {
  const { prefill } = draft;
  if (prefill.status !== "reading" || !prefill.fileIds.includes(fileId)) return draft;
  if (summary === null || options === null) {
    return { ...draft, prefill: { ...prefill, status: "unreadable", jobIds: [] } };
  }
  const summaries = new Map(prefill.summaries);
  summaries.set(fileId, summary);
  const next = { ...draft, prefill: { ...prefill, summaries } };
  return summaries.size === prefill.fileIds.length ? finish(next, options) : next;
}
