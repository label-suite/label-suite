/**
 * The Worker's prefill scan (design D6, D7; system-design §從資料集帶入的資料從哪裡來
 * 第 1–3 條; spec task-label-config 「帶入依資料形狀對應到輸出類型」
 * 「帶入的資料錯誤」「帶入只讀用途是輸出的欄位」). Records are built in memory;
 * no data file is read.
 */
import { describe, expect, it } from "vitest";

import {
  PREFILL_ERRORS_MAX,
  firstPrefillRecord,
  scanPrefill,
  scanPrefillText,
  type PrefillColumnSummary,
  type PrefillLimits,
  type PrefillSegment,
  type PrefillValue,
} from "./prefill-scan";

const LIMITS: PrefillLimits = {
  maxDepth: 8,
  maxNodes: 500,
  maxTextLength: 100,
  distinctValuesMax: 500,
  errorsMax: PREFILL_ERRORS_MAX,
};

/** One column's summary of `values`, one record each, read as `out`. */
function column(values: unknown[], limits: PrefillLimits = LIMITS): PrefillColumnSummary {
  const summary = scanPrefill(
    values.map((value) => ({ out: value })),
    { sourcePath: [], outputColumns: ["out"], limits },
  );
  const found = summary.columns[0];
  if (found === undefined) throw new Error("no column");
  return found[1];
}

const span = (start: number, end: number, label: string) => ({ start, end, label });
const end = (start: number, finish: number, text: string) => ({ start, end: finish, text });

/** A span as the Worker reports it. */
const readSpan = (segment: PrefillSegment, start: number, finish: number, label: string) => ({
  segment,
  start,
  end: finish,
  label,
});

/** The first record's value of a one-column dataset. */
function firstValueOf(value: unknown): PrefillValue | null | undefined {
  const summary = scanPrefill([{ out: value }], {
    sourcePath: [],
    outputColumns: ["out"],
    limits: LIMITS,
  });
  return summary.firstRecord?.values[0]?.[1];
}

describe("scanPrefill: which text a position is in", () => {
  it("reads a missing or null segment as null and a number as it is", () => {
    const found = firstValueOf([
      span(0, 1, "A"),
      { segment: null, ...span(0, 1, "A") },
      { segment: 1, ...span(0, 1, "A") },
      { segment: -1, ...span(0, 1, "A") },
      { segment: 0.5, ...span(0, 1, "A") },
    ]);

    expect(found).toEqual({
      shape: "spans",
      value: [null, null, 1, -1, 0.5].map((segment) => readSpan(segment, 0, 1, "A")),
    });
  });

  it("段落寫錯不讓整欄認不出來: any other segment is invalid, the column still spans", () => {
    const found = firstValueOf([
      { segment: 0, ...span(0, 1, "A") },
      { segment: "0", ...span(0, 1, "A") },
      { segment: true, ...span(0, 1, "A") },
      { segment: {}, ...span(0, 1, "A") },
    ]);

    expect(found).toEqual({
      shape: "spans",
      value: ([0, "invalid", "invalid", "invalid"] as const).map((segment) =>
        readSpan(segment, 0, 1, "A"),
      ),
    });
  });

  it("reads the segment of a triple's two ends", () => {
    const found = firstValueOf([
      {
        e1: { segment: 0, ...end(0, 1, "a") },
        rel: "is",
        e2: { segment: "1", ...end(2, 3, "b") },
      },
    ]);

    expect(found).toMatchObject({
      shape: "triples",
      value: [{ e1: { segment: 0 }, e2: { segment: "invalid" } }],
    });
  });
});

