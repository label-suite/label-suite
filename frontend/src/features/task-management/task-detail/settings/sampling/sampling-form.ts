/**
 * The sampling section's stored values, draft and checks (task-members-settings
 * design D5, D14; ui-design §三個區塊的儲存狀態; clarification Q13). Only "at
 * least 1" and the format of the sample count are checked before sending: the
 * contract never gives the dataset's size, so the upper bound is the backend's
 * `400 out_of_range`. The target thresholds are kept by output type as typed
 * and become a list only when sent (iaa-metric-registry design D5). Pure
 * functions: the section and the save hook call them.
 */
import type {
  TaskAgreementThresholdEntry,
  TaskSamplingUpdate,
  TaskSettingsDetailData,
} from "@/api/generated/label-suite.schemas";

import { checkSampling } from "../../../task-new/startup/startup-rules";
import type { SaveFieldError } from "../use-task-settings";
import { thresholdText } from "./agreement-rows";

/** The sampling section's editable values, the numbers as typed. */
export interface SamplingValues {
  /** Records sampled per round, as typed. */
  samplingValue: string;
  /** The fewest annotators per record, as typed. */
  minAnnotators: string;
  /** Whether data isolation is on. */
  isolationEnabled: boolean;
  /** Each output type's target threshold as typed; an empty text is not filled in. */
  thresholds: Readonly<Record<string, string>>;
}

/** What is wrong with the sample count: its format or floor, or the platform's range. */
export type SamplingValueError = "invalid" | "outOfRange";

/** Every field's message; null, false or an empty list for none. */
export interface SamplingErrors {
  /** The sample count's message. */
  samplingValue: SamplingValueError | null;
  /** True when the minimum annotators is not a whole number of 1 or more. */
  minAnnotators: boolean;
  /** The output types whose target threshold is not a number from 0 to 1, in order. */
  thresholds: readonly string[];
}

/** No message on any field. */
export const NO_SAMPLING_ERRORS: SamplingErrors = {
  samplingValue: null,
  minAnnotators: false,
  thresholds: [],
};

/** The fixed fields' ids, so a failed check can put focus on one. */
export const SAMPLING_FIELD_IDS = {
  samplingValue: "sampling-value",
  minAnnotators: "sampling-min-annotators",
  isolation: "sampling-isolation",
} as const;

/** The largest whole number the API takes (32-bit); anything above it is out of range. */
const INT32_LIMIT = 2_147_483_648;
const WHOLE_NUMBER = /^\d+$/;
const MIN_ANNOTATORS = 1;
/** Digits with at most one point and at least one digit: no sign, no exponent (design D5). */
const PLAIN_DECIMAL = /^(\d+(\.\d*)?|\.\d+)$/;

/** The id of an output type's target threshold field. */
export function thresholdFieldId(outputType: string): string {
  return `sampling-threshold-${outputType}`;
}

/**
 * The stored values an edit starts from. A target counts only while the settings
 * give its output type a threshold in force: `effectiveThreshold` is null when
 * the platform has no default for it now, and it would refuse the target. The
 * options cannot tell, because they may be older than the settings.
 */
export function samplingValuesOf(detail: TaskSettingsDetailData): SamplingValues {
  return {
    samplingValue: String(detail.sampling.samplingValue),
    minAnnotators: String(detail.sampling.minAnnotators),
    isolationEnabled: detail.sampling.isolationEnabled,
    thresholds: Object.fromEntries(
      detail.sampling.agreementThresholds.map(
        ({ outputType, targetThreshold, effectiveThreshold }) => [
          outputType,
          targetThreshold === null || effectiveThreshold === null
            ? ""
            : thresholdText(targetThreshold),
        ],
      ),
    ),
  };
}

function minAnnotatorsWrong(raw: string): boolean {
  if (!WHOLE_NUMBER.test(raw)) return true;
  const value = Number(raw);
  return value < MIN_ANNOTATORS || value >= INT32_LIMIT;
}

/** True when the minimum as typed is 1, so the task may have a single annotator. */
export function isSingleAnnotator(raw: string): boolean {
  const text = raw.trim();
  return WHOLE_NUMBER.test(text) && Number(text) === 1;
}

