/**
 * The startup settings, the guidelines and the create attempt, as `task-new-draft-store.ts`
 * sees them (design D4): their stores live apart from the draft, and the
 * draft store only asks here whether they differ from a blank start, clears
 * them in order, hears of their changes, and tells the startup settings they are being
 * entered. Kept apart so the draft store stays within its size limit.
 * Clearing also deletes this tab's save for a reload (design D3), and the
 * whole page is read here as one snapshot for that save.
 */
import {
  clearCreateAttempt,
  getCreateAttempt,
  subscribeCreateAttempt,
} from "./create/create-attempt-store";
import { getDraftPersistence } from "./draft-persistence-browser";
import { endRestore } from "./draft-restore-run";
import { clearRestoreNotices } from "./restore-notice-store";
import type { TaskNewSnapshot } from "./draft-saved";
import {
  clearGuidelines,
  getGuidelinesState,
  isGuidelinesDirty,
  subscribeGuidelines,
} from "./guidelines/task-new-guidelines-store";
import {
  clearStartup,
  enterStartup,
  getStartupState,
  isStartupDirty,
  subscribeStartup,
} from "./startup/task-new-startup-store";
import { getTaskNewDraft, taskNewStoreInternals as store } from "./task-new-draft-store";
import type { TaskNewStep } from "./wizard-steps";

/**
 * A step was entered. Entering the startup settings prefills an unedited sample count
 * from the dataset's total and the highest dry-run ratio of the chosen
 * categories, both read now (Q10; Hard Rule 5).
 */
export function enterLaterStep(step: TaskNewStep): void {
  if (step !== "startup") return;
  const draft = getTaskNewDraft();
  const chosen = new Set(draft.categoryKeys);
  const ratios = (store.options()?.categories ?? [])
    .filter((category) => chosen.has(category.key))
    .map((category) => category.dryRunSampleRatio);
  enterStartup(draft.dataset.profile?.total ?? 0, ratios);
}

/** True once the content has gone out as a creation: created, or sent and not answered yet. */
export function isSent(): boolean {
  const { phase, sent } = getCreateAttempt();
  return phase === "succeeded" || sent;
}

/** True when the startup settings differ from their prefill or the guidelines hold anything. */
export function laterStepsDirty(): boolean {
  return isStartupDirty() || isGuidelinesDirty();
}

/**
 * Empties the startup settings, the guidelines, the create attempt, and this
 * tab's save; a restore still reading it is ended first.
 */
export function clearLaterSteps(): void {
  endRestore();
  clearStartup();
  clearGuidelines();
  clearCreateAttempt();
  clearRestoreNotices();
  void getDraftPersistence().clear();
}

/** The whole page as one snapshot. */
export function getTaskNewSnapshot(): TaskNewSnapshot {
  return {
    draft: getTaskNewDraft(),
    startup: getStartupState(),
    guidelines: getGuidelinesState(),
    attempt: getCreateAttempt(),
  };
}

/** Subscribes to all three; returns the unsubscribe function. */
export function subscribeLaterSteps(listener: () => void): () => void {
  const stops = [
    subscribeStartup(listener),
    subscribeGuidelines(listener),
    subscribeCreateAttempt(listener),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}
