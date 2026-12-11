/**
 * The step-one conditions of the current draft (task-new-basics design D7):
 * the bridge from the draft store and the creation options to
 * `evaluateStepOne`, shared by the view, the banner and the field preview.
 */
import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";

import { currentRoles, type TaskNewDraft } from "./draft-transitions";
import { evaluateStepOne, type StepOneConditions } from "./step-one-conditions";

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
    roles: currentRoles(draft).roles,
    minRecords: options.limits.datasetMinRecords,
  });
}
