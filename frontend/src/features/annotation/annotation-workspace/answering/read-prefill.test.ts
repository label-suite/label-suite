/**
 * What a control starts with and what is left out (spec 04-02 §預填 第 9–16 條;
 * annotation-answering system-design §畫面用這些資料時要守的).
 */
import { describe, expect, it } from "vitest";

import type { PrefillPositionData, PrefillTripleData } from "@/api/generated/label-suite.schemas";

import { placedSpans, toStored, type AnswerKind } from "./answer-values";
import { readPrefill, type OutputRules, type PrefillValueData } from "./read-prefill";

const TEXT = "一二三四五六七八九十一二三四五六七八九十";

const rules: OutputRules = {
  texts: [TEXT],
  places: "text",
  nodes: [
    { id: "emotion", path: ["emotion"] },
    { id: "joy", path: ["emotion", "joy"] },
    { id: "gold", path: ["gold"] },
  ],
  labels: ["positive", "negative", "ORG", "人名"],
  limit: 0,
  dimensions: [
    { name: "流暢度", min: 1, max: 5 },
    { name: "忠實度", min: 1, max: 5 },
  ],
  relationTypes: ["causes"],
  allowsOverlap: false,
};
const pairRules: OutputRules = { ...rules, texts: ["前提的文字", "假設的文字"], places: "segment" };

const read = (kind: AnswerKind, value: PrefillValueData | null, more: Partial<OutputRules> = {}) =>
  readPrefill(kind, value, { ...rules, ...more });
const at = (start: number, end: number, segment: number | null = null): PrefillPositionData => ({
  segment,
  start,
  end,
});
const span = (start: number, end: number, label = "ORG", segment: number | null = null) => ({
  ...at(start, end, segment),
  label,
  text: null,
  utterance: null,
});
const spans = (...value: ReturnType<typeof span>[]): PrefillValueData => ({
  shape: "spans",
  value,
});
function triple(more: Partial<PrefillTripleData> = {}): PrefillTripleData {
  return {
    first: { text: "左心耳", position: null, utterance: null },
    relation: { text: "位於", position: null, utterance: null },
    second: { text: "左心房", position: null, utterance: null },
    relationType: null,
    ...more,
  };
}
const triples = (...value: PrefillTripleData[]): PrefillValueData => ({ shape: "triples", value });

describe("沒有預填與空清單", () => {
  const kinds = ["choice", "tree", "scores", "spans", "triples", "text"] as const;

  it.each(kinds)("starts %s empty and has nothing to say about it", (kind) => {
    const none = read(kind, null);

    expect(toStored(none.value, { ...rules, dimensions: [], entities: [] })).toBeNull();
    expect(none.skipped).toEqual([]);
    expect(none.mismatched).toBe(0);
    // An empty list says as little as no prefill at all.
    expect(read(kind, { shape: "empty", value: [] })).toEqual(none);
  });
});

describe("單選、多選與自由文本", () => {
  it("chooses the label, and leaves out one the settings do not have", () => {
    const label = (value: string) => read("choice", { shape: "label", value });

    expect(label("positive")).toMatchObject({ value: { label: "positive" }, mismatched: 0 });
    expect(label("CANARY-label")).toMatchObject({ value: { label: null }, mismatched: 1 });
  });

  it("takes a text up to the limit, counted in characters", () => {
    const text = (value: string, limit: number) =>
      read("text", { shape: "label", value }, { limit });

    expect(text("很好😀", 3)).toMatchObject({ value: { text: "很好😀" }, mismatched: 0 });
    expect(text("很好😀呀", 3)).toMatchObject({ value: { text: "" }, mismatched: 1 });
    expect(text("很好😀呀", 0)).toMatchObject({ value: { text: "很好😀呀" }, mismatched: 0 });
  });

  it("chooses nodes by a list or by whole paths, each once, and counts every one it cannot find", () => {
    expect(
      read("tree", { shape: "label_list", value: ["joy", "CANARY-a", "joy", "gold", "CANARY-b"] }),
    ).toMatchObject({ value: { selected: ["joy", "gold"] }, mismatched: 2 });
    expect(
      read("tree", {
        shape: "label_paths",
        value: [["emotion", "joy"], ["emotion"], ["joy"], ["gold", "joy"]],
      }),
    ).toMatchObject({ value: { selected: ["joy", "emotion"] }, mismatched: 2 });
  });

  it("選得太多: chooses none of them and counts 1 for that, besides the ones it cannot find", () => {
    const three = ["emotion", "joy", "gold"];

    expect(read("tree", { shape: "label_list", value: three }, { limit: 2 })).toMatchObject({
      value: { selected: [] },
      mismatched: 1,
    });
    expect(
      read("tree", { shape: "label_list", value: [...three, "CANARY-x"] }, { limit: 2 }).mismatched,
    ).toBe(2);
    expect(read("tree", { shape: "label_list", value: three }, { limit: 3 }).mismatched).toBe(0);
  });
});

