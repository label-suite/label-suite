/**
 * The conditions for leaving step one, and which messages show where
 * (task-new-basics design D7; ui-design §頁首說明與欄位下方的說明; spec 03-02
 * §什麼時候才能離開第一步; clarification Q18, Q22).
 *
 * - A blank task name or no output type only keeps 「下一步」 disabled, with no
 *   message (Q22).
 * - The data conditions (input type, no records, too few records, Input count,
 *   missing values) are reported only once at least one file has been read
 *   and none is still reading (Q18), each under its own field and, for the
 *   first one in that order, in the banner.
 * - A file with no records under the chosen source holds the step as well:
 *   the platform would refuse it (`record_source_missing`). The record source
 *   row already names it, so only the banner says what to do.
 * - Blocked files never reach this function: they are not part of the dataset.
 *
 * Message keys are `taskNew` keys; the view translates them. The input type's
 * name is the creation options' `name`, never a literal here.
 */
import type { TaskInputTypeOption } from "@/api/generated/label-suite.schemas";

import type { DatasetProfile } from "./dataset/field-profile";
import { columnsWithRole, roleOf, type FieldRoles } from "./field-role";

/** The state the conditions are computed from. */
export interface StepOneInput {
  /** The task name as typed. */
  taskName: string;
  /** The chosen output type keys. */
  outputTypeKeys: readonly string[];
  /** The chosen input type, from the creation options; null when none is chosen. */
  inputType: TaskInputTypeOption | null;
  /** How many accepted files are read, and how many are queued or reading. */
  files: { ready: number; reading: number };
  /** True when the dataset has a record source. */
  hasSource: boolean;
  /** The merged records' profile under the current source; null without one. */
  profile: DatasetProfile | null;
  /** The read files that give no records under the current source. */
  filesWithoutRecords: readonly string[];
  /** The current source's column roles. */
  roles: FieldRoles;
  /** The creation options' `limits.datasetMinRecords`. */
  minRecords: number;
}

/** A data condition that is not met, with its message key and parameters. */
export type DataCondition =
  | { kind: "inputType"; key: "conditions.inputType"; params: Record<string, never> }
  | { kind: "noRecords"; key: "conditions.noRecords"; params: Record<string, never> }
  | { kind: "tooFewRecords"; key: "conditions.tooFewRecords"; params: { count: number } }
  | { kind: "fileWithoutRecords"; key: "conditions.fileWithoutRecords"; params: { name: string } }
  | {
      kind: "inputCount";
      key: "conditions.inputCount";
      params: { name: string; count: number; current: number };
    }
  | MissingCondition;

/** An Input or Evidence column with missing values. */
export interface MissingCondition {
  kind: "missing";
  key: "conditions.missing";
  params: { role: "input" | "evidence"; column: string; count: number };
}

/** Where each data message shows below its field. */
export interface StepOneFieldMessages {
  /** Under the input type group. */
  inputType: DataCondition | null;
  /** On the last line of the record source row: no records, or too few. */
  recordSource: DataCondition | null;
  /** Right below the table. */
  inputCount: DataCondition | null;
  /** In each column's role feedback, in table order. */
  missing: MissingCondition[];
}

/** The result for the page. */
export interface StepOneConditions {
  /** True when every condition holds. */
  canProceed: boolean;
  /** At least one file is read and none is still reading: data messages may show (Q18). */
  settled: boolean;
  /** The first data condition not met, for the banner; null for none. */
  banner: DataCondition | null;
  /** The messages below each field. */
  fields: StepOneFieldMessages;
}

const NO_MESSAGES: StepOneFieldMessages = {
  inputType: null,
  recordSource: null,
  inputCount: null,
  missing: [],
};

function missingConditions(profile: DatasetProfile, roles: FieldRoles): MissingCondition[] {
  return profile.columns.flatMap((column): MissingCondition[] => {
    const role = roleOf(roles, column);
    const missing = profile.fields.get(column)?.missing ?? 0;
    if ((role !== "input" && role !== "evidence") || missing === 0) return [];
    return [
      { kind: "missing", key: "conditions.missing", params: { role, column, count: missing } },
    ];
  });
}

function sourceCondition(input: StepOneInput): DataCondition | null {
  if (!input.hasSource || input.profile === null) {
    return { kind: "noRecords", key: "conditions.noRecords", params: {} };
  }
  return input.profile.total < input.minRecords
    ? {
        kind: "tooFewRecords",
        key: "conditions.tooFewRecords",
        params: { count: input.profile.total },
      }
    : null;
}

function countCondition(input: StepOneInput, profile: DatasetProfile): DataCondition | null {
  if (input.inputType === null) return null;
  const current = columnsWithRole(profile.columns, input.roles, "input").length;
  const { name, inputFieldCount } = input.inputType;
  return current === inputFieldCount
    ? null
    : {
        kind: "inputCount",
        key: "conditions.inputCount",
        params: { name, count: inputFieldCount, current },
      };
}

/** The first file without records, unless there are no records at all. */
function fileCondition(
  { filesWithoutRecords }: StepOneInput,
  source: DataCondition | null,
): DataCondition | null {
  const [name] = filesWithoutRecords;
  if (name === undefined || source?.kind === "noRecords") return null;
  return { kind: "fileWithoutRecords", key: "conditions.fileWithoutRecords", params: { name } };
}

/** The messages for the data conditions, all of them, ignoring the Q18 gate. */
function dataMessages(input: StepOneInput): StepOneFieldMessages {
  const inputType: DataCondition | null =
    input.inputType === null
      ? { kind: "inputType", key: "conditions.inputType", params: {} }
      : null;
  const recordSource = sourceCondition(input);
  const profile = recordSource?.kind === "noRecords" ? null : input.profile;
  return {
    inputType,
    recordSource,
    inputCount: profile === null ? null : countCondition(input, profile),
    missing: profile === null ? [] : missingConditions(profile, input.roles),
  };
}

/** Evaluates the conditions and the messages to show. */
export function evaluateStepOne(input: StepOneInput): StepOneConditions {
  const settled = input.files.ready > 0 && input.files.reading === 0;
  const messages = dataMessages(input);
  const ordered = [
    messages.inputType,
    messages.recordSource,
    fileCondition(input, messages.recordSource),
    messages.inputCount,
    ...messages.missing,
  ];
  const first = ordered.find((condition) => condition !== null) ?? null;
  const canProceed =
    input.taskName.trim() !== "" && input.outputTypeKeys.length > 0 && settled && first === null;
  return {
    canProceed,
    settled,
    banner: settled ? first : null,
    fields: settled ? messages : NO_MESSAGES,
  };
}
