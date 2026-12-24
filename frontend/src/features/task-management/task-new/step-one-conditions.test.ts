/**
 * The six conditions for leaving step one and the order of their messages
 * (task-new-basics design D7; ui-design §頁首說明與欄位下方的說明; spec
 * 03-02 §什麼時候才能離開第一步; Q18, Q22).
 */
import { describe, expect, it } from "vitest";

import type { TaskInputTypeOption } from "@/api/generated/label-suite.schemas";

import { profileFields } from "./dataset/field-profile";
import type { DatasetRecord } from "./dataset/record-source";
import type { FieldRole } from "./field-role";
import { evaluateStepOne, type StepOneInput } from "./step-one-conditions";

const SINGLE: TaskInputTypeOption = {
  key: "one_x",
  name: "單一甲",
  inputFieldCount: 1,
  itemNameFallbacks: null,
};
const PAIR: TaskInputTypeOption = {
  key: "two_x",
  name: "成對乙",
  inputFieldCount: 2,
  itemNameFallbacks: ["甲", "乙"],
};

function recordsOf(count: number, extra: (index: number) => DatasetRecord = () => ({})) {
  return Array.from({ length: count }, (_, index) => ({
    id: index + 1,
    text: `t${String(index)}`,
    ...extra(index),
  }));
}

/** A step one where all six conditions hold; each test breaks one. */
function ready(overrides: Partial<StepOneInput> = {}): StepOneInput {
  const records = recordsOf(3);
  return {
    taskName: "情感分類",
    outputTypeKeys: ["out_a"],
    inputType: SINGLE,
    files: { ready: 1, reading: 0 },
    hasSource: true,
    profile: profileFields(records),
    roles: new Map<string, FieldRole>([["text", "input"]]),
    minRecords: 2,
    filesWithoutRecords: [],
    ...overrides,
  };
}

