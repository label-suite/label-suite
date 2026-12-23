import { describe, expect, it } from "vitest";

import { summarizeRecords } from "../task-new/dataset/field-profile";
import { classificationFile } from "./classification-files";

describe("classificationFile", () => {
  it("全空與只出現幾次的欄位也要分類: lists every column with its type and first value", () => {
    const records = Array.from({ length: 50 }, (_, index) => ({
      text: `t${String(index)}`,
      blank: null,
      turns: [{ text: "hi" }],
      mixed: index === 0 ? 1 : "one",
      ...(index === 49 ? { late: true, constructor: "x" } : {}),
    }));
    const summary = summarizeRecords(records);
    if (summary === null) throw new Error("the summary does not fit");

    const file = classificationFile("a", "a.json", summary);

    expect(file.columns.map(({ name, type, first }) => [name, type, first?.raw ?? null])).toEqual([
      ["text", "string", "t0"],
      ["blank", "empty", "null"],
      ["turns", "array", '[{"text":"hi"}]'],
      ["mixed", "mixed", "1"],
      ["late", "boolean", null],
      ["constructor", "string", null],
    ]);
  });
});
