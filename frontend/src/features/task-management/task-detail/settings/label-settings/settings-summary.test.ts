/**
 * The label settings summary (task-settings-edit design D10; ui-design 文案第
 * 7 項; spec task-settings 「標記設定的檢視固定兩列加每個輸出類型一列」): words by
 * the declared field kinds only (Hard Rule 5).
 */
import { describe, expect, it } from "vitest";

import type { TaskOutputSettings } from "@/api/generated/label-suite.schemas";

import { hasRequiredField, summarizeSettings } from "./settings-summary";

const WORDS = { yes: "是", no: "否", separator: "，" };

/** A made-up output type that reuses the existing kinds; no code knows its key. */
const MADE_UP: TaskOutputSettings = {
  preview: "single_choice",
  rendersInput: false,
  rendersEvidence: false,
  showsPreviewTitle: true,
  previewOrder: 99,
  rejectedKeys: [],
  retiredKeys: [],
  template: null,
  prefill: null,
  entitySource: null,
  fields: [
    {
      key: "zz_labels",
      kind: "label_list",
      label: "選項",
      required: true,
      hint: null,
      addLabel: "新增",
      default: [],
    },
    {
      key: "zz_mode",
      kind: "choice",
      label: "模式",
      required: true,
      hint: null,
      options: [
        { value: "a", label: "甲模式" },
        { value: "b", label: "乙模式" },
      ],
      default: "a",
    },
    {
      key: "zz_strict",
      kind: "boolean",
      label: "嚴格",
      required: false,
      hint: null,
      default: false,
      alwaysOn: false,
    },
    {
      key: "zz_limit",
      kind: "number",
      label: "上限",
      required: false,
      hint: null,
      minimum: 0,
      integer: true,
      default: 0,
    },
    {
      key: "zz_note",
      kind: "text",
      label: "說明",
      required: false,
      hint: null,
      maxLength: 100,
      default: "",
    },
    {
      key: "zz_tags",
      kind: "tag_list",
      label: "標記",
      required: false,
      hint: null,
      placeholder: null,
      default: [],
    },
    {
      key: "zz_tree",
      kind: "label_tree",
      label: "階層",
      required: false,
      hint: null,
      addLabel: "新增",
      maxDepth: 8,
      maxNodes: 500,
      maxTextLength: 100,
      default: [],
    },
    {
      key: "zz_dimension",
      kind: "dimension",
      label: "維度",
      required: false,
      hint: null,
      dimensionKeys: { name: "zz_name", min: "zz_min", max: "zz_max", step: "zz_step" },
      default: { name: "score", min: 1, max: 5, step: 1 },
    },
    {
      key: "zz_dimensions",
      kind: "dimension_list",
      label: "多個維度",
      required: false,
      hint: null,
      minItems: 1,
      default: [],
    },
    {
      key: "allow_bypass",
      kind: "boolean",
      label: "允許無法判定 (Bypass)",
      required: false,
      hint: null,
      default: true,
      alwaysOn: false,
    },
  ],
};

describe("summarizeSettings", () => {
  it("words each kind of a made-up output type without knowing its key", () => {
    const summary = summarizeSettings(
      MADE_UP,
      {
        zz_labels: [
          { name: "退款", color: "#000000" },
          { name: "物流", color: "#000000" },
        ],
        zz_mode: "b",
        zz_strict: true,
        zz_limit: 3,
        zz_note: "請小心",
        zz_tags: ["causes", "treats"],
        zz_tree: [{ id: "a", name: "情緒", color: null, children: [] }],
        zz_name: "效價",
        zz_min: 1,
        zz_max: 9,
        zz_step: 1,
        zz_dimensions: [
          { name: "valence", min: 1, max: 9, step: 1 },
          { name: "arousal", min: 0, max: 5, step: 1 },
        ],
        allow_bypass: true,
      },
      WORDS,
    );

    expect(summary.items).toEqual([
      { label: "選項", value: "退款，物流" },
      { label: "模式", value: "乙模式" },
      { label: "嚴格", value: "是" },
      { label: "上限", value: "3" },
      { label: "說明", value: "請小心" },
      { label: "標記", value: "causes，treats" },
      { label: "維度", value: "效價 1–9" },
      { label: "多個維度", value: "valence 1–9，arousal 0–5" },
    ]);
    expect(summary.trees).toEqual([{ label: "階層", nodes: [{ name: "情緒", children: [] }] }]);
  });

  it("摘要不含允許跳過: leaves out empty fields and the bypass switch", () => {
    const summary = summarizeSettings(
      MADE_UP,
      {
        zz_labels: [],
        zz_mode: "x-unknown",
        zz_strict: "no",
        zz_note: " ",
        zz_tree: [],
        allow_bypass: true,
      },
      WORDS,
    );

    expect(summary).toEqual({ items: [{ label: "模式", value: "x-unknown" }], trees: [] });
  });

  it("says no for an off switch", () => {
    expect(summarizeSettings(MADE_UP, { zz_strict: false }, WORDS).items).toEqual([
      { label: "嚴格", value: "否" },
    ]);
  });
});

describe("hasRequiredField", () => {
  it("is true when any declared field is required", () => {
    expect(hasRequiredField(MADE_UP)).toBe(true);
    expect(hasRequiredField({ ...MADE_UP, fields: [] })).toBe(false);
  });
});