/** True when the stored settings say the sample count was reset to its default. */
export function samplingWasReset(detail: TaskSettingsDetailData): boolean {
  return detail.resetSettings.includes("samplingValue");
}

/** An empty threshold is not filled in; anything else must be a number from 0 to 1. */
function thresholdWrong(raw: string): boolean {
  const text = raw.trim();
  return text !== "" && (!PLAIN_DECIMAL.test(text) || Number(text) > 1);
}

/**
 * The screen's own checks, made when 「儲存」 is pressed: all fields at once, the
 * thresholds of `fillable` only and in its order.
 */
export function checkSamplingValues(
  draft: SamplingValues,
  fillable: readonly string[],
): SamplingErrors {
  const sampling = checkSampling(draft.samplingValue.trim(), INT32_LIMIT);
  const samplingValue: SamplingValueError | null =
    sampling === "ok" ? null : sampling === "notLess" ? "outOfRange" : "invalid";
  return {
    samplingValue,
    minAnnotators: minAnnotatorsWrong(draft.minAnnotators.trim()),
    thresholds: fillable.filter((outputType) => thresholdWrong(draft.thresholds[outputType] ?? "")),
  };
}

/** True when any field has a message. */
export function hasSamplingErrors(errors: SamplingErrors): boolean {
  return errors.samplingValue !== null || errors.minAnnotators || errors.thresholds.length > 0;
}

/**
 * The save's body; turning isolation off carries the confirmation the screen
 * asked for (spec task-settings 「在抽樣設定關掉資料隔離先在畫面上確認」). The
 * thresholds replace the whole stored set, so the list starts from every target
 * of `base` (those in force, {@link samplingValuesOf}) and only a field of
 * `fillable` can change one. `fillable` comes from the options, which may be
 * older than the settings, so a target without a field goes back as it was. An
 * unfilled output type is left out, never `null`.
 */
export function samplingPayload(
  base: SamplingValues,
  draft: SamplingValues,
  revision: string,
  fillable: readonly string[],
): TaskSamplingUpdate {
  return {
    revision,
    samplingValue: Number(draft.samplingValue.trim()),
    minAnnotators: Number(draft.minAnnotators.trim()),
    isolationEnabled: draft.isolationEnabled,
    confirmIsolationOff: base.isolationEnabled && !draft.isolationEnabled,
    agreementThresholds: Object.keys({ ...base.thresholds, ...draft.thresholds }).flatMap(
      (outputType) => {
        const { thresholds } = fillable.includes(outputType) ? draft : base;
        const text = (thresholds[outputType] ?? "").trim();
        return text === "" ? [] : [{ outputType, targetThreshold: Number(text) }];
      },
    ),
  };
}

/** A `400`'s items as the fields' messages. */
export interface ServerSamplingErrors {
  /** The messages that belong to a field. */
  errors: SamplingErrors;
  /** False when an item names no field of this screen, or refuses the output type itself. */
  placedAll: boolean;
}

/**
 * Sorts a `400`'s items under their fields. A threshold's index counts `sent`,
 * the list the save carried, not the task's output types (api-contract
 * §updateTaskSampling), so a blank first type does not shift the message.
 */
export function samplingErrorsFromServer(
  items: readonly SaveFieldError[],
  sent: readonly TaskAgreementThresholdEntry[],
): ServerSamplingErrors {
  const has = (field: string, code: string) =>
    items.some((item) => item.field === field && item.code === code);
  const thresholds = sent.flatMap(({ outputType }, index) =>
    has(`agreementThresholds.${String(index)}.targetThreshold`, "threshold_out_of_range")
      ? [outputType]
      : [],
  );
  const samplingValue = has("samplingValue", "out_of_range");
  const minAnnotators = has("minAnnotators", "below_minimum");
  const placed = thresholds.length + Number(samplingValue) + Number(minAnnotators);
  return {
    errors: { samplingValue: samplingValue ? "outOfRange" : null, minAnnotators, thresholds },
    placedAll: placed === items.length,
  };
}
