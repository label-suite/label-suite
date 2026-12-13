/**
 * What a span preview marks up and which settings it reads (ui-design
 * §預覽的共通規則「文字來源」).
 */
import { describe, expect, it } from "vitest";

import {
  CONFIRMED_DIALOGUE,
  chosenOf,
  defaultValues,
  previewRecord,
} from "../label-config.test-helper";
import {
  colorFor,
  labelOptions,
  labelsOf,
  snapUnitOf,
  sourceText,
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
  return { type, chosen, record: null, locale: "zh-TW" };
}

describe("sourceText", () => {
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

  it("paints a known label in its palette colour and an unknown one in the border colour", () => {
    const labels = [{ name: "A", color: "#10B981" }];

    expect(colorFor(labels, "A")).toBe("var(--data-entity-2)");
    expect(colorFor(labels, "missing")).toBe("var(--border)");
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
