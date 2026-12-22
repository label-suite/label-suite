/**
 * The task's stage as the header names it and the overview's four steps show
 * it (spec 03-03 §共用任務標頭 第 6 條, §概覽 第 2、4 條): one table, so the two
 * never disagree. Both trial statuses are the trial stage.
 */
import type { TaskDetailDataStatus } from "@/api/generated/label-suite.schemas";

/** The four steps, in order. */
export const STAGE_STEPS = ["draft", "trial", "official", "completed"] as const;

/** One of the four steps. */
export type StageStep = (typeof STAGE_STEPS)[number];

const STEP_OF_STATUS = {
  draft: "draft",
  dry_run_in_progress: "trial",
  waiting_iaa_confirmation: "trial",
  official_run_in_progress: "official",
  completed: "completed",
} as const satisfies Record<TaskDetailDataStatus, StageStep>;

/** The step a task with `status` is on. */
export function stageOf(status: TaskDetailDataStatus): StageStep {
  return STEP_OF_STATUS[status];
}

/** The `taskDetail` key of a step's word. */
export function stepLabelKey(step: StageStep): `stages.${StageStep}` {
  return `stages.${step}`;
}

/**
 * The round the header names beside the stage: the latest one of the current
 * cycle, in the trial stage only, or null.
 */
export function stageRoundNo(
  status: TaskDetailDataStatus,
  currentRoundNo: number | null,
): number | null {
  return stageOf(status) === "trial" ? currentRoundNo : null;
}

/** The `taskDetail` key of the stage word for `status`. */
export function stageLabelKey(status: TaskDetailDataStatus): `stages.${StageStep}` {
  return stepLabelKey(stageOf(status));
}
