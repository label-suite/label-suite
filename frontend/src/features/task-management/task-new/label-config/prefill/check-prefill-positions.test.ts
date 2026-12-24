/**
 * The position check of the preview record's pre-annotations (design D7;
 * clarification Q12, Q19; pair-segment-positions design D1, D2; spec
 * task-label-config 「預標記位置不合法只拒那一筆」「項目對的預標記依段落落位」).
 */
import { describe, expect, it } from "vitest";

import type {
  PrefillFirstRecord,
  PrefillRelation,
  PrefillSegment,
  PrefillSpan,
} from "../../dataset/prefill-scan";
import type { FirstRecordCell } from "../../dataset/record-views";
import { EMPTY_DIALOGUE } from "../../field-preview/dialogue-detect";
import type { PreviewRecord } from "../preview-text";
import { previewRecord } from "../label-config.test-helper";
import { checkPrefillPositions, inputCells } from "./check-prefill-positions";

const span = (start: number, end: number, label: string): PrefillSpan => ({
  segment: null,
  start,
  end,
  label,
});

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
    const result = checkPrefillPositions(spans(span(0, 2, "PER"), span(8, 15, "LOC")), 1, [
      text(10),
    ]);

    expect(result.accepted).toEqual(spans(span(0, 2, "PER")));
    expect(result.rejected).toEqual([
      { column: "spans", segment: null, start: 8, end: 15, reason: "outOfRange" },
    ]);
  });

  it("起點不小於終點也只拒那一筆: start not below end is rejected, the rest load", () => {
    const result = checkPrefillPositions(spans(span(0, 2, "PER"), span(5, 5, "LOC")), 1, [
      text(10),
    ]);

    expect(result.accepted).toEqual(spans(span(0, 2, "PER")));
    expect(result.rejected).toEqual([
      { column: "spans", segment: null, start: 5, end: 5, reason: "outOfRange" },
    ]);
  });

  it("measures the full text before the cut: 550–560 of 600 characters is accepted", () => {
    const result = checkPrefillPositions(spans(span(550, 560, "LOC")), 1, [text(600)]);

    expect(result.rejected).toEqual([]);
    expect(result.accepted).toEqual(spans(span(550, 560, "LOC")));
  });

  it("終點等於字元數時通過，多一就拒絕: the end is compared in characters", () => {
    const cells = inputCells(
      previewRecord({ text: "\u{1F44D}\u{1F3FD}今天天氣很好" }, { text: "input" }),
    );

    const result = checkPrefillPositions(spans(span(6, 8, "A"), span(6, 9, "B")), 1, cells);

    expect(result.accepted).toEqual(spans(span(6, 8, "A")));
    expect(result.rejected).toEqual([
      { column: "spans", segment: null, start: 6, end: 9, reason: "outOfRange" },
    ]);
  });

  it("rejects a position of 1.5 and a negative start", () => {
    const result = checkPrefillPositions(spans(span(1.5, 3, "A"), span(-1, 2, "B")), 1, [text(10)]);

    expect(result.rejected).toEqual([
      { column: "spans", segment: null, start: 1.5, end: 3, reason: "outOfRange" },
      { column: "spans", segment: null, start: -1, end: 2, reason: "outOfRange" },
    ]);
  });

  it("an empty cell has length 0, so every span is past its end", () => {
    const result = checkPrefillPositions(spans(span(0, 1, "A"), span(2, 3, "B")), 1, [
      { kind: "empty" },
    ]);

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
      1,
      [cell],
    );

    expect(result.accepted).toEqual(spans(span(0, 3, "PER"), span(0, 500, "ORG")));
    expect(result.rejected.map(({ start, end }) => [start, end])).toEqual([
      [5, 5],
      [-1, 2],
      [0.5, 2],
    ]);
  });

  it("rejects a triple when either end is out, keeping the rest", () => {
    const end = (start: number, finish: number) => ({
      segment: null,
      start,
      end: finish,
      text: "t",
    });
    const triple = (e1: ReturnType<typeof end>, e2: ReturnType<typeof end>) => ({
      e1,
      rel: { text: "r", position: null },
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

    const result = checkPrefillPositions(record, 1, [text(10)]);

    expect(result.accepted?.values[0]?.[1]).toEqual({
      shape: "triples",
      value: [triple(end(0, 2), end(3, 5))],
    });
    expect(result.rejected).toEqual([
      { column: "relations", segment: null, start: 8, end: 12, reason: "outOfRange" },
    ]);
  });

  it("leaves other shapes and a null first record alone", () => {
    const record: PrefillFirstRecord = {
      values: [
        ["sentiment", { shape: "label", value: "pos" }],
        ["out", null],
      ],
    };

    expect(checkPrefillPositions(record, 1, [text(1)])).toEqual({ accepted: record, rejected: [] });
    expect(checkPrefillPositions(null, 1, [text(1)])).toEqual({ accepted: null, rejected: [] });
  });
});

