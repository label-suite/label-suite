/**
 * The step-one conditions of the current draft (task-new-basics design D7):
 * the bridge from the draft store and the creation options to
 * `evaluateStepOne`, shared by the view, the banner and the field preview.
 * The startup settings' condition is the sample count against the dataset's total
 * (design D6).
 */
import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";

import { currentRoles, type TaskNewDraft } from "./draft-transitions";
import { checkSampling, type SamplingCheck } from "./startup/startup-rules";
import { evaluateStepOne, type StepOneConditions } from "./step-one-conditions";

/** The startup settings' condition. */
export interface StepThreeCondition {
  /** What the sample count as typed amounts to. */
  result: SamplingCheck;
  /** The dataset's total, read in step one. */
  total: number;
  /** The largest count allowed: one less than the total. */
  max: number;
}

/** Checks the sample count as typed against the draft's total. */
export function draftStepThree(draft: TaskNewDraft, samplingRaw: string): StepThreeCondition {
  const total = draft.dataset.profile?.total ?? 0;
  return { result: checkSampling(samplingRaw, total), total, max: total - 1 };
}

/** Evaluates the six conditions for `draft` with `options`. */
export function draftConditions(
  draft: TaskNewDraft,
  options: TaskCreationOptionsData,
): StepOneConditions {
  const ready = draft.files.filter((file) => file.status === "ready").length;
  return evaluateStepOne({
    taskName: draft.taskName,
    outputTypeKeys: draft.outputTypeKeys,
    inputType: options.inputTypes.find((type) => type.key === draft.inputTypeKey) ?? null,
    files: { ready, reading: draft.files.length - ready },
    hasSource: draft.sourcePath !== null,
    profile: draft.dataset.profile,
    filesWithoutRecords: draft.dataset.filesWithoutRecords,
    roles: currentRoles(draft).roles,
    minRecords: options.limits.datasetMinRecords,
  });
}
