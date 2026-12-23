/**
 * Step two's leave conditions (design D4; clarification Q1, Q25; spec
 * task-creation 「第二步的下一步由三個條件決定」). 「下一步」 can be pressed
 * only when none of these holds, and the first reason found is the one shown,
 * in this fixed order:
 *
 * 1. the dataset prefill is still reading: only that is shown (Q25);
 * 2. a problem of the whole config (`validateTaskConfig`), panel by panel and
 *    field by field;
 * 3. a prefill data problem, by row (settings problems come first, Q1);
 * 4. the settings editor is unsaved or has an error: 「請先儲存 Code 內容」
 *    (S76); the editor's own error row says why.
 *
 * A prefill that could not be read, or was cancelled, is no reason (Q25). It
 * only reads; nothing is rewritten.
 */
import type { PrefillErrorCode } from "../dataset/prefill-scan";
import type { ConfigEditorStatus } from "./config-editor";
import {
  settingsProblemCodes,
  type SettingsProblem,
  type SettingsProblemCode,
} from "./validate-label-config";
import type { ConfigProblem } from "./validate-task-config";

/** A data problem the prefill found, shown as 「第 {列} 列「{欄名}」：…」. */
export type DataProblem =
  | {
      kind: "data_error";
      /** The row, from 1 across files. */
      row: number;
      /** The output column. */
      column: string;
      /** What is wrong. */
      code: PrefillErrorCode;
      /** The output type it blocks. */
      outputType: string;
    }
  | {
      kind: "too_many_selected";
      /** The first row selecting more than the limit. */
      row: number;
      /** The output column. */
      column: string;
      /** How many that row selects. */
      count: number;
      /** The limit, 「最多可選數量」. */
      max: number;
      /** The output type it blocks. */
      outputType: string;
    };

/** What step two's leave conditions read. */
export interface StepTwoInputs {
  /** The dataset prefill is still reading. */
  prefillReading: boolean;
  /** The whole config's problems, from `validateTaskConfig`. */
  configProblems: readonly ConfigProblem[];
  /** The prefill's data problems, by row. */
  dataProblems: readonly DataProblem[];
  /** The settings editor's status. */
  editorStatus: ConfigEditorStatus;
}

/** Why 「下一步」 cannot be pressed. */
export type StepTwoReason =
  | { kind: "prefill_reading" }
  | { kind: "settings"; problem: SettingsProblem }
  | { kind: "config"; problem: ConfigProblem }
  | { kind: "data"; problem: DataProblem }
  | { kind: "editor_unsaved" };

/** Whether step two may be left, and the first reason to show. */
export interface StepTwoConditions {
  /** 「下一步」 may be pressed. */
  canProceed: boolean;
  /** The first reason; null when there is none. */
  reason: StepTwoReason | null;
  /** The first reason when it is a settings fragment's problem, for its panel's title to point at. */
  problem: SettingsProblem | null;
  /** Every settings problem, for the fields' own messages; none while the prefill reads. */
  problems: readonly SettingsProblem[];
}

function isSettingsCode(code: string): code is SettingsProblemCode {
  return settingsProblemCodes.some((known) => known === code);
}

/** A problem inside an output's `config`, as its fragment problem; null otherwise. */
function fragmentProblem(problem: ConfigProblem): SettingsProblem | null {
  const [outputs, , config, ...path] = problem.path;
  if (outputs !== "outputs" || config !== "config" || problem.outputType === null) return null;
  if (!isSettingsCode(problem.code)) return null;
  return { outputType: problem.outputType, path, code: problem.code };
}

function firstReason(inputs: StepTwoInputs): StepTwoReason | null {
  if (inputs.prefillReading) return { kind: "prefill_reading" };
  const [config] = inputs.configProblems;
  if (config !== undefined) {
    const fragment = fragmentProblem(config);
    return fragment === null
      ? { kind: "config", problem: config }
      : { kind: "settings", problem: fragment };
  }
  const [data] = inputs.dataProblems;
  if (data !== undefined) return { kind: "data", problem: data };
  return inputs.editorStatus === "synced" ? null : { kind: "editor_unsaved" };
}

/** Step two's leave conditions. */
export function stepTwoConditions(inputs: StepTwoInputs): StepTwoConditions {
  const reason = firstReason(inputs);
  return {
    canProceed: reason === null,
    reason,
    problem: reason?.kind === "settings" ? reason.problem : null,
    problems: inputs.prefillReading
      ? []
      : inputs.configProblems.flatMap((problem) => fragmentProblem(problem) ?? []),
  };
}
