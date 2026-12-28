/**
 * Which blocks an item has (annotation-answering
 * ui-design §標記卡; spec 「實體與關係合成一塊」「在單一發言裡圈選」).
 */
import { describe, expect, it } from "vitest";

import type { ItemFieldData } from "@/api/generated/label-suite.schemas";

import caseList from "../../../../../../backend/tests/contracts/item_turn_cases.json";

import { answerItem, blocksOf, isMarkable, sourcesOf } from "./answer-blocks";
import { ENTITY, RELATION, SEQUENCE, SINGLE, dialogue } from "./answering-fixtures.test-helper";

const field = (name: string, more: Partial<ItemFieldData> = {}): ItemFieldData => ({
  name,
  role: "input",
  format: "text",
  text: `CANARY-${name}`,
  turns: null,
  ...more,
});
const TURNS = dialogue("turns", ["嗨", "", "你好"]);
const single = answerItem([field("text")], []);
const talk = answerItem([TURNS], []);
const shapeOf = (blocks: ReturnType<typeof blocksOf>) =>
  blocks.map((block) => [block.key, "relation" in block ? block.relation.key : null]);

describe("answerItem", () => {
  it("has one text without a name for a single item, and the names of a pair", () => {
    expect(single).toMatchObject({ names: [], places: "text", missing: [] });
    expect(answerItem([field("a"), field("b", { text: "" })], ["前提", ""])).toMatchObject({
      names: ["前提", "b"],
      places: "segment",
      missing: ["b"],
    });
  });

  it("takes the way a place names its text from the format, and never from the text", () => {
    const list = '[{"a": 1}]';

    expect(talk.places).toBe("utterance");
    expect(answerItem([field("x", { format: "raw_turns", text: list })], []).places).toBe("none");
    expect(answerItem([field("x", { format: "json", text: list })], []).places).toBe("text");
    expect(answerItem([field("x", { text: list })], []).places).toBe("text");
    expect(answerItem([field("x"), { ...TURNS, role: "evidence" }], []).places).toBe("text");
  });

  it("can be marked unless it is a list nobody can read, or a dialogue without any text", () => {
    const raw = field("x", { format: "raw_turns", text: "[{}]" });

    expect([single, talk].map(isMarkable)).toEqual([true, true]);
    expect(isMarkable(answerItem([dialogue("x", [])], []))).toBe(false);
    expect(isMarkable(answerItem([raw], []))).toBe(false);
  });

  it("calls a text by its name in a pair, and a turn by its number", () => {
    expect(answerItem([field("a"), field("b")], ["前提", ""]).placeNames).toEqual(["前提", "b"]);
    expect(talk.placeNames).toEqual(["#1", "#2", "#3"]);
    expect(talk.names).toEqual([]);
    expect(single.placeNames).toEqual([]);
  });

  it("marks nothing in a pair with a list of objects on one side", () => {
    const raw = field("b", { format: "raw_turns", text: '[{"a": 1}]' });

    expect(answerItem([field("a"), raw], ["", ""])).toMatchObject({ places: "none", missing: [] });
  });
});

describe("和平台同一份題目", () => {
  const { cases }: { cases: readonly { name: string; isPair: boolean; fields: unknown }[] } =
    caseList;

  it.each(cases)("$name: each text it can be marked in", ({ isPair, fields }) => {
    const given = fields as ItemFieldData[];
    const inputs = given.filter(({ role }) => role === "input");
    const turns = inputs.find(({ format }) => format === "turns")?.turns ?? null;
    const item = answerItem(given, isPair ? ["", ""] : []);
    const texts = sourcesOf(item).map(({ segment, source }) => [
      segment,
      source.kind === "text" ? source.text : null,
    ]);

    if (turns !== null) expect(texts).toEqual(turns.map(({ text }, index) => [index, text]));
    else if (inputs.some(({ format }) => format === "raw_turns")) expect(texts).toEqual([]);
    else expect(texts).toEqual(inputs.map(({ text }) => [null, text]));
  });
});

describe("blocksOf", () => {
  it("keeps the settings' order, and puts the two in one where the first of them stands", () => {
    expect(shapeOf(blocksOf([SINGLE, RELATION, ENTITY, SEQUENCE]))).toEqual([
      [SINGLE.key, null],
      [ENTITY.key, RELATION.key],
      [SEQUENCE.key, null],
    ]);
  });

  it("leaves a relation alone without its source", () => {
    expect(shapeOf(blocksOf([RELATION]))).toEqual([[RELATION.key, null]]);
  });

  it("goes by the declared source, whatever the output types are called", () => {
    const source = { ...ENTITY, key: "made_up_source" };
    const taker = { ...RELATION, key: "made_up_taker", entitySource: "made_up_source" };

    expect(shapeOf(blocksOf([taker, source]))).toEqual([["made_up_source", "made_up_taker"]]);
  });
});
