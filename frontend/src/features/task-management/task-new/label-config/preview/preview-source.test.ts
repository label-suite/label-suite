/**
 * What a span preview marks up and which settings it reads (ui-design
 * §預覽的共通規則「文字來源」).
 */
import { describe, expect, it } from "vitest";

import { colorFor, labelsOf } from "@/components/answer-controls/answer-settings";
import { UNLISTED_COLOR } from "@/components/answer-controls/entity-palette";
import { type SourceText, textAt } from "@/components/answer-controls/source-text";
import { i18n } from "@/lib/i18n";

import {
  CONFIRMED_DIALOGUE,
  chosenOf,
  defaultValues,
  previewRecord,
} from "../label-config.test-helper";
import type { PreviewRecord } from "../preview-text";
import {
  labelOptions,
  previewItems,
  snapUnitOf,
  sourceItems,
  spanFieldKeys,
} from "./preview-source";

function props(key: string, settings?: Record<string, unknown>) {
  const values = defaultValues([key]);
  const chosen = chosenOf(
    [key],
    settings === undefined ? values : { [key]: { ...values[key], ...settings } },
  );
  const [type] = chosen;
  if (type === undefined) throw new Error(`no ${key}`);
  return { type, chosen, record: null, inputFieldCount: 1, itemNames: [], locale: "zh-TW" };
}

const T = i18n.getFixedT("zh-TW", "taskNew");

/** The one text a single item's preview marks up. */
function sourceText(record: PreviewRecord | null, sample: string): SourceText | undefined {
  return sourceItems({ record, inputFieldCount: 1, itemNames: [] }, sample, T)[0]?.source;
}

describe("sourceItems: a single item", () => {
  it("is the sample before any dataset and the first input value after", () => {
    expect(sourceText(null, "範例")).toEqual({ kind: "text", text: "範例" });
    expect(sourceText(previewRecord({ text: "原文" }, { text: "input" }), "範例")).toEqual({
      kind: "text",
      text: "原文",
    });
  });

  it("is an empty text for an empty input, never the sample", () => {
    expect(sourceText(previewRecord({ text: null }, { text: "input" }), "範例")).toEqual({
      kind: "text",
      text: "",
    });
  });

  it("joins a confirmed dialogue's turns one per line", () => {
    const turns = [
      { utt_id: "u1", speaker: "A", text: "你好", reply_to: null },
      { utt_id: "u2", speaker: "B", text: "嗨", reply_to: "u1" },
    ];

    expect(
      sourceText(previewRecord({ turns }, { turns: "input" }, CONFIRMED_DIALOGUE), "範例"),
    ).toEqual({
      kind: "text",
      text: "你好\n嗨",
    });
  });

  it("is omitted when the value was not brought back", () => {
    const record = previewRecord({ text: "原文" }, { text: "input" });

    expect(
      sourceText({ ...record, firstRecord: { columns: ["text"], view: null } }, "範例"),
    ).toEqual({
      kind: "omitted",
    });
  });
});

const PAIR = previewRecord(
  { hypothesis: "小明今天住在台北", premise: "王小明睡著了" },
  { premise: "input", hypothesis: "input" },
);

describe("previewItems", () => {
  const namesOf = (itemNames: string[], record: typeof PAIR | null = PAIR) =>
    previewItems({ record, inputFieldCount: 2, itemNames }, T).map((item) => item.name);

  it("is one text without a name or a segment for a single item", () => {
    const record = previewRecord({ text: "原文" }, { text: "input" });

    expect(previewItems({ record, inputFieldCount: 1, itemNames: ["名稱"] }, T)).toEqual([
      { segment: null, name: null, content: { kind: "text", text: "原文", truncated: false } },
    ]);
  });

  it("is two texts in column order for an item pair, each with its segment", () => {
    const items = previewItems({ record: PAIR, inputFieldCount: 2, itemNames: [] }, T);

    expect(items).toEqual([
      {
        segment: 0,
        name: "premise",
        content: { kind: "text", text: "王小明睡著了", truncated: false },
      },
      {
        segment: 1,
        name: "hypothesis",
        content: { kind: "text", text: "小明今天住在台北", truncated: false },
      },
    ]);
  });

  it("names a text as typed, else by its column, else 句子 A and 句子 B; blanks count as none", () => {
    expect(namesOf(["前提", "假設"])).toEqual(["前提", "假設"]);
    expect(namesOf(["  ", "假設"])).toEqual(["premise", "假設"]);
    expect(namesOf(["", " "], null)).toEqual(["句子 A", "句子 B"]);
    expect(namesOf(["問句"], null)).toEqual(["問句", "句子 B"]);
  });
});