describe("評分", () => {
  it("takes a score between two stops as it is", () => {
    const one = { dimensions: [{ name: "score", min: 1, max: 5 }] };

    expect(read("scores", { shape: "number", value: 3.4 }, one)).toMatchObject({
      value: { values: [3.4] },
      refusedScores: [null],
    });
  });

  it("keeps a score out of range apart: not taken, not moved to the bound, not a mismatch", () => {
    const one = { dimensions: [{ name: "score", min: 1, max: 5 }] };

    expect(read("scores", { shape: "number", value: 9 }, one)).toMatchObject({
      value: { values: [null] },
      refusedScores: [9],
      mismatched: 0,
    });
  });

  it("matches scores by name, and counts each one too many and each one missing", () => {
    expect(
      read("scores", {
        shape: "number_map",
        value: [
          { name: "CANARY-dimension", value: 2 },
          { name: "忠實度", value: 0 },
        ],
      }),
    ).toMatchObject({ value: { values: [null, null] }, refusedScores: [null, 0], mismatched: 2 });
  });
});

describe("範圍", () => {
  it("leaves out a place past the text and keeps the rest", () => {
    expect(read("spans", spans(span(18, 25), span(0, 2)))).toMatchObject({
      value: { spans: [{ start: 0, end: 2 }] },
      skipped: [{ reason: "pastEnd", segment: null, start: 18, end: 25 }],
      mismatched: 0,
    });
  });

  it("counts places in characters, so an emoji is one", () => {
    const texts = ["😀天氣"];

    expect(read("spans", spans(span(1, 3)), { texts }).skipped).toEqual([]);
    expect(read("spans", spans(span(1, 4)), { texts }).skipped).toHaveLength(1);
  });

  it("起訖顛倒與小於 0: and a place that is not a whole number", () => {
    expect(read("spans", spans(span(5, 5), span(-1, 2), span(3, 1), span(0.5, 2))).skipped).toEqual(
      [
        { reason: "invalidRange", segment: null, start: 5, end: 5 },
        { reason: "invalidRange", segment: null, start: -1, end: 2 },
        { reason: "invalidRange", segment: null, start: 3, end: 1 },
        { reason: "invalidRange", segment: null, start: 0.5, end: 2 },
      ],
    );
  });

  it("tells a pair's place without a text from one in a text that is not there", () => {
    const found = readPrefill(
      "spans",
      spans(
        span(0, 2, "ORG", null),
        span(0, 2, "ORG", 2),
        span(0, 2, "ORG", -1),
        span(0, 2, "ORG", 1),
      ),
      pairRules,
    );

    expect(found.value).toEqual({ kind: "spans", spans: [{ ...at(0, 2, 1), label: "ORG" }] });
    expect(found.skipped.map(({ reason }) => reason)).toEqual([
      "missingSegment",
      "unknownSegment",
      "unknownSegment",
    ]);
  });

  it("ignores the segment when the item is not a pair", () => {
    expect(read("spans", spans(span(0, 2, "ORG", 7)))).toMatchObject({
      value: { spans: [{ segment: null, start: 0, end: 2, label: "ORG" }] },
      skipped: [],
    });
  });

  it("keeps the first of two that overlap, only within one text; touching ones are both kept", () => {
    expect(read("spans", spans(span(0, 5), span(3, 8), span(5, 7)))).toMatchObject({
      value: { spans: [{ start: 0 }, { start: 5 }] },
      skipped: [{ reason: "overlap", segment: null, start: 3, end: 8 }],
    });
    expect(
      readPrefill("spans", spans(span(0, 2, "ORG", 0), span(0, 2, "ORG", 1)), pairRules).skipped,
    ).toEqual([]);
  });

  it("compares with what was taken, not with what was left out", () => {
    const found = read(
      "spans",
      spans(span(0, 5, "CANARY-label"), span(3, 8), span(18, 25), span(8, 9)),
    );

    expect(found.value).toMatchObject({ spans: [{ start: 3 }, { start: 8 }] });
    expect(found.mismatched).toBe(1);
    expect(found.skipped).toHaveLength(1);
  });

  it("finds an overlap in whatever order the data has the ranges", () => {
    const kept = (...ranges: [number, number][]) => {
      const { value } = read("spans", spans(...ranges.map(([start, end]) => span(start, end))));
      return value.kind === "spans" ? placedSpans(value).map(({ start, end }) => [start, end]) : [];
    };

    expect(kept([8, 10], [2, 4], [5, 6], [4, 5], [0, 20], [3, 9], [9, 10], [6, 8])).toEqual([
      [8, 10],
      [2, 4],
      [5, 6],
      [4, 5],
      [6, 8],
    ]);
  });

  it("takes a whole record of ranges at once, in whatever order", () => {
    // 1 MiB of records holds about 25,000 ranges.
    const count = 25_000;
    const texts = ["字".repeat(count * 2 + 1)];
    const down = Array.from({ length: count }, (_, index) => {
      const start = (count - index) * 2 - 2;
      return span(start, start + 1);
    });
    const long = span(0, count * 2);
    const { value, skipped } = read("spans", spans(...down, long), { texts });

    expect(value.kind === "spans" ? value.spans.length : 0).toBe(count);
    expect(skipped).toEqual([{ reason: "overlap", segment: null, start: 0, end: count * 2 }]);
  });

  it("keeps both where overlapping is allowed, but the same range and label once", () => {
    const found = read("spans", spans(span(0, 5), span(3, 8), span(0, 5), span(0, 5, "人名")), {
      allowsOverlap: true,
    });

    expect(found.value).toMatchObject({ spans: [{ start: 0 }, { start: 3 }, { label: "人名" }] });
    expect(found.skipped).toEqual([]);
  });

  it("never takes a range without a text, so every one can be stored", () => {
    const { value } = read("spans", spans(span(2, 2), span(20, 21), span(19, 20)));

    expect(toStored(value, { ...rules, dimensions: [], entities: [] })).toEqual({
      spans: [{ label: "ORG", text: "十", start: 19, end: 20 }],
    });
  });

  it("carries no label and no text in what it says about one left out", () => {
    const { skipped } = read("spans", spans(span(18, 25, "CANARY-label")));

    expect(JSON.stringify(skipped)).not.toContain("CANARY");
  });
});

