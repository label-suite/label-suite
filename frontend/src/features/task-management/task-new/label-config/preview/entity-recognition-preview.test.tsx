/**
 * The entity recognition preview (spec task-label-config 「實體辨識預覽兩種順序都支援」).
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { chosenOf, previewRecord } from "../label-config.test-helper";
import type { PreviewRecord } from "../preview-text";
import { LabelPreviewPanel } from "./label-preview-panel";
import { dragSelect } from "./span-previews.test-helper";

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
