/**
 * The sampling section's pure rules (task-members-settings design D5, D14;
 * clarification Q13): only "at least 1" and the format are checked before
 * sending; the upper bound is the backend's `out_of_range`.
 */
import { describe, expect, it } from "vitest";

import { OPTIONS_ZH } from "../../../task-new/task-new-fixtures.test-helper";
import { settingsData, thresholdsData } from "../settings-fixtures.test-helper";
import { agreementRows, fillableTypes } from "./agreement-rows";
import {
  NO_SAMPLING_ERRORS,
  checkSamplingValues,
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

  it("starts from the stored sample count, not the latest round's", () => {
    const base = settingsData();
    const detail = { ...base, sampling: { ...base.sampling, latestRoundItemCount: 20 } };

    expect(samplingValuesOf(detail).samplingValue).toBe("12");
  });

  it("leaves out a stored target that has no threshold in force", () => {
    expect(
      samplingValuesOf(withTargets({ sequence_tagging: 0.7 })).thresholds.sequence_tagging,
    ).toBe("");
  });

  it("keeps every stored target threshold by its output type", () => {
    expect(samplingValuesOf(withTargets({ entity_recognition: 0.755 })).thresholds).toEqual({
      entity_recognition: "0.755",
      sequence_tagging: "",
      relation_identification: "",
    });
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
    expect(checkSamplingValues({ ...BASE, samplingValue: raw }, []).samplingValue).toBe(expected);
  });

  it.each([
    ["", true],
    ["0", true],
    ["-1", true],
    ["1.5", true],
    ["2.0", true],
    ["x", true],
    ["1", false],
    [" 1 ", false],
    ["2", false],
    ["30", false],
  ] as const)("judges the minimum annotators %j as below the floor: %j", (raw, expected) => {
    expect(checkSamplingValues({ ...BASE, minAnnotators: raw }, []).minAnnotators).toBe(expected);
  });

  it("finds nothing wrong with the stored values", () => {
    expect(checkSamplingValues(BASE, [])).toEqual(NO_SAMPLING_ERRORS);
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
    const fillable = fillableTypes(agreementRows(detail, OPTIONS_ZH));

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

  it("writes a very small stored threshold as a plain decimal and sends it back equal", () => {
    const detail = withTargets({ entity_recognition: 1e-7 });
    const base = samplingValuesOf(detail);

    expect(base.thresholds.entity_recognition).toBe("0.0000001");
    expect(samplingPayload(base, base, "r1", ["entity_recognition"]).agreementThresholds).toEqual([
      { outputType: "entity_recognition", targetThreshold: 1e-7 },
    ]);
  });

  it("sends what was typed without the spaces around it and leaves a cleared field out", () => {
    const draft = {
      ...BASE,
      thresholds: { entity_recognition: " .5 ", relation_identification: "  " },
    };

    expect(
      samplingPayload(BASE, draft, "r1", ["entity_recognition", "relation_identification"])
        .agreementThresholds,
    ).toEqual([{ outputType: "entity_recognition", targetThreshold: 0.5 }]);
  });

  it("sends a target in force without a field back as it was, whatever the draft holds", () => {
    const base = { ...BASE, thresholds: { sequence_tagging: "0.7" } };

    expect(
      samplingPayload(base, { ...base, thresholds: { sequence_tagging: "x" } }, "r1", [])
        .agreementThresholds,
    ).toEqual([{ outputType: "sequence_tagging", targetThreshold: 0.7 }]);
  });
});

describe("checkSamplingValues on the target thresholds", () => {
  const FILLABLE = ["entity_recognition", "relation_identification"];
  const wrongWith = (text: string) =>
    checkSamplingValues({ ...BASE, thresholds: { entity_recognition: text } }, FILLABLE).thresholds;

  it.each(["", "   ", "0", "1", "0.755", ".5", "1.", " 0.5 ", "1.0", "0.0000001"])(
    "accepts %j",
    (text) => {
      expect(wrongWith(text)).toEqual([]);
    },
  );

  it.each([
    "-0.5",
    "-0",
    "+0.5",
    "1e-1",
    "0.8.1",
    ".",
    "0,5",
    "0 .5",
    "abc",
    "1.5",
    "1.0001",
    "NaN",
    "Infinity",
    "0x1",
  ])("refuses %j", (text) => {
    expect(wrongWith(text)).toEqual(["entity_recognition"]);
  });

  it("finds every wrong field at once, the thresholds in the given order", () => {
    expect(
      checkSamplingValues(
        {
          ...BASE,
          samplingValue: "0",
          minAnnotators: "0",
          thresholds: { relation_identification: "2", entity_recognition: "1.5" },
        },
        FILLABLE,
      ),
    ).toEqual({ samplingValue: "invalid", minAnnotators: true, thresholds: FILLABLE });
  });

  it("does not judge an old value of an output type that takes no threshold", () => {
    expect(
      checkSamplingValues({ ...BASE, thresholds: { sequence_tagging: "9" } }, FILLABLE),
    ).toEqual(NO_SAMPLING_ERRORS);
  });
});

describe("samplingErrorsFromServer", () => {
  const out = (index: number) => ({
    field: `agreementThresholds.${String(index)}.targetThreshold`,
    code: "threshold_out_of_range",
  });

  it("maps out_of_range and below_minimum to their fields", () => {
    expect(
      samplingErrorsFromServer(
        [
          { field: "samplingValue", code: "out_of_range" },
          { field: "minAnnotators", code: "below_minimum" },
        ],
        [],
      ),
    ).toEqual({
      errors: { samplingValue: "outOfRange", minAnnotators: true, thresholds: [] },
      placedAll: true,
    });
  });

  it("maps an index through the list that was sent: 0 is the second type when the first was blank", () => {
    const sent = [{ outputType: "relation_identification", targetThreshold: 0.6 }];

    expect(samplingErrorsFromServer([out(0)], sent)).toEqual({
      errors: { ...NO_SAMPLING_ERRORS, thresholds: ["relation_identification"] },
      placedAll: true,
    });
  });

  it("keeps the order of the list that was sent", () => {
    const sent = [
      { outputType: "a", targetThreshold: 0.1 },
      { outputType: "b", targetThreshold: 0.2 },
    ];

    expect(samplingErrorsFromServer([out(1), out(0)], sent).errors.thresholds).toEqual(["a", "b"]);
  });

  it.each([
    { field: "agreementThresholds.0.outputType", code: "threshold_not_allowed" },
    { field: "agreementThresholds.0.outputType", code: "duplicate" },
    { field: "agreementThresholds.9.targetThreshold", code: "threshold_out_of_range" },
    { field: "other", code: "x" },
  ])("places $code of $field under no field", (item) => {
    const sent = [{ outputType: "a", targetThreshold: 0.1 }];

    expect(samplingErrorsFromServer([item], sent)).toEqual({
      errors: NO_SAMPLING_ERRORS,
      placedAll: false,
    });
  });
});