describe("sourceItems: an item pair", () => {
  const itemsOf = (record: typeof PAIR | null) =>
    sourceItems({ record, inputFieldCount: 2, itemNames: [] }, "範例", T);

  it("沒有資料集時也是兩塊: both texts are the sample", () => {
    expect(itemsOf(null)).toEqual([
      { segment: 0, name: "句子 A", source: { kind: "text", text: "範例" } },
      { segment: 1, name: "句子 B", source: { kind: "text", text: "範例" } },
    ]);
  });

  it("其中一段放不下: only that text is omitted", () => {
    const record = {
      ...PAIR,
      firstRecord: {
        ...PAIR.firstRecord,
        view: {
          cells: [{ kind: "omitted" as const }, ...(PAIR.firstRecord.view?.cells.slice(1) ?? [])],
        },
      },
    };

    expect(itemsOf(record).map((item) => item.source)).toEqual([
      { kind: "omitted" },
      { kind: "text", text: "小明今天住在台北" },
    ]);
  });

  it("其中一段是空的: that text is empty, never the sample", () => {
    const record = previewRecord(
      { premise: "", hypothesis: "小明" },
      { premise: "input", hypothesis: "input" },
    );

    expect(itemsOf(record).map((item) => item.source)).toEqual([
      { kind: "text", text: "" },
      { kind: "text", text: "小明" },
    ]);
  });
});

describe("textAt", () => {
  it("cuts a range given in characters out of its own text", () => {
    const items = sourceItems(
      {
        record: previewRecord(
          { premise: "\u{1F600}好", hypothesis: "\u{1F44D}\u{1F3FD}今天天氣很好" },
          { premise: "input", hypothesis: "input" },
        ),
        inputFieldCount: 2,
        itemNames: [],
      },
      "範例",
      T,
    );

    expect(textAt(items, { segment: 0, start: 1, end: 2 })).toBe("好");
    expect(textAt(items, { segment: 1, start: 4, end: 6 })).toBe("天氣");
  });
});

describe("label settings", () => {
  it("reads only named labels from a list, and nothing from a value that is not one", () => {
    expect(
      labelsOf([
        { name: "A", color: "#10B981" },
        { name: "  ", color: "#10B981" },
        "x",
        { name: "B" },
      ]),
    ).toEqual([
      { name: "A", color: "#10B981" },
      { name: "B", color: null },
    ]);
    expect(labelsOf("not a list")).toEqual([]);
  });

  it("paints a known label in its palette colour and an unknown one in the grey of its own", () => {
    const labels = [{ name: "A", color: "#10B981" }];

    expect(colorFor(labels, "A")).toBe("var(--data-entity-2)");
    expect(colorFor(labels, "missing")).toBe(UNLISTED_COLOR);
  });

  it("finds the label and snapping fields by kind, and defaults the snapping to character", () => {
    expect(spanFieldKeys(props("sequence_tagging"))).toEqual({
      labels: "entities",
      snap: "snap_unit",
    });
    expect(snapUnitOf(props("sequence_tagging", { snap_unit: "word" }))).toBe("word");
    expect(snapUnitOf(props("sequence_tagging", { snap_unit: 3 }))).toBe("character");
    expect(spanFieldKeys(props("relation_identification"))).toEqual({ labels: "", snap: null });
    expect(snapUnitOf(props("relation_identification"))).toBe("character");
  });

  it("reads a single label's list and a multi-label tree's roots, and none from a type without labels", () => {
    expect(labelOptions(props("single_label")).map((label) => label.name)).toEqual([
      "positive",
      "neutral",
      "negative",
    ]);
    expect(labelOptions(props("multi_label")).map((label) => label.name)).toEqual([
      "emotion",
      "surprise",
    ]);
    expect(labelOptions(props("free_text"))).toEqual([]);
  });
});
