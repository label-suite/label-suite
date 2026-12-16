/**
 * Steps three and four and the create attempt, as `task-new-draft-store.ts`
 * sees them (design D4): their stores live apart from the draft, and the
 * draft store only asks here whether they differ from a blank start, clears
 * them in order, hears of their changes, and tells step three it is being
 * entered. Kept apart so the draft store stays within its size limit.
 */
import { clearCreateAttempt, subscribeCreateAttempt } from "./create/create-attempt-store";
import {
  clearGuidelines,
  isGuidelinesDirty,
  subscribeGuidelines,
} from "./guidelines/task-new-guidelines-store";
import {
  clearStartup,
  enterStartup,
  isStartupDirty,
  subscribeStartup,
} from "./startup/task-new-startup-store";
import { getTaskNewDraft, taskNewStoreInternals as store } from "./task-new-draft-store";

/**
 * A step was entered. Entering step three prefills an unedited sample count
 * from the dataset's total and the highest dry-run ratio of the chosen
 * categories, both read now (Q10; Hard Rule 5).
 */
export function enterLaterStep(step: number): void {
  if (step !== 3) return;
  const draft = getTaskNewDraft();
  const chosen = new Set(draft.categoryKeys);
  const ratios = (store.options()?.categories ?? [])
    .filter((category) => chosen.has(category.key))
    .map((category) => category.dryRunSampleRatio);
  enterStartup(draft.dataset.profile?.total ?? 0, ratios);
}

/** True when step three differs from its prefill or step four holds anything. */
export function laterStepsDirty(): boolean {
  return isStartupDirty() || isGuidelinesDirty();
}

/** Empties steps three and four, then the create attempt. */
export function clearLaterSteps(): void {
  clearStartup();
  clearGuidelines();
  clearCreateAttempt();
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
