/**
 * What the step-two preview takes from the dataset (design D4; spec
 * task-label-config 「預覽的文字只取輸入欄位」「通用輸入區塊與背景依輸出類型的宣告」).
 * The first record's view is built by the Worker's own `firstRecordView`.
 */
import { describe, expect, it } from "vitest";

import { firstRecordView } from "../dataset/record-views";
import { EMPTY_DIALOGUE, type DialogueState } from "../field-preview/dialogue-detect";
import type { FieldRole } from "../field-role";
import { evidenceBlocks, inputBlocks, outputPrefill, type PreviewRecord } from "./preview-text";

/** A preview record of one first record, every column in `roles` order. */
function record(
  first: Record<string, unknown>,
  roles: Record<string, FieldRole>,
  dialogue: DialogueState = EMPTY_DIALOGUE,
): PreviewRecord {
  const columns = Object.keys(roles);
  return {
    firstRecord: { columns, view: firstRecordView(first, columns) },
    columns,
    roles: new Map(Object.entries(roles)),
    dialogue,
  };
}

const TURNS = [
  { utt_id: "u1", speaker: "A", text: "你好", reply_to: null },
  { utt_id: "u2", speaker: "B", text: "嗨", reply_to: "" },
  { utt_id: "u3", speaker: "A", text: "最近好嗎", reply_to: "u2" },
];

const CONFIRMED: DialogueState = {
  column: "turns",
  declined: false,
  mapping: { text: "text", speaker: "speaker", turnId: "utt_id", replyTo: "reply_to" },
};

describe("inputBlocks", () => {
  it("沒有資料集時顯示範例文字: gives the sample before any dataset", () => {
    expect(inputBlocks(null)).toEqual([{ column: null, content: { kind: "sample" } }]);
  });

  it("有資料集時顯示實際內容: shows the Input column's first value", () => {
    expect(inputBlocks(record({ text: "這家餐廳的服務很好" }, { text: "input" }))).toEqual([
      { column: "text", content: { kind: "text", text: "這家餐廳的服務很好", truncated: false } },
    ]);
  });

  it("[03-02-S154] (value half) is empty for an empty input, never the background, the output or the sample", () => {
    const blocks = inputBlocks(
      record(
        { text: "", context: "背景內容", answer: "標準回答" },
        { text: "input", context: "evidence", answer: "output" },
      ),
    );

    expect(blocks).toEqual([
      { column: "text", content: { kind: "text", text: "", truncated: false } },
    ]);
    expect(JSON.stringify(blocks)).not.toMatch(/背景內容|標準回答/);
  });

  it("is empty when the first record lacks the input or holds null", () => {
    expect(inputBlocks(record({ text: null }, { text: "input" }))[0]?.content).toEqual({
      kind: "empty",
    });
    const missing = record({}, { text: "input" });
    expect(
      inputBlocks({ ...missing, firstRecord: { columns: [], view: { cells: [] } } })[0]?.content,
    ).toEqual({
      kind: "empty",
    });
  });

  it("長文字截斷: cuts at 500 characters, and at 300 for each block of an item pair", () => {
    const long = "字".repeat(800);

    expect(inputBlocks(record({ text: long }, { text: "input" }))[0]?.content).toEqual({
      kind: "text",
      text: "字".repeat(500),
      truncated: true,
    });
    const pair = inputBlocks(
      record({ premise: long, hypothesis: "短" }, { premise: "input", hypothesis: "input" }),
    );
    expect(pair).toEqual([
      { column: "premise", content: { kind: "text", text: "字".repeat(300), truncated: true } },
      { column: "hypothesis", content: { kind: "text", text: "短", truncated: false } },
    ]);
  });

  it("項目對的兩個小標: titles an item pair's blocks by the input columns' original names, in order", () => {
    const blocks = inputBlocks(
      record(
        { premise: "p", label: "x", hypothesis: "h" },
        {
          premise: "input",
          label: "output",
          hypothesis: "input",
        },
      ),
    );

    expect(blocks.map((block) => block.column)).toEqual(["premise", "hypothesis"]);
  });

  it("對話串一則一列且根發言不縮排: lists a confirmed dialogue's turns with id, speaker and text", () => {
    const [block] = inputBlocks(record({ turns: TURNS }, { turns: "input" }, CONFIRMED));

    expect(block?.content).toEqual({
      kind: "dialogue",
      turns: [
        { id: "u1", speaker: "A", text: "你好", truncated: false, root: true },
        { id: "u2", speaker: "B", text: "嗨", truncated: false, root: true },
        { id: "u3", speaker: "A", text: "最近好嗎", truncated: false, root: false },
      ],
      hidden: 0,
    });
  });

  it("numbers turns from 1 when no id sub-field is mapped, and leaves the speaker out when none is", () => {
    const [block] = inputBlocks(
      record(
        { turns: TURNS },
        { turns: "input" },
        {
          ...CONFIRMED,
          mapping: { text: "text", speaker: null, turnId: null, replyTo: null },
        },
      ),
    );

    expect(
      block?.content.kind === "dialogue"
        ? block.content.turns.map((turn) => [turn.id, turn.speaker, turn.root])
        : null,
    ).toEqual([
      ["1", null, true],
      ["2", null, true],
      ["3", null, true],
    ]);
  });

  it("對話串超過 50 則時註明只顯示前 50 則: counts the turns not shown", () => {
    const turns = Array.from({ length: 80 }, (_, i) => ({ text: `第${String(i)}則` }));
    const [block] = inputBlocks(
      record(
        { turns },
        { turns: "input" },
        {
          ...CONFIRMED,
          mapping: { text: "text", speaker: null, turnId: null, replyTo: null },
        },
      ),
    );

    expect(block?.content.kind === "dialogue" ? block.content.turns : null).toHaveLength(50);
    expect(block?.content.kind === "dialogue" ? block.content.hidden : null).toBe(30);
  });

  it.each([
    ["偵測到但取消提議", { ...CONFIRMED, declined: true }, [{ speaker: "A", text: "你好" }]],
    [
      "確認前",
      { ...CONFIRMED, mapping: { ...CONFIRMED.mapping, text: null } },
      [{ speaker: "A", text: "你好" }],
    ],
    ["偵測不到", EMPTY_DIALOGUE, [{ score: 1 }]],
  ])(
    "%s: shows an unconfirmed object array as its JSON text, never a string picked out of it",
    (_name, dialogue, value) => {
      const [block] = inputBlocks(record({ turns: value }, { turns: "input" }, dialogue));

      expect(block?.content).toEqual({
        kind: "text",
        text: JSON.stringify(value, null, 2),
        truncated: false,
      });
    },
  );

  it("shows an object and a number as their JSON text", () => {
    const blocks = inputBlocks(
      record({ meta: { a: 1 }, score: 3 }, { meta: "input", score: "input" }),
    );

    expect(blocks.map((block) => block.content)).toEqual([
      { kind: "text", text: JSON.stringify({ a: 1 }, null, 2), truncated: false },
      { kind: "text", text: "3", truncated: false },
    ]);
  });

  it("cuts a long JSON text at 500 characters", () => {
    const meta = [{ score: 1, note: "n".repeat(900) }];

    const [block] = inputBlocks(record({ meta }, { meta: "input" }));

    expect(block?.content).toEqual({
      kind: "text",
      text: JSON.stringify(meta, null, 2).slice(0, 500),
      truncated: true,
    });
  });

  it("放不下的欄位明說無法預覽: an omitted cell or no view at all is omitted, not empty or the sample", () => {
    const base = record({ text: "有值" }, { text: "input" });
    const omittedCell = {
      ...base,
      firstRecord: { columns: ["text"], view: { cells: [{ kind: "omitted" as const }] } },
    };
    const noView = { ...base, firstRecord: { columns: ["text"], view: null } };

    expect(inputBlocks(omittedCell)[0]?.content).toEqual({ kind: "omitted" });
    expect(inputBlocks(noView)[0]?.content).toEqual({ kind: "omitted" });
  });

  it("treats a confirmed dialogue whose turns did not fit as omitted", () => {
    const base = record({ turns: TURNS }, { turns: "input" }, CONFIRMED);
    const cell = { kind: "raw" as const, json: "[]", length: 2, truncated: true, turns: null };

    expect(
      inputBlocks({ ...base, firstRecord: { columns: ["turns"], view: { cells: [cell] } } })[0]
        ?.content,
    ).toEqual({ kind: "omitted" });
  });
});

