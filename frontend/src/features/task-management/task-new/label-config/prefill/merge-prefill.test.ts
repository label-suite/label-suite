/**
 * Merging the files' prefill summaries in file order (system-design
 * §從資料集帶入的資料從哪裡來 第 4 條; spec task-label-config 「帶入的資料錯誤」
 * 「列號跨檔連續」 and Q7). The merge equals reading every record at once.
 */
import { describe, expect, it } from "vitest";

import { mergePrefillSummaries } from "./merge-prefill";
import { PREFILL_LIMITS, fileOf, rows } from "./prefill.test-helper";

function only(merged: ReturnType<typeof mergePrefillSummaries>) {
  const found = merged.columns[0]?.[1];
  if (found === undefined) throw new Error("no column");
  return found;
}

describe("mergePrefillSummaries", () => {
  it("列號跨檔連續: a mixed row of the second file is numbered after the first file", () => {
    const first = fileOf(rows(10, "labels", ["joy"]), ["labels"]);
    const second = fileOf([{ labels: ["joy"] }, { labels: [["emotion", "joy"]] }], ["labels"]);

    const merged = only(mergePrefillSummaries([first, second], PREFILL_LIMITS));

    expect(merged.shape).toBe("mixed");
    expect(merged.errors).toEqual([{ row: 12, code: "mixed_shapes" }]);
  });

  it("equals reading every record at once when the data has no error", () => {
    const records = [
      { labels: [["emotion", "joy"]] },
      { labels: [["emotion", "anger"], ["topic"]] },
      { labels: null },
      {
        labels: [
          ["emotion", "joy"],
          ["topic", "x"],
          ["topic", "y"],
        ],
      },
    ];
    const whole = fileOf(records, ["labels"]);

    const merged = mergePrefillSummaries(
      [fileOf(records.slice(0, 2), ["labels"]), fileOf(records.slice(2), ["labels"])],
      PREFILL_LIMITS,
    );

    expect(only(merged)).toEqual(whole.columns[0]?.[1]);
  });

  it("finds a path that conflicts with an earlier file at the same first row as one read", () => {
    const records = [
      { labels: [["emotion", "joy"]] },
      { labels: [["topic"]] },
      { labels: [["joy"]] },
      { labels: [["emotion", "joy"]] },
    ];
    const whole = fileOf(records, ["labels"]).columns[0]?.[1];

    const merged = only(
      mergePrefillSummaries(
        [fileOf(records.slice(0, 2), ["labels"]), fileOf(records.slice(2), ["labels"])],
        PREFILL_LIMITS,
      ),
    );

    expect(merged.errors[0]).toEqual({ row: 3, code: "not_from_root" });
    expect(merged.errors[0]).toEqual(whole?.errors[0]);
  });

  it("flat labels in one file and paths in the next are mixed at the next file's first row", () => {
    const merged = mergePrefillSummaries(
      [
        fileOf(rows(3, "labels", ["joy"]), ["labels"]),
        fileOf([{ labels: null }, { labels: [["emotion", "joy"]] }], ["labels"]),
      ],
      PREFILL_LIMITS,
    );

    expect(only(merged).shape).toBe("mixed");
    expect(only(merged).errors).toEqual([{ row: 5, code: "mixed_shapes" }]);
  });

  it("an empty column in one file takes the shape of the next", () => {
    const merged = mergePrefillSummaries(
      [fileOf(rows(2, "out", null), ["out"]), fileOf(rows(1, "out", "pos"), ["out"])],
      PREFILL_LIMITS,
    );

    expect(only(merged).shape).toBe("label");
    expect(only(merged).values).toEqual([["pos", 3]]);
  });

  it("other shapes across files are mixed without an error", () => {
    const merged = mergePrefillSummaries(
      [fileOf(rows(1, "out", "pos"), ["out"]), fileOf(rows(1, "out", 3), ["out"])],
      PREFILL_LIMITS,
    );

    expect(only(merged).shape).toBe("mixed");
    expect(only(merged).errors).toEqual([]);
  });

  it("the 501st distinct value across files is an error at its row", () => {
    const first = fileOf(
      Array.from({ length: 300 }, (_, i) => ({ out: `a${String(i)}` })),
      ["out"],
    );
    const second = fileOf(
      Array.from({ length: 300 }, (_, i) => ({ out: `b${String(i)}` })),
      ["out"],
    );

    const merged = only(mergePrefillSummaries([first, second], PREFILL_LIMITS));

    expect(merged.values).toHaveLength(500);
    expect(merged.errors).toEqual([{ row: 501, code: "too_many_values" }]);
  });

  it("merges number ranges and keeps the first-seen key order", () => {
    const merged = only(
      mergePrefillSummaries(
        [
          fileOf([{ s: { valence: 0.2, arousal: 1 } }], ["s"]),
          fileOf([{ s: { arousal: 3, valence: -1 } }], ["s"]),
        ],
        PREFILL_LIMITS,
      ),
    );

    expect(merged.ranges).toEqual([
      { key: "valence", min: -1, max: 0.2, fractional: true },
      { key: "arousal", min: 1, max: 3, fractional: false },
    ]);
  });

  it("numbers selectionCounts and keeps the earliest row for each count", () => {
    const merged = only(
      mergePrefillSummaries(
        [fileOf([{ l: ["a"] }, { l: ["a", "b"] }], ["l"]), fileOf([{ l: ["a", "b", "c"] }], ["l"])],
        PREFILL_LIMITS,
      ),
    );

    expect(merged.selectionCounts).toEqual([1, 2, 3]);
  });

  it("keeps errorsMax errors in row order and counts them all", () => {
    const merged = only(
      mergePrefillSummaries(
        [fileOf(rows(80, "l", [["x", 1]]), ["l"]), fileOf(rows(80, "l", [["x", 1]]), ["l"])],
        PREFILL_LIMITS,
      ),
    );

    expect(merged.errors).toHaveLength(PREFILL_LIMITS.errorsMax);
    expect(merged.errors.at(-1)?.row).toBe(100);
    expect(merged.errorCount).toBe(160);
  });

  it("takes the first record of the first file with records", () => {
    const merged = mergePrefillSummaries(
      [fileOf([], ["out"]), fileOf([{ out: "b" }], ["out"]), fileOf([{ out: "c" }], ["out"])],
      PREFILL_LIMITS,
    );

    expect(merged.firstRecord).toEqual({ values: [["out", { shape: "label", value: "b" }]] });
  });
});
