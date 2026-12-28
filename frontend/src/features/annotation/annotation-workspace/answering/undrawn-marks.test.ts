/**
 * Which marks of an answer the page does not draw (spec 04-02 §對話串資料的整合預覽
 * 「重疊時畫哪一個」「一段文字的那一筆也說有幾個」; dialogue-answering
 * system-design §提示要的個數).
 */
import { describe, expect, it } from "vitest";

import type { ItemFieldData } from "@/api/generated/label-suite.schemas";

import caseList from "../../../../../../backend/tests/contracts/dialogue_prefill_cases.json";

import { itemWith, outputsOf } from "./answer-cases.test-helper";
import type { AnswerSpan, PlacedSpan } from "./answer-values";
import type { PlacedTexts } from "./dialogue-values";
import { rulesOf } from "./output-rules";
import { readPrefill, type PrefillValueData } from "./read-prefill";
import { undrawnMarks } from "./undrawn-marks";

const TALK: PlacedTexts = { texts: ["一二三四五六七八九十", "一二三四五"], places: "utterance" };
const at = (start: number, end: number, segment: number | null = 0): PlacedSpan => ({
  segment,
  start,
  end,
  label: "地點",
});
const drawnOf = (spans: readonly AnswerSpan[], item = TALK) =>
  undrawnMarks(spans, item).drawn.map(({ start, end }) => [start, end]);

describe("重疊時畫哪一個", () => {
  it.each([
    ["the one that begins first, wherever it is in the list", [at(5, 8), at(3, 6)], [[3, 6]]],
    ["of two that begin together the first of the list", [at(3, 6), at(3, 8)], [[3, 6]]],
    [
      "what only touches one that is not drawn",
      [at(0, 4), at(3, 7), at(6, 9)],
      [
        [0, 4],
        [6, 9],
      ],
    ],
  ])("draws %s", (_name, spans, drawn) => {
    expect(drawnOf(spans)).toEqual(drawn);
    expect(undrawnMarks(spans, TALK)).toMatchObject({ overlapping: 1, unplaced: 0 });
  });

  it("draws two that touch, and the same place in two turns", () => {
    const spans = [at(3, 6), at(0, 3), at(0, 3, 1)];

    expect(undrawnMarks(spans, TALK)).toEqual({ drawn: spans, overlapping: 0, unplaced: 0 });
  });

  it("draws the later one once the earlier one is gone", () => {
    const [first, second] = [at(3, 6), at(5, 8)];

    expect(drawnOf([first, second])).toEqual([[3, 6]]);
    expect(undrawnMarks([second], TALK)).toEqual({
      drawn: [second],
      overlapping: 0,
      unplaced: 0,
    });
  });
});

describe("定位不到的有幾個", () => {
  const unplaced = { label: "地點", text: "台北" };

  it("一段文字的那一筆也說有幾個: counts what has no place, and draws all that overlap", () => {
    const spans = [unplaced, at(0, 4, null), at(3, 7, null)];

    expect(undrawnMarks(spans, { texts: ["一二三四五六七八"], places: "text" })).toEqual({
      drawn: spans.slice(1),
      overlapping: 0,
      unplaced: 1,
    });
  });

  it("counts both kinds apart, and one that names a turn", () => {
    const spans = [{ ...unplaced, utterance: 2 }, at(0, 4), unplaced, at(3, 7), at(3, 8)];

    expect(undrawnMarks(spans, TALK)).toMatchObject({ overlapping: 2, unplaced: 2 });
  });

  it("never leaves out a mark in silence: one in no turn that is there counts as well", () => {
    expect(undrawnMarks([at(0, 1, null), at(0, 1, 2), at(0, 1)], TALK)).toEqual({
      drawn: [at(0, 1)],
      overlapping: 0,
      unplaced: 2,
    });
  });
});

describe("和平台同一份案例", () => {
  const { cases, items } = caseList as unknown as {
    cases: readonly {
      name: string;
      task: string;
      item: string;
      prefill: PrefillValueData;
      unplaced: number;
      overlapping: number;
    }[];
    items: Record<string, { fields: ItemFieldData[] }>;
  };

  it.each(
    cases.filter(({ name, prefill }) => prefill.shape === "spans" && !name.startsWith("objects:")),
  )("$name", ({ task, item: name, prefill, unplaced, overlapping }) => {
    const item = itemWith(items[name]?.fields ?? []);
    const [output] = outputsOf(task);
    if (output === undefined) throw new Error(`no output type in ${task}`);
    const { value } = readPrefill("spans", prefill, rulesOf(output, item));
    if (value.kind !== "spans") throw new Error("no spans");

    const found = undrawnMarks(value.spans, item);

    expect(found).toMatchObject({ unplaced, overlapping });
    expect(found.drawn).toHaveLength(value.spans.length - unplaced - overlapping);
  });
});

it("looks at five thousand marks one by one, not each with each", () => {
  let looked = 0;
  const spans = Array.from({ length: 5_000 }, (_each, index): PlacedSpan => {
    const span = at(0, 3, index % 2);
    return Object.defineProperty({ ...span }, "start", {
      get: () => {
        looked += 1;
        return (index * 7) % 5_000;
      },
    });
  });

  undrawnMarks(spans, TALK);

  expect(looked).toBeGreaterThanOrEqual(5_000);
  expect(looked).toBeLessThan(5_000 * 40);
});
