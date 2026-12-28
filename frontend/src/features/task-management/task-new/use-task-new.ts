/**
 * The New Task page's model (ui-design §元件樹 非畫面的程式 `useTaskNew`):
 * the creation options read, the draft store and the step-one conditions in
 * one place. The options are handed to the store, whose guesses and limits
 * come from them (Hard Rule 5). The startup settings' content and condition join them;
 * the signed-in account the page passes is remembered once as the account
 * the creation expects (design D4; clarification Q6).
 */
import { useEffect } from "react";

import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";

import {
  rememberExpectedAccount,
  useCreateAttempt,
  type CreateAttempt,
} from "./create/create-attempt-store";
import { draftConditions, draftStepThree, type StepThreeCondition } from "./draft-conditions";
import type { TaskNewDraft } from "./draft-transitions";
import type { StepOneConditions } from "./step-one-conditions";
import { useGuidelinesState, type GuidelinesState } from "./guidelines/task-new-guidelines-store";
import { useStartupState, type StartupState } from "./startup/task-new-startup-store";
import { useDraftRestore } from "./use-draft-restore";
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
  /** The startup settings' content. */
  startup: StartupState;
  /** The startup settings' condition. */
  stepThree: StepThreeCondition;
  /** The guidelines' content. */
  guidelines: GuidelinesState;
  /** The create attempt. */
  attempt: CreateAttempt;
}

/**
 * Reads the options and the draft and evaluates steps one and three.
 * `accountId` is the signed-in account; the first one seen is the one the
 * creation expects.
 */
export function useTaskNew(accountId: string | null = null): TaskNewModel {
  const read = useTaskCreationOptions();
  const restoring = useDraftRestore(accountId);
  const draft = useTaskNewDraft();
  const startup = useStartupState();
  const guidelines = useGuidelinesState();
  const attempt = useCreateAttempt();
  const { options } = read;

  useEffect(() => {
    if (options !== null) setTaskNewOptions(options);
  }, [options]);

  useEffect(() => {
    if (accountId !== null) rememberExpectedAccount(accountId);
  }, [accountId]);

  return {
    ...read,
    // A reload being put back shows the skeleton, as the first arrival does (UXC-08).
    status: restoring && read.status === "ready" ? "loading" : read.status,
    draft,
    conditions: options === null ? null : draftConditions(draft, options),
    startup,
    stepThree: draftStepThree(draft, startup.samplingRaw),
    guidelines,
    attempt,
  };
}
