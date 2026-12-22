/**
 * The sampling section's stored values, draft and checks (task-members-settings
 * design D5, D14; ui-design §三個區塊的儲存狀態; clarification Q13). Only "at
 * least 1" and the format of the sample count are checked before sending: the
 * contract never gives the dataset's size, so the upper bound is the backend's
 * `400 out_of_range`. Pure functions: the section and the save hook call them.
 */
import type {
  TaskCreationOptionsData,
  TaskSamplingUpdate,
  TaskSettingsDetailData,
} from "@/api/generated/label-suite.schemas";

import { checkSampling } from "../../../task-new/startup/startup-rules";
import type { SaveFieldError } from "../use-task-settings";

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

/** The two fields' messages; null or false for none. */
export interface SamplingErrors {
  /** The sample count's message. */
  samplingValue: SamplingValueError | null;
  /** True when the minimum annotators is not a whole number of 2 or more. */
  minAnnotators: boolean;
}

/** No message on either field. */
export const NO_SAMPLING_ERRORS: SamplingErrors = { samplingValue: null, minAnnotators: false };

/** The two fields' ids, so a failed check can put focus on one. */
export const SAMPLING_FIELD_IDS = {
  samplingValue: "sampling-value",
  minAnnotators: "sampling-min-annotators",
  isolation: "sampling-isolation",
} as const;

/** The largest whole number the API takes (32-bit); anything above it is out of range. */
const INT32_LIMIT = 2_147_483_648;
const WHOLE_NUMBER = /^\d+$/;
const MIN_ANNOTATORS = 2;

/** The stored values an edit starts from. */
export function samplingValuesOf(detail: TaskSettingsDetailData): SamplingValues {
  return {
    samplingValue: String(detail.sampling.samplingValue),
    minAnnotators: String(detail.sampling.minAnnotators),
    isolationEnabled: detail.sampling.isolationEnabled,
    thresholds: Object.fromEntries(
      detail.sampling.agreementThresholds.map(({ outputType, targetThreshold }) => [
        outputType,
        targetThreshold === null ? "" : String(targetThreshold),
      ]),
    ),
  };
}

/**
 * The task's output types that take a target threshold, in the task's order:
 * those whose options carry a registered default (Hard Rule 5).
 */
export function fillableTypes(
  detail: TaskSettingsDetailData,
  options: TaskCreationOptionsData,
): string[] {
  const types = options.categories.flatMap((category) => category.outputTypes);
  return detail.outputTypes.filter((key) => {
    const metric = types.find((type) => type.key === key)?.agreementMetric ?? null;
    return metric !== null && metric.defaultThreshold !== null;
  });
}

function minAnnotatorsWrong(raw: string): boolean {
  if (!WHOLE_NUMBER.test(raw)) return true;
  const value = Number(raw);
  return value < MIN_ANNOTATORS || value >= INT32_LIMIT;
}

/** True when the stored settings say the sample count was reset to its default. */
export function samplingWasReset(detail: TaskSettingsDetailData): boolean {
  return detail.resetSettings.includes("samplingValue");
}

/** The screen's own checks, made when 「儲存」 is pressed. */
export function checkSamplingValues(draft: SamplingValues): SamplingErrors {
  const sampling = checkSampling(draft.samplingValue.trim(), INT32_LIMIT);
  const samplingValue: SamplingValueError | null =
    sampling === "ok" ? null : sampling === "notLess" ? "outOfRange" : "invalid";
  return { samplingValue, minAnnotators: minAnnotatorsWrong(draft.minAnnotators.trim()) };
}

/** True when any field has a message. */
export function hasSamplingErrors(errors: SamplingErrors): boolean {
  return errors.samplingValue !== null || errors.minAnnotators;
}

/**
 * The save's body; turning isolation off carries the confirmation the screen
 * asked for (spec task-settings 「在抽樣設定關掉資料隔離先在畫面上確認」). The
 * thresholds replace the whole stored set, so every filled one of `fillable` is
 * listed, in that order; an unfilled output type is left out, never `null`.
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
    agreementThresholds: fillable.flatMap((outputType) => {
      const text = (draft.thresholds[outputType] ?? "").trim();
      return text === "" ? [] : [{ outputType, targetThreshold: Number(text) }];
    }),
  };
}

/** A `400`'s items as the two fields' messages; null when none names either field. */
export function samplingErrorsFromServer(errors: readonly SaveFieldError[]): SamplingErrors | null {
  const samplingValue = errors.some(
    (item) => item.field === "samplingValue" && item.code === "out_of_range",
  );
  const minAnnotators = errors.some(
    (item) => item.field === "minAnnotators" && item.code === "below_minimum",
  );
  if (!samplingValue && !minAnnotators) return null;
  return { samplingValue: samplingValue ? "outOfRange" : null, minAnnotators };
}