describe("scanPrefill: a triple's relation", () => {
  const withRel = (rel: unknown) => [{ e1: end(0, 1, "a"), rel, e2: end(2, 3, "b") }];
  const relOf = (rel: unknown) => {
    const found = firstValueOf(withRel(rel));
    return found?.shape === "triples" ? found.value[0]?.rel : found;
  };

  it("takes a string, an object with only its text, and one with its position", () => {
    expect(relOf("is")).toEqual({ text: "is", position: null });
    expect(relOf({ text: "is" })).toEqual({ text: "is", position: null });
    expect(relOf({ text: "is", start: 6, end: 8 })).toEqual({
      text: "is",
      position: { segment: null, start: 6, end: 8 },
    });
    expect(relOf({ segment: 1, text: "is", start: 6, end: 8 })).toEqual({
      text: "is",
      position: { segment: 1, start: 6, end: 8 },
    });
  });

  it("reads a null start and end as not written, as an export writes empty values", () => {
    const textOnly = { text: "is", position: null };

    expect(relOf({ text: "is", start: null, end: null })).toEqual(textOnly);
    expect(relOf({ text: "is", start: null })).toEqual(textOnly);
    expect(relOf({ segment: null, text: "is", start: null, end: null })).toEqual(textOnly);
    expect(column([withRel({ text: "is", start: 6, end: null })]).shape).toBe("unknown");
    expect(column([withRel({ text: "is", start: null, end: 8 })]).shape).toBe("unknown");
  });

  it("關係只寫起點時認不出來: half a position, or no text, is unknown", () => {
    expect(column([withRel({ text: "is", start: 6 })]).shape).toBe("unknown");
    expect(column([withRel({ text: "is", end: 8 })]).shape).toBe("unknown");
    expect(column([withRel({ start: 6, end: 8 })]).shape).toBe("unknown");
    expect(column([withRel({ text: "is", start: "6", end: 8 })]).shape).toBe("unknown");
  });
});

describe("scanPrefill: one shape per D6 row", () => {
  it("label: strings give their distinct values in first-seen order with rows", () => {
    const found = column(["neg", "pos", "neg", "neu"]);

    expect(found.shape).toBe("label");
    expect(found.values).toEqual([
      ["neg", 1],
      ["pos", 2],
      ["neu", 4],
    ]);
  });

  it("label: a number string is a label, not a number", () => {
    expect(column(["3", "4"]).shape).toBe("label");
  });

  it("label_list: string lists give a one-level tree", () => {
    const found = column([
      ["joy", "fear"],
      ["fear", "calm"],
    ]);

    expect(found.shape).toBe("label_list");
    expect(found.tree).toEqual([
      { id: "joy", parent: null, row: 1 },
      { id: "fear", parent: null, row: 1 },
      { id: "calm", parent: null, row: 2 },
    ]);
    expect(found.errors).toEqual([]);
  });

  it("label_list: a list with a number is a non-string segment", () => {
    const found = column([["joy"], ["fear", 2]]);

    expect(found.shape).toBe("label_list");
    expect(found.errors).toEqual([{ row: 2, code: "non_string_segment" }]);
  });

  it("label_paths: paths merge on their common prefix in first-seen order", () => {
    const found = column([[["emotion", "joy"]], [["emotion", "anger"], ["topic"]]]);

    expect(found.shape).toBe("label_paths");
    expect(found.tree).toEqual([
      { id: "emotion", parent: null, row: 1 },
      { id: "joy", parent: "emotion", row: 1 },
      { id: "anger", parent: "emotion", row: 2 },
      { id: "topic", parent: null, row: 2 },
    ]);
  });

  it("路徑段是數字時擋下: a numeric path segment is a data error at its row", () => {
    const found = column([[["emotion", "joy"]], [["emotion", 1]]]);

    expect(found.errors).toEqual([{ row: 2, code: "non_string_segment" }]);
  });

  it("spans: { start, end, label } objects; a cut-off position is still a span", () => {
    const found = column([[span(0, 3, "PER"), span(4, 6.5, "LOC")]]);

    expect(found.shape).toBe("spans");
  });

  it("位置鍵名不符時不帶入: other key names are unknown, with no error", () => {
    const found = column([[{ begin: 0, finish: 3, tag: "PER" }]]);

    expect(found.shape).toBe("unknown");
    expect(found.errors).toEqual([]);
  });

  it("兩種三元組寫法都帶得進來: e1/e2 and subj/obj are both triples", () => {
    const found = column([
      [{ e1: end(0, 2, "服務"), rel: "is", e2: end(3, 5, "很好"), relation_type: "causes" }],
      [{ subj: end(0, 2, "服務"), rel: "is", obj: end(3, 5, "很好"), relation_type: "part_of" }],
      [{ e1: end(0, 1, "a"), rel: "is", e2: end(1, 2, "b"), relation_type: "causes" }],
    ]);

    expect(found.shape).toBe("triples");
    expect(found.values).toEqual([
      ["causes", 1],
      ["part_of", 2],
    ]);
  });

  it("三元組缺關係時不帶入: a triple without rel is unknown", () => {
    const found = column([[{ e1: end(0, 2, "服務"), e2: end(3, 5, "很好") }]]);

    expect(found.shape).toBe("unknown");
    expect(found.errors).toEqual([]);
  });

  it("a triple end without start is unknown", () => {
    expect(column([[{ e1: { end: 2, text: "x" }, rel: "is", e2: end(3, 5, "y") }]]).shape).toBe(
      "unknown",
    );
  });

  it("a relation_type that is blank is no semantic type", () => {
    expect(
      column([[{ e1: end(0, 1, "a"), rel: "is", e2: end(1, 2, "b"), relation_type: " " }]]).values,
    ).toEqual([]);
  });

  it("number: finite numbers", () => {
    expect(column([0.2, 3]).shape).toBe("number");
  });

  it("number_map: objects of numbers give each key's range in first-seen order", () => {
    const found = column([
      { valence: 0.2, arousal: 0.7 },
      { valence: 1, arousal: -2, dominance: 3 },
    ]);

    expect(found.shape).toBe("number_map");
    expect(found.ranges).toEqual([
      { key: "valence", min: 0.2, max: 1, fractional: true },
      { key: "arousal", min: -2, max: 0.7, fractional: true },
      { key: "dominance", min: 3, max: 3, fractional: false },
    ]);
  });

  it("number_map: an object with a non-number value is unknown", () => {
    expect(column([{ valence: "high" }]).shape).toBe("unknown");
  });

  it("a column with only missing values is empty", () => {
    expect(column([null, ""]).shape).toBe("empty");
  });

  it("missing values are skipped by every shape", () => {
    const found = column([null, "", [], {}, "pos"]);

    expect(found.shape).toBe("label");
    expect(found.values).toEqual([["pos", 5]]);
  });
});

