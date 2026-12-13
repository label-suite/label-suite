/**
 * The sequence tagging preview (spec task-label-config 「序列標註預覽的圈選」
 * 「選取吸附只影響落點」).
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { chosenOf, defaultValues, previewRecord } from "../label-config.test-helper";
import type { PreviewRecord } from "../preview-text";
import { LabelPreviewPanel } from "./label-preview-panel";
import { dragSelect } from "./span-previews.test-helper";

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
