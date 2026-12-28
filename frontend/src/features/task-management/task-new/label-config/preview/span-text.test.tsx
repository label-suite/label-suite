/**
 * The source text block, one look in the four previews that draw it (spec
 * task-label-config 「四種預覽的原文塊都是淺灰底」).
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { tripleClick } from "@/components/answer-controls/answer-controls.test-helper";
import { SpanText } from "@/components/answer-controls/span-text";
import { plainClasses } from "@/test/plain-classes";

import { chosenOf, previewRecord } from "../label-config.test-helper";
import { LabelPreviewPanel } from "./label-preview-panel";
import { dragSelect } from "./span-previews.test-helper";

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

  it("在預覽圈選得到的位置也以字元計: a drag over 天氣 after an emoji is 4 to 6", () => {
    const onSelect = vi.fn();
    render(
      <SpanText
        text={"\u{1F44D}\u{1F3FD}今天天氣很好"}
        marks={[]}
        highlight={null}
        onSelect={onSelect}
        testId="text"
      />,
    );

    // The browser counts string indexes: each emoji part takes two.
    dragSelect(screen.getByTestId("text"), 6, 8);

    expect(onSelect).toHaveBeenCalledWith({ start: 4, end: 6 });
  });

  it("draws marks and the highlight where their characters are", () => {
    render(
      <SpanText
        text={"\u{1F44D}\u{1F3FD}今天天氣很好"}
        marks={[{ start: 4, end: 6, color: "red", label: "X" }]}
        highlight={{ start: 6, end: 7, tone: "pending" }}
      />,
    );

    expect(screen.getByTestId("sequence-span")).toHaveTextContent("天氣");
    expect(screen.getByTestId("sequence-span")).toHaveAttribute("data-start", "4");
    expect(screen.getByTestId("sequence-span-pending")).toHaveTextContent("很");
  });
});

describe("連點三下選到整段", () => {
  it("on the New Task page's trial, in both orders of type and clicks", () => {
    for (const before of [true, false]) {
      const { unmount } = render(
        <LabelPreviewPanel
          chosen={chosenOf(["entity_recognition"])}
          record={previewRecord({ text: TEXT }, { text: "input" })}
          inputFieldCount={1}
          locale="zh-TW"
        />,
      );
      const [type] = screen.getAllByRole("button", { pressed: false });
      if (type === undefined) throw new Error("no type");
      if (before) fireEvent.click(type);
      tripleClick(screen.getByTestId("sequence-source-text"), 0, 3);
      if (!before) fireEvent.click(type);
      const [row, ...more] = screen.getAllByRole("listitem");
      expect(more).toEqual([]);
      expect(row).toHaveTextContent(`${TEXT}(0, 6)`);
      unmount();
    }
  });
});