const at = (segment: PrefillSegment, start: number, end: number, label = "X"): PrefillSpan => ({
  segment,
  start,
  end,
  label,
});

describe("checkPrefillPositions: one text", () => {
  it("單一項目忽略段落: any segment is ignored and an accepted one is dropped", () => {
    const result = checkPrefillPositions(
      spans(at(1, 0, 2), at("invalid", 2, 4), at("invalid", 8, 15), at(7, 9, 9)),
      1,
      [text(10)],
    );

    expect(result.accepted).toEqual(spans(at(null, 0, 2), at(null, 2, 4)));
    expect(result.rejected).toEqual([
      { column: "spans", segment: null, start: 8, end: 15, reason: "outOfRange" },
      { column: "spans", segment: null, start: 9, end: 9, reason: "outOfRange" },
    ]);
  });
});

describe("checkPrefillPositions: an item pair", () => {
  const PAIR = [text(6), text(8)];
  const check = (...items: PrefillSpan[]) => checkPrefillPositions(spans(...items), 2, PAIR);

  it("[03-02-S217] keeps a legal span with the text it is in", () => {
    const result = check(at(1, 6, 8, "LOC"));

    expect(result).toEqual({ accepted: spans(at(1, 6, 8, "LOC")), rejected: [] });
  });

  it("[03-02-S218] rejects only the span past its own text's end, before the cut", () => {
    const result = check(at(0, 6, 8, "LOC"), at(0, 0, 3, "PER"), at(1, 6, 9));

    expect(result.accepted).toEqual(spans(at(0, 0, 3, "PER")));
    expect(result.rejected).toEqual([
      { column: "spans", segment: 0, start: 6, end: 8, reason: "outOfRange" },
      { column: "spans", segment: 1, start: 6, end: 9, reason: "outOfRange" },
    ]);
    expect(checkPrefillPositions(spans(at(1, 550, 560)), 2, [text(1), text(600)]).rejected).toEqual(
      [],
    );
  });

  it.each<[string, PrefillSegment]>([
    ["2", 2],
    ["a value that is no number", "invalid"],
    ["a negative number", -1],
    ["a decimal", 0.5],
  ])("[03-02-S219] rejects a segment that does not exist: %s", (_name, segment) => {
    const result = check(at(segment, 0, 2), at(0, 0, 2));

    expect(result.accepted).toEqual(spans(at(0, 0, 2)));
    expect(result.rejected).toEqual([
      { column: "spans", segment, start: 0, end: 2, reason: "unknownSegment" },
    ]);
  });

  it("[03-02-S223] rejects a span that does not say which text it is in", () => {
    const result = check(at(null, 0, 2), at(1, 6, 8));

    expect(result.accepted).toEqual(spans(at(1, 6, 8)));
    expect(result.rejected).toEqual([
      { column: "spans", segment: null, start: 0, end: 2, reason: "missingSegment" },
    ]);
  });

  it("names the segment before the offsets when both are wrong", () => {
    const result = check(at(null, 5, 5), at(2, 5, 5), at(0, 5, 5));

    expect(result.rejected.map((item) => item.reason)).toEqual([
      "missingSegment",
      "unknownSegment",
      "outOfRange",
    ]);
  });

  it("一段量不出長度時另一段照查: only the text without a length skips its end", () => {
    const result = checkPrefillPositions(spans(at(0, 0, 500), at(0, 5, 5), at(1, 6, 9)), 2, [
      raw,
      text(8),
    ]);

    expect(result.accepted).toEqual(spans(at(0, 0, 500)));
    expect(result.rejected.map(({ segment, start, end }) => [segment, start, end])).toEqual([
      [0, 5, 5],
      [1, 6, 9],
    ]);
  });
});

