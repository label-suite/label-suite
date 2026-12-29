/**
 * The entity recognition preview (spec task-label-config 「實體辨識預覽兩種順序都支援」).
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { UNLISTED_COLOR } from "@/components/answer-controls/entity-palette";

import { chosenOf, previewPrefillOf, previewRecord } from "../label-config.test-helper";
import type { PreviewRecord } from "../preview-text";
import { LabelPreviewPanel } from "./label-preview-panel";
import {
  dragAcross,
  dragSelect,
  expectPreviewTitle,
  gapAround,
  PAIR_RECORD,
  pairText,
} from "./span-previews.test-helper";

function renderEntity(
  record: PreviewRecord | null = previewRecord({ text: "服務很好但價格太高" }, { text: "input" }),
) {
  render(
    <LabelPreviewPanel
      chosen={chosenOf(["entity_recognition"])}
      record={record}
      inputFieldCount={1}
      locale="zh-TW"
    />,
  );
  return { user: userEvent.setup(), text: () => screen.getByTestId("sequence-source-text") };
}

const rows = () => screen.queryAllByRole("listitem").map((row) => row.textContent);

describe("EntityRecognitionPreview", () => {
  it("[03-02-S87] adds an entity at once when a type is active", async () => {
    const { user, text } = renderEntity();

    await user.click(screen.getByRole("button", { name: "aspect" }));
    dragSelect(text(), 0, 2);

    expect(rows()).toEqual(["aspect服務(0, 2)刪除"]);
    expect(screen.getByRole("heading", { name: "已標記實體" })).toBeInTheDocument();
  });

  it("[03-02-S88] keeps a drag highlighted without any nudge until a type is pressed", async () => {
    const { user, text } = renderEntity();

    dragSelect(text(), 0, 2);

    expect(screen.getByTestId("sequence-span-pending")).toHaveTextContent("服務");
    expect(rows()).toEqual([]);
    expect(screen.queryByRole("alert")).toBeNull();
    await user.click(screen.getByRole("button", { name: "target" }));
    expect(rows()).toEqual(["target服務(0, 2)刪除"]);
  });

  it("[03-02-S89] replaces an unclassified highlight with the new drag", () => {
    const { text } = renderEntity();

    dragSelect(text(), 0, 2);
    dragSelect(text(), 5, 7);

    const pending = screen.getAllByTestId("sequence-span-pending");
    expect(pending.map((piece) => piece.textContent)).toEqual(["價格"]);
  });

  it("[03-02-S90] keeps the type active after adding, and uses it for the next drag", async () => {
    const { user, text } = renderEntity();
    await user.click(screen.getByRole("button", { name: "aspect" }));
    dragSelect(text(), 0, 2);

    dragSelect(text(), 5, 7);

    expect(rows()).toEqual(["aspect服務(0, 2)刪除", "aspect價格(5, 7)刪除"]);
    expect(screen.getByRole("button", { name: "aspect" })).toHaveAttribute("aria-pressed", "true");
  });

  it("turns the active type off when it is pressed again", async () => {
    const { user } = renderEntity();
    const aspect = screen.getByRole("button", { name: "aspect" });

    await user.click(aspect);
    await user.click(aspect);

    expect(aspect).toHaveAttribute("aria-pressed", "false");
  });

  it("draws no selectable text when the source was omitted", () => {
    const record = previewRecord({ text: "原文" }, { text: "input" });
    renderEntity({ ...record, firstRecord: { columns: ["text"], view: null } });

    expect(screen.queryByTestId("sequence-source-text")).toBeNull();
    expect(screen.getByText("這一欄內容太大，無法預覽")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "target" })).toBeInTheDocument();
  });
});

describe("EntityRecognitionPreview: a type that is not in the settings", () => {
  const TEXT = "服務很好但價格太高";
  const span = (start: number, end: number, label: string) => ({
    segment: null,
    start,
    end,
    text: TEXT.slice(start, end),
    label,
  });
  const prefill = previewPrefillOf({
    entity_recognition: {
      value: { shape: "spans", value: [span(0, 2, "BODY"), span(5, 7, "SYMP")] },
    },
  });
  function panel(added: { name: string; color: string }[] = []) {
    const [type] = chosenOf(["entity_recognition"]);
    if (type === undefined) throw new Error("expected entity recognition");
    const { entities } = type.settings;
    if (!Array.isArray(entities)) throw new Error("expected entity types");
    const own: readonly unknown[] = entities;
    return (
      <LabelPreviewPanel
        chosen={chosenOf(["entity_recognition"], {
          entity_recognition: { ...type.settings, entities: [...own, ...added] },
        })}
        record={previewRecord({ text: TEXT }, { text: "input" })}
        inputFieldCount={1}
        locale="zh-TW"
        prefill={prefill}
      />
    );
  }
  /** The colour of each mark in the text and of its name in the list. */
  const colors = () => ({
    text: screen
      .getAllByTestId("sequence-span")
      .map((mark) => mark.style.getPropertyValue("--span-color")),
    list: screen
      .getAllByRole("listitem")
      .map((row) =>
        row.querySelector<HTMLElement>("[style]")?.style.getPropertyValue("--badge-color"),
      ),
  });
  const types = () =>
    screen
      .getAllByRole("button", { pressed: false })
      .map((button) => button.textContent)
      .filter((name) => name !== "無法判定 (Bypass)");

  it("類型不在設定裡: one grey in the text and in the list, the names written out, no type added", () => {
    render(panel());

    expect(colors()).toEqual({
      text: [UNLISTED_COLOR, UNLISTED_COLOR],
      list: [UNLISTED_COLOR, UNLISTED_COLOR],
    });
    expect(rows()).toEqual(["BODY服務(0, 2)刪除", "SYMP價格(5, 7)刪除"]);
    expect(types()).toEqual(["target", "aspect", "opinion"]);
  });

  it("後來加了那個類型: its marks take its colour at once, the other type's stay grey", () => {
    const { rerender } = render(panel());

    rerender(panel([{ name: "BODY", color: "#10B981" }]));

    const expected = ["var(--data-entity-2)", UNLISTED_COLOR];
    expect(colors()).toEqual({ text: expected, list: expected });
  });
});