describe("evidenceBlocks", () => {
  it("gives one titled block per Evidence column, and none without one", () => {
    const roles = { text: "input", context: "evidence", source: "evidence" } as const;

    expect(
      evidenceBlocks(record({ text: "t", context: "背景一", source: "背景二" }, roles)),
    ).toEqual([
      { column: "context", content: { kind: "text", text: "背景一", truncated: false } },
      { column: "source", content: { kind: "text", text: "背景二", truncated: false } },
    ]);
    expect(evidenceBlocks(record({ text: "t" }, { text: "input" }))).toEqual([]);
    expect(evidenceBlocks(null)).toEqual([]);
  });
});

describe("outputPrefill", () => {
  it("reads the matched Output column's value, and only an Output column's", () => {
    const roles = { text: "input", context: "evidence", answer: "output" } as const;
    const full = record({ text: "輸入", context: "背景", answer: "標準回答" }, roles);

    expect(outputPrefill(full, "answer")).toEqual({
      kind: "text",
      text: "標準回答",
      truncated: false,
    });
    expect(outputPrefill(full, "context")).toEqual({ kind: "none" });
    expect(outputPrefill(full, null)).toEqual({ kind: "none" });
    expect(outputPrefill(null, "answer")).toEqual({ kind: "none" });
  });

  it("is omitted, not prefilled, when the matched output value was left out", () => {
    const base = record({ answer: "x" }, { answer: "output" });

    expect(
      outputPrefill({ ...base, firstRecord: { columns: ["answer"], view: null } }, "answer"),
    ).toEqual({ kind: "omitted" });
  });
});
