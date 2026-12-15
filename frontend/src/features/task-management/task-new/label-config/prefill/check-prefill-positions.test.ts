/**
 * The position check of the preview record's pre-annotations (design D7;
 * clarification Q12, Q19; spec task-label-config 「預標記位置超出原文只拒那一筆」).
 */
import { describe, expect, it } from "vitest";

import type { PrefillFirstRecord, PrefillSpan } from "../../dataset/prefill-scan";
import type { FirstRecordCell } from "../../dataset/record-views";
import { EMPTY_DIALOGUE } from "../../field-preview/dialogue-detect";
import type { PreviewRecord } from "../preview-text";
import { checkPrefillPositions, firstInputCell } from "./check-prefill-positions";

const span = (start: number, end: number, label: string): PrefillSpan => ({ start, end, label });

function spans(...items: PrefillSpan[]): PrefillFirstRecord {
  return { values: [["spans", { shape: "spans", value: items }]] };
}

const text = (length: number): FirstRecordCell => ({
  kind: "text",
  text: "x".repeat(Math.min(length, 500)),
  length,
  truncated: length > 500,
});

const raw: FirstRecordCell = { kind: "raw", json: "{}", length: 2, truncated: false, turns: null };
const dialogue: FirstRecordCell = {
  kind: "raw",
  json: "[]",
  length: 2,
  truncated: false,
  turns: { count: 1, turns: [[["text", "hi"]]], truncated: false },
};
const omitted: FirstRecordCell = { kind: "omitted" };

describe("checkPrefillPositions", () => {
  it("[03-02-S162] rejects only the span past the text's end", () => {
    const result = checkPrefillPositions(spans(span(0, 2, "PER"), span(8, 15, "LOC")), text(10));

    expect(result.accepted).toEqual(spans(span(0, 2, "PER")));
    expect(result.rejected).toEqual([{ column: "spans", start: 8, end: 15 }]);
  });

  it("起點不小於終點也只拒那一筆: start not below end is rejected, the rest load", () => {
    const result = checkPrefillPositions(spans(span(0, 2, "PER"), span(5, 5, "LOC")), text(10));

    expect(result.accepted).toEqual(spans(span(0, 2, "PER")));
    expect(result.rejected).toEqual([{ column: "spans", start: 5, end: 5 }]);
  });

  it("measures the full text before the cut: 550–560 of 600 characters is accepted", () => {
    const result = checkPrefillPositions(spans(span(550, 560, "LOC")), text(600));

    expect(result.rejected).toEqual([]);
    expect(result.accepted).toEqual(spans(span(550, 560, "LOC")));
  });

  it("rejects a position of 1.5 and a negative start", () => {
    const result = checkPrefillPositions(spans(span(1.5, 3, "A"), span(-1, 2, "B")), text(10));

    expect(result.rejected).toEqual([
      { column: "spans", start: 1.5, end: 3 },
      { column: "spans", start: -1, end: 2 },
    ]);
  });

  it("an empty cell has length 0, so every span is past its end", () => {
    const result = checkPrefillPositions(spans(span(0, 1, "A"), span(2, 3, "B")), {
      kind: "empty",
    });

    expect(result.rejected).toHaveLength(2);
  });

  it.each<[string, FirstRecordCell | null]>([
    ["raw", raw],
    ["a confirmed dialogue", dialogue],
    ["omitted", omitted],
    ["a view that is null", null],
  ])("原文無法預覽時仍拒絕起點不小於終點: %s skips only end > L", (_name, cell) => {
    const result = checkPrefillPositions(
      spans(
        span(0, 3, "PER"),
        span(5, 5, "LOC"),
        span(0, 500, "ORG"),
        span(-1, 2, "X"),
        span(0.5, 2, "Y"),
      ),
      cell,
    );

    expect(result.accepted).toEqual(spans(span(0, 3, "PER"), span(0, 500, "ORG")));
    expect(result.rejected.map(({ start, end }) => [start, end])).toEqual([
      [5, 5],
      [-1, 2],
      [0.5, 2],
    ]);
  });

  it("rejects a triple when either end is out, keeping the rest", () => {
    const end = (start: number, finish: number) => ({ start, end: finish, text: "t" });
    const triple = (e1: ReturnType<typeof end>, e2: ReturnType<typeof end>) => ({
      e1,
      rel: "r",
      e2,
      relationType: null,
    });
    const record: PrefillFirstRecord = {
      values: [
        [
          "relations",
          {
            shape: "triples",
            value: [triple(end(0, 2), end(3, 5)), triple(end(0, 2), end(8, 12))],
          },
        ],
      ],
    };

    const result = checkPrefillPositions(record, text(10));

    expect(result.accepted?.values[0]?.[1]).toEqual({
      shape: "triples",
      value: [triple(end(0, 2), end(3, 5))],
    });
    expect(result.rejected).toEqual([{ column: "relations", start: 8, end: 12 }]);
  });

  it("leaves other shapes and a null first record alone", () => {
    const record: PrefillFirstRecord = {
      values: [
        ["sentiment", { shape: "label", value: "pos" }],
        ["out", null],
      ],
    };

    expect(checkPrefillPositions(record, text(1))).toEqual({ accepted: record, rejected: [] });
    expect(checkPrefillPositions(null, text(1))).toEqual({ accepted: null, rejected: [] });
  });
});

describe("firstInputCell", () => {
  const record = (cells: FirstRecordCell[], view = true): PreviewRecord => ({
    firstRecord: { columns: ["premise", "hypothesis", "spans"], view: view ? { cells } : null },
    columns: ["premise", "hypothesis", "spans"],
    roles: new Map([
      ["hypothesis", "input"],
      ["premise", "input"],
      ["spans", "output"],
    ]),
    dialogue: EMPTY_DIALOGUE,
  });

  it("項目對的預標記位置對到第一個輸入欄位: an item pair takes the first input column in column order", () => {
    const cell = firstInputCell(record([text(6), text(8), { kind: "empty" }]));

    expect(cell).toEqual(text(6));
    const result = checkPrefillPositions(spans(span(0, 2, "PER"), span(7, 9, "LOC")), cell);
    expect(result.rejected).toEqual([{ column: "spans", start: 7, end: 9 }]);
  });

  it("is null when the view is null or there is no dataset, and empty without an input column", () => {
    expect(firstInputCell(record([], false))).toBeNull();
    expect(firstInputCell(null)).toBeNull();
    expect(firstInputCell({ ...record([text(3)]), roles: new Map([["spans", "output"]]) })).toEqual(
      { kind: "empty" },
    );
  });
});