describe("EntityRecognitionPreview: an item pair", () => {
  function renderPair(
    record = PAIR_RECORD,
    prefill?: ReturnType<typeof previewPrefillOf>,
    snap = "character",
  ) {
    const [type] = chosenOf(["entity_recognition"]);
    if (type === undefined) throw new Error("expected entity recognition");
    render(
      <LabelPreviewPanel
        chosen={chosenOf(["entity_recognition"], {
          entity_recognition: { ...type.settings, snap_unit: snap },
        })}
        record={record}
        inputFieldCount={2}
        locale="en"
        prefill={prefill}
      />,
    );
    return userEvent.setup();
  }
  const pending = () => screen.queryAllByTestId("sequence-span-pending");

  it("[03-02-S220] makes an entity in the second text; the same characters in the first stay unmarked", async () => {
    const user = renderPair();

    dragSelect(pairText(1), 0, 2);
    await user.click(screen.getByRole("button", { name: "target" }));

    expect(rows()).toEqual(["target小明hypothesis(0, 2)刪除"]);
    expect(within(pairText(1)).getByTestId("sequence-span")).toHaveTextContent("小明");
    expect(within(pairText(0)).queryByTestId("sequence-span")).toBeNull();
  });

  it("在另一塊圈新的取代前一塊的反白", () => {
    renderPair();
    dragSelect(pairText(0), 0, 3);

    dragSelect(pairText(1), 6, 8);

    expect(pending().map((piece) => piece.textContent)).toEqual(["台北"]);
    expect(pairText(1)).toContainElement(pending()[0] ?? null);
  });

  it("跨塊拖曳不影響之前的反白 nor the active type", async () => {
    const user = renderPair();
    dragSelect(pairText(0), 0, 3);

    dragAcross(pairText(0), 4, pairText(1), 2);

    expect(pending().map((piece) => piece.textContent)).toEqual(["王小明"]);
    const aspect = screen.getByRole("button", { name: "aspect" });
    await user.click(aspect);
    dragAcross(pairText(0), 4, pairText(1), 2);
    expect(aspect).toHaveAttribute("aria-pressed", "true");
    expect(rows()).toHaveLength(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("snaps to the words of the text the drag was made in", async () => {
    const record = previewRecord(
      { premise: "a bb ccc", hypothesis: "hello brave world" },
      { premise: "input", hypothesis: "input" },
    );
    const user = renderPair(record, undefined, "word");

    dragSelect(pairText(1), 7, 9);
    await user.click(screen.getByRole("button", { name: "target" }));

    expect(rows()[0]).toContain("brave");
    expect(rows()[0]).toContain("(6, 11)");
  });

  it("names the text of a pre-annotation past its end", () => {
    renderPair(
      PAIR_RECORD,
      previewPrefillOf({
        entity_recognition: {
          rejected: [{ column: "spans", segment: 1, start: 6, end: 20, reason: "outOfRange" }],
        },
      }),
    );

    expect(screen.getByTestId("sequence-span-prefill-error")).toHaveTextContent(
      "「hypothesis」的預標記 offset (6, 20) 超出文本範圍，已略過該筆。",
    );
  });
});

describe("EntityRecognitionPreview: the same entity twice", () => {
  const pressed = (name: string) => screen.getByRole("button", { name }).ariaPressed;

  it("完全相同的實體再圈一次不新增: no second row, no error, the type stays active", async () => {
    const { user, text } = renderEntity();
    await user.click(screen.getByRole("button", { name: "aspect" }));

    dragSelect(text(), 0, 2);
    dragSelect(text(), 0, 2);

    expect(rows()).toEqual(["aspect服務(0, 2)刪除"]);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(pressed("aspect")).toBe("true");
  });

  it("先圈再選類型時重複的實體不新增: the highlight goes and the type becomes active", async () => {
    const { user, text } = renderEntity();
    const aspect = screen.getByRole("button", { name: "aspect" });
    await user.click(aspect);
    dragSelect(text(), 0, 2);
    await user.click(aspect);

    dragSelect(text(), 0, 2);
    await user.click(aspect);

    expect(rows()).toEqual(["aspect服務(0, 2)刪除"]);
    expect(screen.queryByTestId("sequence-span-pending")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(pressed("aspect")).toBe("true");
  });

  it("不同類型或部分重疊的實體照舊新增", async () => {
    const { user, text } = renderEntity();
    await user.click(screen.getByRole("button", { name: "aspect" }));
    dragSelect(text(), 0, 2);
    await user.click(screen.getByRole("button", { name: "target" }));
    dragSelect(text(), 0, 2);
    await user.click(screen.getByRole("button", { name: "aspect" }));

    dragSelect(text(), 1, 3);

    expect(rows()).toEqual([
      "aspect服務(0, 2)刪除",
      "target服務(0, 2)刪除",
      "aspect務很(1, 3)刪除",
    ]);
  });

  it("adds the same offsets once in each text of an item pair", async () => {
    render(
      <LabelPreviewPanel
        chosen={chosenOf(["entity_recognition"])}
        record={PAIR_RECORD}
        inputFieldCount={2}
        locale="zh-TW"
      />,
    );
    await userEvent.setup().click(screen.getByRole("button", { name: "aspect" }));

    for (const index of [0, 1, 0, 1]) dragSelect(pairText(index), 0, 2);

    expect(rows()).toEqual(["aspect王小premise(0, 2)刪除", "aspect小明hypothesis(0, 2)刪除"]);
  });

  it("titles its parts alike, each 6px above its own part and 12px below the one before", async () => {
    const { user, text } = renderEntity();
    dragSelect(text(), 0, 2);
    await user.click(screen.getByRole("button", { name: "target" }));

    for (const name of ["實體類型", "已標記實體"]) {
      const title = screen.getByRole("heading", { level: 5, name });
      expectPreviewTitle(title);
      expect(gapAround(title)).toEqual(["gap-1.5"]);
      expect(gapAround(title.parentElement)).toEqual(["gap-3"]);
    }
  });
});
