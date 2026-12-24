/**
 * Which blocks an item has (annotation-answering
 * ui-design §標記卡; spec 「實體與關係合成一塊」「對話串的圈選還不能用」).
 */
import { describe, expect, it } from "vitest";

import type { ItemFieldData } from "@/api/generated/label-suite.schemas";

import { answerItem, blocksOf } from "./answer-blocks";
import { ENTITY, RELATION, SEQUENCE, SINGLE } from "./answering-fixtures.test-helper";

const field = (name: string, more: Partial<ItemFieldData> = {}): ItemFieldData => ({
  name,
  role: "input",
  format: "text",
  text: `CANARY-${name}`,
  turns: null,
  ...more,
});
const TURNS = field("turns", { format: "json", text: '[{"text": "嗨"}, {"text": "你好"}]' });
const single = answerItem([field("text")], []);
const talk = answerItem([TURNS], []);
const shapeOf = (blocks: ReturnType<typeof blocksOf>) =>
  blocks.map((block) => [block.key, "relation" in block ? block.relation.key : null]);

describe("answerItem", () => {
  it("has one text without a name for a single item, and the names of a pair", () => {
    expect(single).toMatchObject({ names: [], isPair: false, missing: [], isTalk: false });
    expect(answerItem([field("a"), field("b", { text: "" })], ["前提", ""])).toMatchObject({
      names: ["前提", "b"],
      isPair: true,
      missing: ["b"],
    });
  });

  it("knows a conversation by its list with an object in it, not by its type", () => {
    expect(talk.isTalk).toBe(true);
    for (const text of ['{"a": 1}', "[1, 2]", "[]", "[not json"]) {
      expect(answerItem([field("x", { format: "json", text })], []).isTalk).toBe(false);
    }
    expect(answerItem([field("x", { text: '[{"a": 1}]' })], []).isTalk).toBe(false);
    expect(answerItem([field("x"), { ...TURNS, role: "evidence" }], []).isTalk).toBe(false);
  });
});

describe("blocksOf", () => {
  it("keeps the settings' order, and puts the two in one where the first of them stands", () => {
    expect(shapeOf(blocksOf([SINGLE, RELATION, ENTITY, SEQUENCE], single))).toEqual([
      [SINGLE.key, null],
      [ENTITY.key, RELATION.key],
      [SEQUENCE.key, null],
    ]);
  });

  it("leaves a relation alone without its source, and both apart in a conversation", () => {
    expect(shapeOf(blocksOf([RELATION], single))).toEqual([[RELATION.key, null]]);
    expect(shapeOf(blocksOf([RELATION, ENTITY], talk))).toEqual([
      [RELATION.key, null],
      [ENTITY.key, null],
    ]);
  });

  it("goes by the declared source, whatever the output types are called", () => {
    const source = { ...ENTITY, key: "made_up_source" };
    const taker = { ...RELATION, key: "made_up_taker", entitySource: "made_up_source" };

    expect(shapeOf(blocksOf([taker, source], single))).toEqual([
      ["made_up_source", "made_up_taker"],
    ]);
  });
});