describe("scanPrefill: mixed columns", () => {
  it("混用兩種形狀時擋下: flat labels then paths is mixed with an error at the row", () => {
    const found = column([["joy"], [["emotion", "joy"]]]);

    expect(found.shape).toBe("mixed");
    expect(found.errors).toEqual([{ row: 2, code: "mixed_shapes" }]);
  });

  it("one value mixing flat labels and paths is mixed_shapes", () => {
    expect(column([["joy", ["emotion", "joy"]]]).errors).toEqual([
      { row: 1, code: "mixed_shapes" },
    ]);
  });

  it("other mixtures match nothing and are no error", () => {
    const found = column(["pos", 3, [span(0, 1, "A")]]);

    expect(found.shape).toBe("mixed");
    expect(found.errors).toEqual([]);
  });
});

describe("scanPrefill: tree errors and limits", () => {
  it("a path stopping at a branch selects that branch and is no error (Q27)", () => {
    const found = column([[["emotion", "joy"]], [["emotion"]]]);

    expect(found.errors).toEqual([]);
    expect(found.selectionCounts).toEqual([1]);
  });

  it("路徑對不上既有路徑時擋下 (Worker half): the trailing part of a full path is not_from_root (Q27)", () => {
    const found = column([[["emotion", "joy"]], [["topic"]], [["sport"]], [["joy"]]]);

    expect(found.errors).toEqual([{ row: 4, code: "not_from_root" }]);
  });

  it("the same id under another parent is other_parent", () => {
    const found = column([[["emotion", "joy"]], [["topic", "joy"]]]);

    expect(found.errors).toEqual([{ row: 2, code: "other_parent" }]);
  });

  it("an empty path does not start at a root", () => {
    expect(column([[["a"], []]]).errors).toEqual([{ row: 1, code: "not_from_root" }]);
  });

  it("keeps at most maxNodes + 1 nodes and paths to depth maxDepth + 1", () => {
    const limits = { ...LIMITS, maxNodes: 3, maxDepth: 2 };
    const found = column([[["a", "b", "c", "d"]], [["e"], ["f"], ["g"]]], limits);

    expect(found.tree.map((node) => node.id)).toEqual(["a", "b", "c", "e"]);
    expect(found.errors).toEqual([]);
  });

  it("selectionCounts lists the first row selecting at least c nodes", () => {
    const found = column([["a"], ["a", "b", "c"], ["a", "b"], ["a", "b", "c", "d"]]);

    expect(found.selectionCounts).toEqual([1, 2, 2, 4]);
  });

  it("selectionCounts is no longer than maxNodes", () => {
    const limits = { ...LIMITS, maxNodes: 2 };

    expect(column([["a", "b", "c"]], limits).selectionCounts).toEqual([1, 1]);
  });
});

