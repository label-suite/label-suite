/**
 * The sampling section's pure rules (task-members-settings design D5, D14;
 * clarification Q13): only "at least 1" and the format are checked before
 * sending; the upper bound is the backend's `out_of_range`.
 */
import { describe, expect, it } from "vitest";

import { OPTIONS_ZH } from "../../../task-new/task-new-fixtures.test-helper";
import { settingsData, thresholdsData } from "../settings-fixtures.test-helper";
import {
  NO_SAMPLING_ERRORS,
  checkSamplingValues,
  fillableTypes,
  samplingErrorsFromServer,
  samplingPayload,
  samplingValuesOf,
} from "./sampling-form";

const BASE = samplingValuesOf(settingsData());

/** A task with a calibrated, an uncalibrated and another calibrated output type. */
const TYPES = ["entity_recognition", "sequence_tagging", "relation_identification"];

/** That task's settings with `targets` stored. */
function withTargets(targets: Record<string, number>) {
  const base = settingsData({ outputTypes: TYPES });
  return {
    ...base,
    sampling: { ...base.sampling, agreementThresholds: thresholdsData(TYPES, targets) },
  };
}

describe("samplingValuesOf", () => {
  it("reads the stored values as typed text and the switch", () => {
    expect(BASE).toEqual({
      samplingValue: "12",
      minAnnotators: "2",
      isolationEnabled: true,
      thresholds: { single_label: "", free_text: "" },
    });
  });

  it("keeps every stored target threshold by its output type", () => {
    expect(samplingValuesOf(withTargets({ entity_recognition: 0.755 })).thresholds).toEqual({
      entity_recognition: "0.755",
      sequence_tagging: "",
      relation_identification: "",
    });
  });
});

describe("fillableTypes", () => {
  it("lists the task's output types with a registered default, in the task's order", () => {
    expect(fillableTypes(withTargets({}), OPTIONS_ZH)).toEqual([
      "entity_recognition",
      "relation_identification",
    ]);
  });
});

describe("checkSamplingValues", () => {
  it.each([
    ["", "invalid"],
    ["abc", "invalid"],
    ["2.5", "invalid"],
    ["1e2", "invalid"],
    ["-3", "invalid"],
    ["0", "invalid"],
    ["1", null],
    ["9999", null],
    ["2147483648", "outOfRange"],
  ] as const)("judges the sample count %j as %j without an upper bound", (raw, expected) => {
    expect(checkSamplingValues({ ...BASE, samplingValue: raw }).samplingValue).toBe(expected);
  });

  it.each([
    ["", true],
    ["1", true],
    ["2.0", true],
    ["x", true],
    ["2", false],
    ["30", false],
  ] as const)("judges the minimum annotators %j as below the floor: %j", (raw, expected) => {
    expect(checkSamplingValues({ ...BASE, minAnnotators: raw }).minAnnotators).toBe(expected);
  });

  it("finds nothing wrong with the stored values", () => {
    expect(checkSamplingValues(BASE)).toEqual(NO_SAMPLING_ERRORS);
  });
});

describe("samplingPayload", () => {
  it("carries the confirmation only when isolation goes from on to off", () => {
    expect(samplingPayload(BASE, { ...BASE, isolationEnabled: false }, "r1", [])).toEqual({
      revision: "r1",
      samplingValue: 12,
      minAnnotators: 2,
      isolationEnabled: false,
      confirmIsolationOff: true,
      agreementThresholds: [],
    });
    const off = { ...BASE, isolationEnabled: false };
    expect(samplingPayload(off, { ...off, isolationEnabled: true }, "r1", [])).toEqual({
      revision: "r1",
      samplingValue: 12,
      minAnnotators: 2,
      isolationEnabled: true,
      confirmIsolationOff: false,
      agreementThresholds: [],
    });
  });

  it("sends the stored thresholds back unchanged and in order, leaving blank types out", () => {
    const detail = withTargets({ relation_identification: 0.0000001, entity_recognition: 0 });
    const base = samplingValuesOf(detail);
    const fillable = fillableTypes(detail, OPTIONS_ZH);

    expect(
      samplingPayload(base, { ...base, samplingValue: "20" }, "r1", fillable).agreementThresholds,
    ).toEqual([
      { outputType: "entity_recognition", targetThreshold: 0 },
      { outputType: "relation_identification", targetThreshold: 0.0000001 },
    ]);
    const one = samplingValuesOf(withTargets({ relation_identification: 0.6 }));
    expect(samplingPayload(one, one, "r1", fillable).agreementThresholds).toEqual([
      { outputType: "relation_identification", targetThreshold: 0.6 },
    ]);
  });

  it("does not send an old threshold of an output type without a default", () => {
    const detail = withTargets({ sequence_tagging: 0.7 });
    const base = samplingValuesOf(detail);

    expect(
      samplingPayload(base, base, "r1", fillableTypes(detail, OPTIONS_ZH)).agreementThresholds,
    ).toEqual([]);
  });
});

describe("samplingErrorsFromServer", () => {
  it("maps out_of_range and below_minimum to their fields and ignores the rest", () => {
    expect(
      samplingErrorsFromServer([
        { field: "samplingValue", code: "out_of_range" },
        { field: "minAnnotators", code: "below_minimum" },
      ]),
    ).toEqual({ samplingValue: "outOfRange", minAnnotators: true });
    expect(samplingErrorsFromServer([{ field: "other", code: "x" }])).toBeNull();
  });
});
