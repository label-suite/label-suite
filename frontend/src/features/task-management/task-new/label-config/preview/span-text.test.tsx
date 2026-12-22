/**
 * The source text block, one look in the four previews that draw it (spec
 * task-label-config 「四種預覽的原文塊都是淺灰底」).
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { plainClasses } from "@/test/plain-classes";

import { chosenOf, previewRecord } from "../label-config.test-helper";
import { LabelPreviewPanel } from "./label-preview-panel";

const TEXT = "吸菸導致肺癌";
const RECORD = previewRecord({ text: TEXT }, { text: "input" });

describe("SpanText", () => {
  it.each([
    ["序列標註", ["sequence_tagging"]],
    ["實體辨識", ["entity_recognition"]],
    ["關係識別", ["relation_identification"]],
    ["整合預覽", ["entity_recognition", "relation_identification"]],
  ])("四種預覽的原文塊都是淺灰底: %s draws it subtle, 10px 12px inside", (_name, keys) => {
    render(
      <LabelPreviewPanel
        chosen={chosenOf(keys)}
        record={RECORD}
        inputFieldCount={1}
        locale="zh-TW"
      />,
    );
    const block = screen.getByText((_, node) => node?.tagName === "P" && node.textContent === TEXT);

    expect(plainClasses(block, /^bg-/)).toEqual(["bg-surface-subtle"]);
    expect(plainClasses(block, /^p[xy]?-/)).toEqual(["px-3", "py-2.5"]);
    expect(plainClasses(block, /^border/)).toEqual([]);
    expect(plainClasses(block, /^rounded/)).toEqual(["rounded-(--radius-md)"]);
    expect(plainClasses(block, /^text-/)).toEqual([
      "text-(length:--text-caption)",
      "text-foreground",
    ]);
    expect(plainClasses(block, /^leading-/)).toEqual(["leading-loose"]);
  });
});