describe("evaluateStepOne", () => {
  it("lets the user leave when all six conditions hold, with no message", () => {
    const result = evaluateStepOne(ready());

    expect(result.canProceed).toBe(true);
    expect(result.banner).toBeNull();
    expect(result.fields).toEqual({
      inputType: null,
      recordSource: null,
      inputCount: null,
      missing: [],
    });
  });

  it.each<[string, Partial<StepOneInput>]>([
    ["the task name is blank", { taskName: "   " }],
    ["no output type is chosen", { outputTypeKeys: [] }],
    ["no input type is chosen", { inputType: null }],
    ["no file is uploaded", { files: { ready: 0, reading: 0 }, hasSource: false, profile: null }],
    ["a file is still reading", { files: { ready: 1, reading: 1 } }],
    ["there are fewer than 2 records", { profile: profileFields(recordsOf(1)) }],
    ["a file has no records under the source", { filesWithoutRecords: ["b.json"] }],
    ["the input count is wrong", { inputType: PAIR }],
    [
      "an Input column has missing values",
      { profile: profileFields(recordsOf(3, (i) => (i === 1 ? { text: "" } : {}))) },
    ],
  ])("blocks leaving when %s", (_label, overrides) => {
    expect(evaluateStepOne(ready(overrides)).canProceed).toBe(false);
  });

  it("[03-02-S06][03-02-S07] shows no message for a blank name or no output type", () => {
    const result = evaluateStepOne(ready({ taskName: "", outputTypeKeys: [] }));

    expect(result.canProceed).toBe(false);
    expect(result.banner).toBeNull();
    expect(result.fields.inputType).toBeNull();
  });

  it("names the first file without records in the banner, after the dataset's own conditions", () => {
    const files = { filesWithoutRecords: ["b.json", "c.json"] };

    expect(evaluateStepOne(ready(files)).banner).toEqual({
      kind: "fileWithoutRecords",
      key: "conditions.fileWithoutRecords",
      params: { name: "b.json" },
    });
    expect(evaluateStepOne(ready({ ...files, profile: null })).banner?.kind).toBe("noRecords");
    expect(evaluateStepOne(ready({ ...files, inputType: PAIR })).banner?.kind).toBe(
      "fileWithoutRecords",
    );
  });

  it("[03-02-S179] asks for an input type under the group and in the banner", () => {
    const result = evaluateStepOne(ready({ inputType: null }));

    expect(result.banner).toEqual({ kind: "inputType", key: "conditions.inputType", params: {} });
    expect(result.fields.inputType).toEqual(result.banner);
  });

  it("[03-02-S180] reports too few records in the source row and the banner", () => {
    const result = evaluateStepOne(ready({ profile: profileFields(recordsOf(1)) }));

    expect(result.banner).toEqual({
      kind: "tooFewRecords",
      key: "conditions.tooFewRecords",
      params: { count: 1 },
    });
    expect(result.fields.recordSource).toEqual(result.banner);
  });

  it("[03-02-S24] names the input type from the options when one field is needed but two are set", () => {
    const records = recordsOf(3, () => ({ body: "b" }));
    const result = evaluateStepOne(
      ready({
        profile: profileFields(records),
        roles: new Map<string, FieldRole>([
          ["text", "input"],
          ["body", "input"],
        ]),
      }),
    );

    expect(result.banner).toEqual({
      kind: "inputCount",
      key: "conditions.inputCount",
      params: { name: "單一甲", count: 1, current: 2 },
    });
    expect(result.fields.inputCount).toEqual(result.banner);
  });

  it("[03-02-S25] asks for two Input fields when the input type takes two", () => {
    const result = evaluateStepOne(ready({ inputType: PAIR }));

    expect(result.banner?.params).toEqual({ name: "成對乙", count: 2, current: 1 });
  });

  it("reports a missing-value column in the banner and on the column", () => {
    const records = recordsOf(4, (i) => (i < 2 ? { text: null } : {}));
    const result = evaluateStepOne(ready({ profile: profileFields(records) }));

    expect(result.banner).toEqual({
      kind: "missing",
      key: "conditions.missing",
      params: { role: "input", column: "text", count: 2 },
    });
    expect(result.fields.missing).toEqual([result.banner]);
  });

  it("orders the banner: input type, no records, too few, count, first missing column", () => {
    const records = recordsOf(1, () => ({ a: "", b: "" }));
    const roles = new Map<string, FieldRole>([
      ["b", "evidence"],
      ["a", "input"],
      ["text", "input"],
    ]);
    const base = ready({ profile: profileFields(records), roles });

    expect(evaluateStepOne({ ...base, inputType: null }).banner?.kind).toBe("inputType");
    expect(evaluateStepOne({ ...base, hasSource: false }).banner?.kind).toBe("noRecords");
    expect(evaluateStepOne(base).banner?.kind).toBe("tooFewRecords");
    const enough = profileFields(recordsOf(2, () => ({ a: "", b: "" })));
    expect(evaluateStepOne({ ...base, profile: enough }).banner?.kind).toBe("inputCount");
    const twoInputs = { ...base, profile: enough, inputType: PAIR };
    expect(evaluateStepOne(twoInputs).banner?.params).toEqual({
      role: "input",
      column: "a",
      count: 2,
    });
    expect(evaluateStepOne(twoInputs).fields.missing.map((m) => m.params.column)).toEqual([
      "a",
      "b",
    ]);
  });

  it("reports no records found in the source row, and no table messages", () => {
    const result = evaluateStepOne(ready({ hasSource: false, profile: null }));

    expect(result.banner?.kind).toBe("noRecords");
    expect(result.fields.recordSource?.kind).toBe("noRecords");
    expect(result.fields.inputCount).toBeNull();
  });

  it("does not block on missing values of an Output column", () => {
    const records = recordsOf(3, (i) => (i === 0 ? { label: "x" } : {}));
    const roles = new Map<string, FieldRole>([
      ["text", "input"],
      ["label", "output"],
    ]);

    expect(evaluateStepOne(ready({ profile: profileFields(records), roles })).canProceed).toBe(
      true,
    );
  });

  it("says nothing while a file is reading, nor before any file is read", () => {
    const reading = evaluateStepOne(ready({ inputType: null, files: { ready: 1, reading: 1 } }));
    const none = evaluateStepOne(
      ready({ inputType: null, files: { ready: 0, reading: 0 }, hasSource: false, profile: null }),
    );

    for (const result of [reading, none]) {
      expect(result.banner).toBeNull();
      expect(result.fields).toEqual({
        inputType: null,
        recordSource: null,
        inputCount: null,
        missing: [],
      });
    }
  });

  it("被擋下的檔案不進頁首: blocked files are not part of the input at all", () => {
    const result = evaluateStepOne(ready());

    expect(result.banner).toBeNull();
    expect(Object.keys(ready())).not.toContain("blockedNotes");
  });
});