describe("三元組", () => {
  it("[04-02-S112] 不猜三元組的位置: words that stand twice in the text stay without a place", () => {
    const texts = ["左心耳旁邊是左心耳"];
    const found = read("triples", triples(triple()), { texts });
    const none = (text: string) => ({ text, position: null });

    expect(found.value).toEqual({
      kind: "triples",
      triples: [{ e1: none("左心耳"), rel: none("位於"), e2: none("左心房"), type: null }],
    });
    expect(toStored(found.value, { ...rules, texts, dimensions: [], entities: [] })).toStrictEqual({
      triples: [
        { subject: { text: "左心耳" }, relation: { text: "位於" }, object: { text: "左心房" } },
      ],
    });
  });

  it("[04-02-S300] 配對任務不帶位置的三元組也沒有段落", () => {
    const found = readPrefill("triples", triples(triple()), pairRules);

    expect(found.skipped).toEqual([]);
    expect(JSON.stringify(found.value)).not.toContain("segment");
    expect(
      JSON.stringify(toStored(found.value, { ...pairRules, dimensions: [], entities: [] })),
    ).not.toContain("segment");
  });

  it("leaves a triple out whole for the first bad place among its parts", () => {
    const bad = triple({
      first: { text: "CANARY-a", position: at(0, 3), utterance: null },
      relation: { text: "CANARY-r", position: at(18, 25), utterance: null },
      second: { text: "CANARY-b", position: at(9, 2), utterance: null },
    });
    const found = read("triples", triples(bad, triple()));

    expect(found.value).toMatchObject({ triples: [{ e1: { text: "左心耳" } }] });
    expect(found.skipped).toEqual([{ reason: "pastEnd", segment: null, start: 18, end: 25 }]);
  });

  it("takes the words at a place, not the ones the data has for it", () => {
    const found = read(
      "triples",
      triples(triple({ first: { text: "別的字", position: at(0, 2, 5), utterance: null } })),
    );

    expect(found.value).toMatchObject({
      triples: [{ e1: { text: "一二", position: { segment: null, start: 0, end: 2 } } }],
    });
  });

  it("lets the two ends of a pair stand in different texts", () => {
    const across = triple({
      first: { text: "前提", position: at(0, 2, 0), utterance: null },
      second: { text: "假設", position: at(0, 2, 1), utterance: null },
    });

    expect(readPrefill("triples", triples(across), pairRules).value).toMatchObject({
      triples: [{ e1: { position: { segment: 0 } }, e2: { position: { segment: 1 } } }],
    });
  });

  it("不認得的關係類型: keeps the triple without its type, and counts 1", () => {
    expect(
      read(
        "triples",
        triples(triple({ relationType: "CANARY-type" }), triple({ relationType: "causes" })),
      ),
    ).toMatchObject({
      value: { triples: [{ type: null }, { type: "causes" }] },
      mismatched: 1,
    });
  });

  it.each(["first", "relation", "second"] as const)(
    "leaves a triple out when its %s part has no text, and counts it once",
    (part) => {
      const blank = triple({
        [part]: { text: "", position: null, utterance: null },
        relationType: "CANARY-type",
      });

      expect(read("triples", triples(blank, triple()))).toMatchObject({
        value: { triples: [{ e1: { text: "左心耳" } }] },
        skipped: [],
        mismatched: 1,
      });
    },
  );

  it("keeps a part without a text of its own when its place has one", () => {
    const placed = triple({ first: { text: "", position: at(0, 2), utterance: null } });

    expect(read("triples", triples(placed))).toMatchObject({
      value: { triples: [{ e1: { text: "一二" } }] },
      mismatched: 0,
    });
  });

  it("brings the same triple in once", () => {
    expect(read("triples", triples(triple(), triple())).value).toMatchObject({
      triples: [{ e1: { text: "左心耳" } }],
    });
    const { value } = read("triples", triples(triple(), triple()));
    expect(value.kind === "triples" ? value.triples : []).toHaveLength(1);
  });
});

describe("兩種輸出類型合成一句", () => {
  it("adds up to 5: one label, two entity types, one dimension too many and one missing", () => {
    const counts = [
      read("choice", { shape: "label", value: "CANARY-1" }),
      read("spans", spans(span(0, 1, "CANARY-2"), span(2, 3, "CANARY-3"))),
      read("scores", {
        shape: "number_map",
        value: [
          { name: "流暢度", value: 3 },
          { name: "CANARY-4", value: 3 },
        ],
      }),
    ].map(({ mismatched }) => mismatched);

    expect(counts).toEqual([1, 2, 2]);
  });
});

describe("形狀和控制項對不上", () => {
  it("starts empty and says nothing", () => {
    expect(read("spans", { shape: "number", value: 3 })).toEqual(read("spans", null));
  });
});
