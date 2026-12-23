/**
 * The five steps of New Task by name (spec 03-02 §五個步驟; dataset-classify
 * design D10): the draft, its save and the tests name a step, never count it,
 * so adding a step changes no other step's meaning.
 */

/** The steps, in order. */
export const TASK_NEW_STEPS = [
  "basicInfo",
  "classification",
  "labelConfig",
  "startup",
  "guidelines",
] as const;

/** One step. */
export type TaskNewStep = (typeof TASK_NEW_STEPS)[number];

/** The step before `step`; the first one stays. */
export function stepBefore(step: TaskNewStep): TaskNewStep {
  return TASK_NEW_STEPS[TASK_NEW_STEPS.indexOf(step) - 1] ?? step;
}

/** The step after `step`; the last one stays. */
export function stepAfter(step: TaskNewStep): TaskNewStep {
  return TASK_NEW_STEPS[TASK_NEW_STEPS.indexOf(step) + 1] ?? step;
}
