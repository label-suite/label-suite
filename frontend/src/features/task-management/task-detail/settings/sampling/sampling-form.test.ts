/**
 * The sampling section's pure rules (task-members-settings design D5, D14;
 * clarification Q13): only "at least 1" and the format are checked before
 * sending; the upper bound is the backend's `out_of_range`.
 */
import { describe, expect, it } from "vitest";

import { settingsData } from "../settings-fixtures.test-helper";
import {
  NO_SAMPLING_ERRORS,
  checkSamplingValues,
  samplingChanged,
  samplingErrorsFromServer,
  samplingPayload,
  samplingValuesOf,
} from "./sampling-form";

const BASE = samplingValuesOf(settingsData());

describe("samplingValuesOf", () => {
  it("reads the stored values as typed text and the switch", () => {
    expect(BASE).toEqual({ samplingValue: "12", minAnnotators: "2", isolationEnabled: true });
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

describe("samplingChanged", () => {
  it("is false for the stored values and true once any of the three differs", () => {
    expect(samplingChanged(BASE, BASE)).toBe(false);
    expect(samplingChanged(BASE, { ...BASE, samplingValue: "13" })).toBe(true);
    expect(samplingChanged(BASE, { ...BASE, minAnnotators: "3" })).toBe(true);
    expect(samplingChanged(BASE, { ...BASE, isolationEnabled: false })).toBe(true);
  });
});

describe("samplingPayload", () => {
  it("carries the confirmation only when isolation goes from on to off", () => {
    expect(samplingPayload(BASE, { ...BASE, isolationEnabled: false }, "r1")).toEqual({
      revision: "r1",
      samplingValue: 12,
      minAnnotators: 2,
      isolationEnabled: false,
      confirmIsolationOff: true,
    });
    const off = { ...BASE, isolationEnabled: false };
    expect(samplingPayload(off, { ...off, isolationEnabled: true }, "r1")).toEqual({
      revision: "r1",
      samplingValue: 12,
      minAnnotators: 2,
      isolationEnabled: true,
      confirmIsolationOff: false,
    });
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
