/**
 * The New Task page's model (ui-design §元件樹 非畫面的程式 `useTaskNew`):
 * the creation options read, the draft store and the step-one conditions in
 * one place. The options are handed to the store, whose guesses and limits
 * come from them (Hard Rule 5).
 */
import { useEffect } from "react";

import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";

import { draftConditions } from "./draft-conditions";
import type { TaskNewDraft } from "./draft-transitions";
import type { StepOneConditions } from "./step-one-conditions";
import { setTaskNewOptions, useTaskNewDraft } from "./task-new-draft-store";
import { useTaskCreationOptions, type CreationOptionsStatus } from "./use-task-creation-options";

/** What the page and the view draw from. */
export interface TaskNewModel {
  /** What the page draws: loading, error, denied or the wizard. */
  status: CreationOptionsStatus;
  /** The creation options; null before the first answer. */
  options: TaskCreationOptionsData | null;
  /** This mount's read has answered. */
  settled: boolean;
  /** Reads the options again after a failure. */
  retry: () => void;
  /** A retry is under way. */
  retrying: boolean;
  /** The page's content. */
  draft: TaskNewDraft;
  /** The step-one conditions; null without options. */
  conditions: StepOneConditions | null;
}

/** Reads the options and the draft and evaluates step one. */
export function useTaskNew(): TaskNewModel {
  const read = useTaskCreationOptions();
  const draft = useTaskNewDraft();
  const { options } = read;

  useEffect(() => {
    if (options !== null) setTaskNewOptions(options);
  }, [options]);

  return {
    ...read,
    draft,
    conditions: options === null ? null : draftConditions(draft, options),
  };
}
