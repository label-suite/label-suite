/**
 * The selectable texts of a span preview (spec task-label-config 「項目對的圈選
 * 只落在一塊之內」; ui-design §圈選; design D4).
 */
import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { SourceItem } from "@/components/answer-controls/source-text";
import type { SpanRange } from "@/components/answer-controls/span-rules";
import { plainClasses } from "@/test/plain-classes";

import { dragAcross, dragSelect } from "./span-previews.test-helper";
import { SpanSources } from "./trial-controls.test-helper";

const PREMISE: SourceItem = {
  segment: 0,
  name: "premise",
  source: { kind: "text", text: "王小明睡著了" },
};
const HYPOTHESIS: SourceItem = {
  segment: 1,
  name: "hypothesis",
  source: { kind: "text", text: "小明今天住在台北" },
};
const SINGLE: SourceItem = {
  segment: null,
  name: null,
  source: { kind: "text", text: "王小明睡著了" },
};

const mark = (segment: number | null, start: number, end: number, label: string) => ({
  segment,
  start,
  end,
  label,
  color: "var(--ring)",
});

function renderSources(
  items: readonly SourceItem[],
  props: Partial<Parameters<typeof SpanSources>[0]> = {},
) {
  const onSelect = vi.fn<(range: SpanRange) => void>();
  render(
    <SpanSources
      items={items}
      marks={[]}
      highlight={null}
      onSelect={onSelect}
      testId="text"
      {...props}
    />,
  );
  return { onSelect };
}

function textAt(index: number): HTMLElement {
  const text = screen.getAllByTestId("text")[index];
  if (text === undefined) throw new Error(`no text ${String(index)}`);
  return text;
}

const selectionCount = () => window.getSelection()?.rangeCount;

afterEach(() => {
  window.getSelection()?.removeAllRanges();
});

describe("SpanSources: an item pair", () => {
  it("draws the texts in order under their names, with no visible segment number", () => {
    renderSources([PREMISE, HYPOTHESIS]);

    const groups = screen.getAllByRole("group");
    expect(groups.map((group) => group.textContent)).toEqual([
      "premise王小明睡著了",
      "hypothesis小明今天住在台北",
    ]);
    expect([textAt(0).dataset.segment, textAt(1).dataset.segment]).toEqual(["0", "1"]);
  });

  it("reports a drag in the second text with its segment and that text's offsets", () => {
    const { onSelect } = renderSources([PREMISE, HYPOTHESIS]);

    dragSelect(textAt(1), 6, 8);

    expect(onSelect.mock.calls).toEqual([[{ segment: 1, start: 6, end: 8 }]]);
    expect(selectionCount()).toBe(0);
  });

  it("draws each mark and the highlight only in their own text", () => {
    renderSources([PREMISE, HYPOTHESIS], {
      marks: [mark(0, 0, 3, "PER"), mark(1, 6, 8, "LOC")],
      highlight: { segment: 1, start: 0, end: 2, tone: "pending" },
    });

    expect(within(textAt(0)).getAllByTestId("sequence-span")).toHaveLength(1);
    expect(within(textAt(0)).getByTitle("PER")).toHaveTextContent("王小明");
    expect(within(textAt(1)).getByTitle("LOC")).toHaveTextContent("台北");
    expect(screen.getAllByTestId("sequence-span-pending").map((node) => node.textContent)).toEqual([
      "小明",
    ]);
    expect(within(textAt(1)).getByTestId("sequence-span-pending")).toBeInTheDocument();
  });

  it("跨塊拖曳不建立範圍: a drag into the other text reports nothing and clears the selection", () => {
    const { onSelect } = renderSources([PREMISE, HYPOTHESIS]);

    dragAcross(textAt(0), 2, textAt(1), 3);

    expect(onSelect).not.toHaveBeenCalled();
    expect(selectionCount()).toBe(0);
    dragSelect(textAt(0), 0, 3);
    expect(onSelect.mock.calls).toEqual([[{ segment: 0, start: 0, end: 3 }]]);
  });

  it("拖到小標上也取消: a drag released on a name reports nothing and clears the selection", () => {
    const { onSelect } = renderSources([PREMISE, HYPOTHESIS]);

    dragAcross(textAt(0), 2, screen.getByText("hypothesis"), 4);

    expect(onSelect).not.toHaveBeenCalled();
    expect(selectionCount()).toBe(0);
  });

  it("leaves a selection inside a name alone, so the name can be copied", () => {
    renderSources([PREMISE, HYPOTHESIS]);

    dragSelect(screen.getByText("hypothesis"), 1, 4);

    expect(selectionCount()).toBe(1);
  });

  it("其中一段放不下: only that text is the notice; the other still takes a drag", () => {
    const { onSelect } = renderSources([{ ...PREMISE, source: { kind: "omitted" } }, HYPOTHESIS]);

    expect(screen.getByRole("group", { name: "premise" })).toHaveTextContent(
      "這一欄內容太大，無法預覽",
    );
    dragSelect(textAt(0), 0, 2);

    expect(onSelect.mock.calls).toEqual([[{ segment: 1, start: 0, end: 2 }]]);
  });
});

describe("SpanSources: a single item", () => {
  it("is one text without a name, reporting no segment", () => {
    const { onSelect } = renderSources([SINGLE], { marks: [mark(null, 0, 3, "PER")] });

    expect(screen.queryByRole("group")).toBeNull();
    expect(screen.queryByTestId("preview-item-name")).toBeNull();
    expect(textAt(0)).not.toHaveAttribute("data-segment");
    expect(within(textAt(0)).getByTitle("PER")).toHaveTextContent("王小明");
    dragSelect(textAt(0), 3, 5);
    expect(onSelect.mock.calls).toEqual([[{ segment: null, start: 3, end: 5 }]]);
  });

  it("is only the notice when the text is omitted", () => {
    renderSources([{ ...SINGLE, source: { kind: "omitted" } }]);

    expect(screen.queryByTestId("text")).toBeNull();
    // Framed as the other previews' content, 14px 16px inside (#1177).
    const notice = screen.getByText("這一欄內容太大，無法預覽");
    expect(plainClasses(notice, /^p[xy]?-/)).toEqual(["px-4", "py-3.5"]);
    expect(notice).toHaveClass("border", "border-border", "bg-card", "rounded-(--radius-md)");
  });
});
