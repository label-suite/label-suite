/**
 * The three conditions for leaving step two (design D5; spec task-creation
 * 「離開第二步的三個條件」): every chosen output type passes the checker, the
 * settings content has no error, and the settings content editor has no
 * unsaved change. The editor is #761's; until then callers pass
 * `{ hasError: false, hasUnsaved: false }` (Q2).
 */
import type { SettingsProblem } from "./validate-label-config";

/** The settings content editor's state (#761). */
export interface SettingsEditorState {
  /** The content does not parse or does not pass. */
  hasError: boolean;
  /** The content has a change not saved yet. */
  hasUnsaved: boolean;
}

/** No settings content editor this time (Q2). */
export const NO_SETTINGS_EDITOR: SettingsEditorState = { hasError: false, hasUnsaved: false };

/** Whether step two may be left, and the first problem to show. */
export interface StepTwoConditions {
  /** 「下一步」 may be pressed. */
  canProceed: boolean;
  /** The first checker problem, shown below the panels; null when there is none. */
  problem: SettingsProblem | null;
}

/** Step two's leave conditions. It only reads; nothing is rewritten. */
export function stepTwoConditions(
  problems: readonly SettingsProblem[],
  editor: SettingsEditorState,
): StepTwoConditions {
  const [problem = null] = problems;
  return {
    canProceed: problem === null && !editor.hasError && !editor.hasUnsaved,
    problem,
  };
}
