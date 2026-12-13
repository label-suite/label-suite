/**
 * What step two needs from the draft (design D4, D5): the preview's first
 * record under the current source and roles, and the chosen types with their
 * leave conditions. The first record exists only once there are records, so
 * `null` (no dataset yet) is the only case that shows sample text.
 */
import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";

import { currentRoles, inputFieldCount, type TaskNewDraft } from "../draft-transitions";
import type { PreviewRecord } from "./preview-text";
import {
  NO_SETTINGS_EDITOR,
  stepTwoConditions,
  type StepTwoConditions,
} from "./step-two-conditions";
import { chosenOutputTypes, stepTwoProblems, type ChosenOutputType } from "./step-two-state";

/** The preview's view of the draft's dataset; null before any record. */
export function previewRecordOf(draft: TaskNewDraft): PreviewRecord | null {
  const { firstRecord, profile } = draft.dataset;
  if (firstRecord === null) return null;
  return {
    firstRecord,
    columns: profile?.columns ?? firstRecord.columns,
    roles: currentRoles(draft).roles,
    dialogue: draft.dialogue,
  };
}

/** Step two's model: the chosen types, the leave conditions and the input field count. */
export interface StepTwoModel {
  /** The chosen output types, in tick order. */
  chosen: ChosenOutputType[];
  /** Whether step two may be left, and the first problem. */
  conditions: StepTwoConditions;
  /** The chosen input type's field count; 1 without one. */
  inputFieldCount: number;
}

/** Step two's model from the draft and the options; no settings editor this time (Q2). */
export function stepTwoModel(draft: TaskNewDraft, options: TaskCreationOptionsData): StepTwoModel {
  const chosen = chosenOutputTypes(draft.outputTypeKeys, options, draft.outputSettings);
  return {
    chosen,
    conditions: stepTwoConditions(stepTwoProblems(chosen), NO_SETTINGS_EDITOR),
    inputFieldCount: inputFieldCount(draft, options) ?? 1,
  };
}