describe("checkPrefillPositions: a triple", () => {
  const end = (segment: PrefillSegment, start: number, finish: number) => ({
    segment,
    start,
    end: finish,
    text: "SECRET-GOLD",
  });
  const relation = (position: PrefillRelation["position"]): PrefillRelation => ({
    text: "SECRET-GOLD",
    position,
  });
  function check(
    fieldCount: number,
    e1: ReturnType<typeof end>,
    rel: PrefillRelation,
    e2: ReturnType<typeof end>,
  ) {
    const triple = { e1, rel, e2, relationType: null };
    return checkPrefillPositions(
      { values: [["relations", { shape: "triples", value: [triple] }]] },
      fieldCount,
      [text(6), text(8)],
    );
  }
  const keptOf = (result: ReturnType<typeof check>) => {
    const value = result.accepted?.values[0]?.[1];
    return value?.shape === "triples" ? value.value : [];
  };

  it("keeps ends in two texts and a relation without a position", () => {
    const result = check(2, end(0, 0, 3), relation(null), end(1, 6, 8));

    expect(result.rejected).toEqual([]);
    expect(keptOf(result)).toEqual([
      { e1: end(0, 0, 3), rel: relation(null), e2: end(1, 6, 8), relationType: null },
    ]);
  });

  it("三元組任一處不合法就整筆不帶入: lists only the first of e1, the relation and e2", () => {
    const bad = relation({ segment: 2, start: 1, end: 2 });

    expect(check(2, end(null, 0, 1), bad, end(1, 0, 99)).rejected).toEqual([
      { column: "relations", segment: null, start: 0, end: 1, reason: "missingSegment" },
    ]);
    expect(check(2, end(0, 0, 1), bad, end(1, 0, 99)).rejected).toEqual([
      { column: "relations", segment: 2, start: 1, end: 2, reason: "unknownSegment" },
    ]);
    const last = check(2, end(0, 0, 1), relation(null), end(1, 0, 99));
    expect(last.rejected).toEqual([
      { column: "relations", segment: 1, start: 0, end: 99, reason: "outOfRange" },
    ]);
    expect(keptOf(last)).toEqual([]);
  });

  it("關係的位置不合法時整筆不帶入: past the only text, or in no text of a pair", () => {
    const position = (finish: number) => relation({ segment: null, start: 2, end: finish });

    expect(check(1, end(null, 0, 2), position(99), end(null, 4, 6)).rejected).toEqual([
      { column: "relations", segment: null, start: 2, end: 99, reason: "outOfRange" },
    ]);
    expect(check(2, end(0, 0, 2), position(4), end(0, 4, 6)).rejected).toEqual([
      { column: "relations", segment: null, start: 2, end: 4, reason: "missingSegment" },
    ]);
  });

  it("drops every segment of an accepted triple with one text", () => {
    const result = check(
      1,
      end(1, 0, 2),
      relation({ segment: "invalid", start: 2, end: 4 }),
      end(3, 4, 6),
    );

    expect(keptOf(result)).toEqual([
      {
        e1: end(null, 0, 2),
        rel: relation({ segment: null, start: 2, end: 4 }),
        e2: end(null, 4, 6),
        relationType: null,
      },
    ]);
  });

  it("錯誤清單不列標籤與文字: a rejected one carries no label and no text", () => {
    const span = checkPrefillPositions(spans(at(null, 0, 1, "SECRET-GOLD")), 2, [text(6), text(8)]);
    const triple = check(2, end(null, 0, 1), relation(null), end(1, 0, 1));

    expect(JSON.stringify([span.rejected, triple.rejected])).not.toContain("SECRET-GOLD");
  });
});

describe("inputCells", () => {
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

  it("gives each input column's cell in column order, as the preview's blocks", () => {
    expect(inputCells(record([text(6), text(8), { kind: "empty" }]))).toEqual([text(6), text(8)]);
  });

  it("is empty when the view is null or there is no dataset", () => {
    expect(inputCells(record([], false))).toEqual([]);
    expect(inputCells(null)).toEqual([]);
  });

  it("is one empty cell without an input column", () => {
    expect(inputCells({ ...record([text(3)]), roles: new Map([["spans", "output"]]) })).toEqual([
      { kind: "empty" },
    ]);
  });
});
