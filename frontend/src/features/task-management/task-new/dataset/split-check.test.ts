/**
 * The check of the column chosen as the data split (spec dataset-classification
 * 「資料切分每個檔案最多一欄而且值要合法」): every record, letter by letter.
 */
import { describe, expect, it } from "vitest";

import { checkSplitText } from "./split-check";

/** A file whose records are `values` under `split`. */
function fileOf(values: readonly unknown[]): string {
  return JSON.stringify(values.map((split, id) => ({ id, split })));
}

describe("checkSplitText", () => {
  it("accepts the six spellings, and says whether one record is a test", () => {
    expect(
      checkSplitText(fileOf(["訓練", "驗證", "train", "validation"]), {
        source: [],
        column: "split",
      }),
    ).toEqual({ invalid: 0, hasTest: false });
    expect(checkSplitText(fileOf(["訓練", "測試"]), { source: [], column: "split" })).toEqual({
      invalid: 0,
      hasTest: true,
    });
    expect(checkSplitText(fileOf(["test"]), { source: [], column: "split" })).toEqual({
      invalid: 0,
      hasTest: true,
    });
  });

  it("切分有空值可以前進: a missing value is no wrong value", () => {
    const text = JSON.stringify([
      { split: "train" },
      { split: "測試" },
      { split: "" },
      { split: "  " },
      { split: null },
      { split: [] },
      { split: {} },
      { other: 1 },
    ]);

    expect(checkSplitText(text, { source: [], column: "split" })).toEqual({
      invalid: 0,
      hasTest: true,
    });
  });

  it("compares letter by letter: Train, a space, a number and a list are wrong", () => {
    const text = fileOf(["Train", " train", "TEST", 1, false, ["train"], "train"]);

    expect(checkSplitText(text, { source: [], column: "split" })).toEqual({
      invalid: 6,
      hasTest: false,
    });
  });

  it("finds the one wrong value among 300, in the fiftieth record", () => {
    const values = Array.from({ length: 300 }, (_, index) => (index === 49 ? "holdout" : "train"));

    expect(checkSplitText(fileOf(values), { source: [], column: "split" })).toEqual({
      invalid: 1,
      hasTest: false,
    });
  });

  it("skips records that are no object, and reads only the chosen source", () => {
    const text = JSON.stringify({
      rows: [{ split: "train" }, 3, "x", null, { split: "test" }, { split: "train" }],
      other: [{ split: "nope" }],
    });

    expect(checkSplitText(text, { source: ["rows"], column: "split" })).toEqual({
      invalid: 0,
      hasTest: true,
    });
  });

  it("never reads what every object has, for a column named like it", () => {
    const text = JSON.stringify([{ constructor: "train" }, { text: "x" }]);

    expect(checkSplitText(text, { source: [], column: "constructor" })).toEqual({
      invalid: 0,
      hasTest: false,
    });
  });

  it("gives nothing for a file that no longer reads or has no such source", () => {
    expect(checkSplitText("{", { source: [], column: "split" })).toBeNull();
    expect(checkSplitText("[]", { source: ["rows"], column: "split" })).toBeNull();
  });
});