describe("scanPrefill: distinct values and errors", () => {
  it("單一標籤的值超過 500 種時擋下: the 501st distinct value is an error at its first row (Q18)", () => {
    const values = Array.from({ length: 600 }, (_, i) =>
      i < 529 ? `v${String(i % 500)}` : `w${String(i)}`,
    );

    const found = column(values);

    expect(found.values).toHaveLength(500);
    expect(found.errors).toEqual([{ row: 530, code: "too_many_values" }]);
    expect(found.errorCount).toBe(1);
  });

  it("keeps the first errorsMax errors and counts them all", () => {
    const values = Array.from({ length: 150 }, () => [["x", 1]]);

    const found = column(values);

    expect(found.errors).toHaveLength(PREFILL_ERRORS_MAX);
    expect(found.errors[0]).toEqual({ row: 1, code: "non_string_segment" });
    expect(found.errorCount).toBe(150);
  });
});

describe("scanPrefill: the first record", () => {
  it("holds each output column's complete pre-annotations, positions unchecked", () => {
    const summary = scanPrefill(
      {
        train: [
          {
            text: "王小明在台北",
            spans: [span(0, 3, "PER"), span(4, 60, "LOC")],
            relations: [{ subj: end(0, 2, "a"), rel: "is", obj: end(3, 5, "b") }],
            labels: [["emotion", 1]],
          },
          { text: "x", spans: [] },
        ],
      },
      { sourcePath: ["train"], outputColumns: ["spans", "relations", "labels"], limits: LIMITS },
    );

    expect(summary.recordCount).toBe(2);
    expect(summary.firstRecord).toEqual({
      values: [
        [
          "spans",
          { shape: "spans", value: [readSpan(null, 0, 3, "PER"), readSpan(null, 4, 60, "LOC")] },
        ],
        [
          "relations",
          {
            shape: "triples",
            value: [
              {
                e1: { segment: null, ...end(0, 2, "a") },
                rel: { text: "is", position: null },
                e2: { segment: null, ...end(3, 5, "b") },
                relationType: null,
              },
            ],
          },
        ],
        ["labels", null],
      ],
    });
  });

  it("a file with no records under the source has a count of 0 and no first record", () => {
    const summary = scanPrefill(
      { other: [{ out: "a" }] },
      { sourcePath: ["train"], outputColumns: ["out"], limits: LIMITS },
    );

    expect(summary.recordCount).toBe(0);
    expect(summary.firstRecord).toBeNull();
    expect(summary.columns[0]?.[1].shape).toBe("empty");
  });

  it("firstPrefillRecord takes the first file that has records under the source", () => {
    const request = { sourcePath: ["train"], outputColumns: ["out"], limits: LIMITS };
    const none = scanPrefill({ other: [{ out: "a" }] }, request);
    const second = scanPrefill({ train: [{ out: "b" }] }, request);
    const third = scanPrefill({ train: [{ out: "c" }] }, request);

    expect(firstPrefillRecord([none, null, second, third])).toEqual({
      values: [["out", { shape: "label", value: "b" }]],
    });
    expect(firstPrefillRecord([none])).toBeNull();
  });

  it("scanPrefillText returns null for text that is not JSON", () => {
    expect(
      scanPrefillText("{", { sourcePath: [], outputColumns: ["out"], limits: LIMITS }),
    ).toBeNull();
  });
});

describe("不是輸出的欄位不會成為預填或實體來源: the Worker half (Hard Rule 6)", () => {
  it("never reads an input, context or unused column", () => {
    const triples = [{ e1: end(0, 2, "SECRET-GOLD"), rel: "is", e2: end(3, 5, "SECRET-GOLD") }];
    const records = Array.from({ length: 3 }, () => ({
      text: "SECRET-INPUT",
      context: "SECRET-CTX",
      gold_label: triples,
      relations: [{ e1: end(0, 2, "服務"), rel: "is", e2: end(3, 5, "很好") }],
    }));

    const summary = scanPrefill(records, {
      sourcePath: [],
      outputColumns: ["relations"],
      limits: LIMITS,
    });
    const serialized = JSON.stringify(summary);

    expect(serialized).not.toContain("SECRET-CTX");
    expect(serialized).not.toContain("SECRET-GOLD");
    expect(serialized).not.toContain("SECRET-INPUT");
    expect(serialized).not.toContain("gold_label");
    expect(serialized).not.toContain("context");
  });
});
