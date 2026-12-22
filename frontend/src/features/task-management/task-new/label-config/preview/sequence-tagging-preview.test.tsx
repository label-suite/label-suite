/**
 * The sequence tagging preview (spec task-label-config 「序列標註預覽的圈選」
 * 「選取吸附只影響落點」).
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  chosenOf,
  defaultValues,
  previewPrefillOf,
  previewRecord,
} from "../label-config.test-helper";
import type { PreviewRecord } from "../preview-text";
import { LabelPreviewPanel, type LabelPreviewPanelProps } from "./label-preview-panel";
import {
  dragAcross,
  dragSelect,
  expectPreviewTitle,
  gapAround,
  itemTitles,
  PAIR_RECORD,
  pairText,
} from "./span-previews.test-helper";

afterEach(() => {
  vi.unstubAllGlobals();
});

function panel(snap = "character", record: PreviewRecord | null = null) {
  const values = defaultValues(["sequence_tagging"]);
  const chosen = chosenOf(["sequence_tagging"], {
    sequence_tagging: { ...values.sequence_tagging, snap_unit: snap },
  });
  return <LabelPreviewPanel chosen={chosen} record={record} inputFieldCount={1} locale="zh-TW" />;
}

function text(): HTMLElement {
  return screen.getByTestId("sequence-source-text");
}

async function mark(start: number, end: number, label: string) {
  dragSelect(text(), start, end);
  await userEvent.setup().click(screen.getByRole("button", { name: label }));
}

function rows(): string[] {
  return screen.queryAllByRole("listitem").map((row) => row.textContent);
}

describe("SequenceTaggingPreview", () => {
  it("marks a dragged range with the pressed type and lists it", async () => {
    render(panel());

    await mark(0, 3, "ORG");

    expect(screen.getByRole("heading", { name: "已標記清單" })).toBeInTheDocument();
    expect(rows()).toEqual(["ORG台積電(0, 3)刪除"]);
    expect(within(text()).getByTitle("ORG")).toHaveTextContent("台積電");
  });

  it("[03-02-S91] refuses a range crossing a mark, in the error colours and with the reason", async () => {
    render(panel());
    await mark(0, 3, "ORG");

    dragSelect(text(), 2, 5);

    const refused = screen.getAllByTestId("sequence-span-selection-error");
    expect(refused.map((piece) => piece.textContent).join("")).toBe("電董事");
    for (const piece of refused) expect(piece).toHaveClass("text-error");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "新圈選範圍與既有標記重疊：ORG「台積電」，請重新選取。",
    );
    expect(rows()).toHaveLength(1);
  });

  it("[03-02-S163] adds a range that starts where a mark ends", async () => {
    render(panel());
    await mark(0, 3, "ORG");

    await mark(3, 6, "PER");

    expect(rows()).toEqual(["ORG台積電(0, 3)刪除", "PER董事長(3, 6)刪除"]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("[03-02-S164] refuses a range inside a mark and outlines the mark in the way", async () => {
    render(panel());
    await mark(6, 9, "PER");

    dragSelect(text(), 7, 8);

    expect(within(text()).getByTitle("PER")).toHaveAttribute("data-overlap-blocked", "true");
    expect(screen.getByRole("alert")).toHaveTextContent("PER「魏哲家」");
    expect(rows()).toHaveLength(1);
  });

  it("[03-02-S165] keeps the refused selection and adds nothing when a type is pressed", async () => {
    render(panel());
    await mark(0, 3, "ORG");
    dragSelect(text(), 2, 5);

    await userEvent.setup().click(screen.getByRole("button", { name: "ORG" }));

    expect(screen.getAllByTestId("sequence-span-selection-error").length).toBeGreaterThan(0);
    expect(rows()).toHaveLength(1);
  });

  it("[03-02-S92] keeps the marks when snapping is switched to word", async () => {
    const { rerender } = render(panel("character"));
    await mark(0, 3, "ORG");
    await mark(6, 9, "PER");

    rerender(panel("word"));

    expect(rows()).toEqual(["ORG台積電(0, 3)刪除", "PER魏哲家(6, 9)刪除"]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("[03-02-S93] lands where dragged without Intl.Segmenter, and the setting stays word", async () => {
    vi.stubGlobal("Intl", { ...Intl, Segmenter: undefined });
    const values = defaultValues(["sequence_tagging"]);
    const settings = { ...values.sequence_tagging, snap_unit: "word" };
    render(
      <LabelPreviewPanel
        chosen={chosenOf(["sequence_tagging"], { sequence_tagging: settings })}
        record={null}
        inputFieldCount={1}
        locale="zh-TW"
      />,
    );

    await mark(2, 5, "PER");

    expect(rows()).toEqual(["PER電董事(2, 5)刪除"]);
    expect(settings.snap_unit).toBe("word");
  });

  it("deletes a mark from the list", async () => {
    render(panel());
    await mark(0, 3, "ORG");

    await userEvent.setup().click(screen.getByRole("button", { name: "刪除" }));

    expect(rows()).toEqual([]);
    expect(screen.queryByRole("heading", { name: "已標記清單" })).toBeNull();
  });

  it("draws no selectable text when the source was omitted, only the notice and the chips", () => {
    const record = previewRecord({ text: "原文" }, { text: "input" });
    render(
      panel("character", {
        ...record,
        firstRecord: { columns: ["text"], view: { cells: [{ kind: "omitted" }] } },
      }),
    );

    expect(screen.queryByTestId("sequence-source-text")).toBeNull();
    expect(screen.getByText("這一欄內容太大，無法預覽")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "PER" })).toBeInTheDocument();
  });
});

describe("SequenceTaggingPreview: an item pair", () => {
  function pair(itemNames: string[] = [], props: Partial<LabelPreviewPanelProps> = {}) {
    return (
      <LabelPreviewPanel
        chosen={chosenOf(["sequence_tagging"])}
        record={PAIR_RECORD}
        inputFieldCount={2}
        locale="zh-TW"
        itemNames={itemNames}
        {...props}
      />
    );
  }
  async function markIn(index: number, start: number, end: number, label: string) {
    dragSelect(pairText(index), start, end);
    await userEvent.setup().click(screen.getByRole("button", { name: label }));
  }
  const spansIn = (index: number) =>
    within(pairText(index))
      .queryAllByTestId("sequence-span")
      .map((node) => [node.dataset.label, node.textContent]);

  it("[03-02-S221] stacks the two texts under one 原始文本, each titled, with no segment number", () => {
    render(pair());

    expect(screen.getAllByText("原始文本")).toHaveLength(1);
    expect(itemTitles()).toEqual(["premise", "hypothesis"]);
    expect([pairText(0).textContent, pairText(1).textContent]).toEqual([
      "王小明睡著了",
      "小明今天住在台北",
    ]);
    const [first, second] = screen.getAllByRole("group");
    expect(first).toHaveAccessibleName("premise");
    expect(second).toHaveAccessibleName("hypothesis");
    expect(screen.queryByText(/段落|segment|#?[01]$/i)).toBeNull();
  });

  it("[03-02-S215] marks a range in the second text, from that text's start", async () => {
    render(pair());

    await markIn(1, 6, 8, "LOC");

    expect(spansIn(0)).toEqual([]);
    expect(spansIn(1)).toEqual([["LOC", "台北"]]);
    expect(rows()).toHaveLength(1);
    expect(rows()).toEqual(["LOC台北hypothesis(6, 8)刪除"]);
  });

  it("[03-02-S222] adds nothing and says nothing for a drag across the texts, then marks as usual", async () => {
    render(pair());
    await markIn(0, 0, 3, "PER");

    dragAcross(pairText(0), 4, pairText(1), 2);

    expect(rows()).toHaveLength(1);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByTestId("sequence-span-pending")).toBeNull();
    expect(window.getSelection()?.rangeCount).toBe(0);
    await markIn(1, 0, 2, "PER");
    expect(rows()).toHaveLength(2);
  });

  it("項目對的兩段同起訖不算相交: each text has its own marks, one text still refuses an overlap", async () => {
    render(pair());
    await markIn(0, 0, 2, "PER");

    await markIn(1, 0, 2, "PER");

    expect(rows()).toHaveLength(2);
    expect(screen.queryByRole("alert")).toBeNull();
    dragSelect(pairText(1), 1, 4);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "新圈選範圍與既有標記重疊：PER「小明」，請重新選取。",
    );
    expect(within(pairText(0)).queryByTestId("sequence-span-selection-error")).toBeNull();
  });

  it("兩段同起訖的兩列: deleting one keeps the other, with no duplicate key", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(pair());
    await markIn(0, 0, 2, "PER");
    await markIn(1, 0, 2, "PER");

    const [, second] = screen.getAllByRole("button", { name: "刪除" });
    if (second === undefined) throw new Error("expected two rows");
    await userEvent.setup().click(second);

    expect(spansIn(0)).toEqual([["PER", "王小"]]);
    expect(spansIn(1)).toEqual([]);
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });

  it("改項目對名稱時小標跟著變且標記留著", async () => {
    const { rerender } = render(pair(["premise", "hypothesis"]));
    await markIn(1, 6, 8, "LOC");

    rerender(pair(["premise", "假設"]));
    expect(itemTitles()).toEqual(["premise", "假設"]);
    rerender(pair(["premise", " "]));

    expect(itemTitles()).toEqual(["premise", "hypothesis"]);
    expect(spansIn(1)).toEqual([["LOC", "台北"]]);
    expect(rows()).toEqual(["LOC台北hypothesis(6, 8)刪除"]);
  });

  it("沒有資料集時也是兩塊: the sample in both, 句子 A and 句子 B, both selectable", async () => {
    render(pair([], { record: null }));

    expect(itemTitles()).toEqual(["句子 A", "句子 B"]);
    expect(pairText(0).textContent).toBe("台積電董事長魏哲家今天出席台北產業論壇");
    expect(pairText(1).textContent).toBe("台積電董事長魏哲家今天出席台北產業論壇");
    await markIn(0, 0, 3, "ORG");
    await markIn(1, 0, 3, "ORG");
    expect(rows()).toHaveLength(2);
  });

  it("其中一段是空的: an empty text keeps its title, the other takes a drag", async () => {
    const record = previewRecord(
      { premise: "", hypothesis: "小明今天住在台北" },
      { premise: "input", hypothesis: "input" },
    );
    render(pair([], { record }));

    expect(itemTitles()).toEqual(["premise", "hypothesis"]);
    expect(pairText(0).textContent).toBe("");
    await markIn(1, 0, 2, "PER");
    expect(rows()).toHaveLength(1);
  });

  it("其中一段放不下: a mark in the omitted text is only listed, the other text still works", async () => {
    const record = {
      ...PAIR_RECORD,
      firstRecord: {
        ...PAIR_RECORD.firstRecord,
        view: {
          cells: [
            { kind: "omitted" as const },
            ...(PAIR_RECORD.firstRecord.view?.cells.slice(1) ?? []),
          ],
        },
      },
    };
    const value = {
      shape: "spans" as const,
      value: [{ segment: 0, start: 0, end: 2, label: "PER" }],
    };
    render(pair([], { record, prefill: previewPrefillOf({ sequence_tagging: { value } }) }));

    expect(pairText(0)).toHaveTextContent("這一欄內容太大，無法預覽");
    expect(rows()).toEqual(["PERpremise(0, 2)刪除"]);
    await markIn(1, 0, 2, "PER");
    expect(rows()).toHaveLength(2);
  });

  it("names the text of a pre-annotation past its end", () => {
    const rejected = [
      { column: "spans", segment: 0, start: 6, end: 8, reason: "outOfRange" as const },
    ];
    render(pair(["前提", ""], { prefill: previewPrefillOf({ sequence_tagging: { rejected } }) }));

    expect(screen.getByTestId("sequence-span-prefill-error")).toHaveTextContent(
      "「前提」的預標記 offset (6, 8) 超出文本範圍，已略過該筆。",
    );
  });

  it("titles its parts alike, each 6px above its own part and 12px below the one before", async () => {
    render(panel());
    await mark(0, 2, "PER");

    const titles = ["原始文本", "標籤類型", "已標記清單"].map((name) =>
      screen.getByRole("heading", { level: 5, name }),
    );
    for (const title of titles) {
      expectPreviewTitle(title);
      expect(gapAround(title)).toEqual(["gap-1.5"]);
      expect(gapAround(title.parentElement)).toEqual(["gap-3"]);
    }
  });
});
