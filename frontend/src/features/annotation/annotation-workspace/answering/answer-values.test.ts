/**
 * The values the controls hold and the five shapes of the dictionary
 * (data-table-dictionary §annotation_record 「answer_payload 的結構」): one can
 * be made of the other without a loss.
 */
import { describe, expect, it } from "vitest";

import {
  emptyValue,
  fromStored,
  relationKey,
  toStored,
  type AnswerContext,
  type AnswerValue,
} from "./answer-values";

const context: AnswerContext = {
  texts: ["😀台積電今天天氣很好"],
  isPair: false,
  nodes: [
    { id: "emotion", path: ["emotion"] },
    { id: "joy", path: ["emotion", "joy"] },
  ],
  dimensions: ["流暢度", "忠實度"],
  entities: [],
};
const pair: AnswerContext = { ...context, texts: ["第一段", "👍🏽第二段"], isPair: true };
const at = (start: number, end: number, segment: number | null = null) => ({ segment, start, end });

describe("控制項的值與五種形狀互換", () => {
  const cases: [string, AnswerValue, unknown, AnswerContext?][] = [
    [
      "a label as a path of one step",
      { kind: "choice", label: "positive" },
      { paths: [["positive"]] },
    ],
    [
      "each node as its whole path, in the order chosen",
      { kind: "tree", selected: ["joy", "emotion"] },
      { paths: [["emotion", "joy"], ["emotion"]] },
    ],
    [
      "a score for each dimension that has one, as it is",
      { kind: "scores", values: [3.4, null] },
      { scores: [{ dimension: "流暢度", value: 3.4 }] },
    ],
    [
      "a span with its text, counted in characters",
      { kind: "spans", spans: [{ ...at(1, 4), label: "ORG" }] },
      { spans: [{ label: "ORG", text: "台積電", start: 1, end: 4 }] },
    ],
    [
      "a span of a pair with its segment",
      { kind: "spans", spans: [{ ...at(2, 5, 1), label: "ORG" }] },
      { spans: [{ label: "ORG", text: "第二段", start: 2, end: 5, segment: 1 }] },
      pair,
    ],
    ["a text as it was typed", { kind: "text", text: " 很好\n" }, { text: " 很好\n" }],
    [
      "a triple with its places and its type",
      {
        kind: "triples",
        triples: [
          {
            e1: { text: "台積電", position: at(1, 4) },
            rel: { text: "今天", position: null },
            e2: { text: "天氣", position: at(6, 8) },
            type: "at",
          },
        ],
      },
      {
        triples: [
          {
            subject: { text: "台積電", start: 1, end: 4 },
            relation: { text: "今天" },
            object: { text: "天氣", start: 6, end: 8 },
            type: "at",
          },
        ],
      },
    ],
  ];

  it.each(cases)("writes %s, and reads it back unchanged", (_name, value, stored, of = context) => {
    expect(toStored(value, of)).toEqual(stored);
    expect(fromStored(value.kind, toStored(value, of), of)).toEqual(value);
  });

  it("沒有的位置不放鍵: neither an offset, a segment nor a type that is not there", () => {
    const part = (text: string) => ({ text, position: null });
    const value: AnswerValue = {
      kind: "triples",
      triples: [{ e1: part("左心耳"), rel: part("位於"), e2: part("左心房"), type: null }],
    };

    // toStrictEqual tells a key without a value from one that is not there.
    expect(toStored(value, pair)).toStrictEqual({
      triples: [
        { subject: { text: "左心耳" }, relation: { text: "位於" }, object: { text: "左心房" } },
      ],
    });
  });

  it("copies an entity's type onto the end that is that entity, by its place and not its words", () => {
    const entities = [{ ...at(1, 4), label: "ORG" }];
    const stored = toStored(
      {
        kind: "triples",
        triples: [
          {
            e1: { text: "台積電", position: at(1, 4) },
            rel: { text: "今天", position: at(1, 4) },
            e2: { text: "台積電", position: null },
            type: null,
          },
        ],
      },
      { ...context, entities },
    );

    expect(stored).toStrictEqual({
      triples: [
        {
          subject: { text: "台積電", label: "ORG", start: 1, end: 4 },
          relation: { text: "台積電", start: 1, end: 4 },
          object: { text: "台積電" },
        },
      ],
    });
  });

  it.each(["choice", "tree", "scores", "spans", "triples", "text"] as const)(
    "has nothing to store for %s before it is answered, and starts empty from nothing",
    (kind) => {
      const empty = emptyValue(kind, context);

      expect(toStored(empty, context)).toBeNull();
      expect(fromStored(kind, null, context)).toEqual(empty);
    },
  );

  it("starts empty from a stored value of another shape", () => {
    expect(fromStored("spans", { text: "x" }, context)).toEqual({ kind: "spans", spans: [] });
  });
});

describe("兩筆三元組是不是同一筆", () => {
  const part = (text: string, position: ReturnType<typeof at> | null = null) => ({
    text,
    position,
  });
  const base = { e1: part("a", at(0, 1)), rel: part("r"), e2: part("c", at(5, 6)), type: null };

  it("compares the places, or the words where there is no place, and the type", () => {
    expect(relationKey({ ...base, e1: part("其他字", at(0, 1)) })).toBe(relationKey(base));
    expect(relationKey({ ...base, rel: part("s") })).not.toBe(relationKey(base));
    expect(relationKey({ ...base, e1: part("a") })).not.toBe(relationKey(base));
    expect(relationKey({ ...base, e1: part("a", at(0, 1, 1)) })).not.toBe(relationKey(base));
    expect(relationKey({ ...base, type: "t" })).not.toBe(relationKey(base));
    expect(relationKey({ ...base, e1: base.e2, e2: base.e1 })).not.toBe(relationKey(base));
  });
});
