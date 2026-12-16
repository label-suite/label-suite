/**
 * The controlled three choices (task-settings-edit design D10; ui-design
 * §元件樹 三組選擇): the value and every change come from the caller, so the
 * settings tab can draw them from its own draft.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { OPTIONS_ZH } from "../task-new-fixtures.test-helper";
import { OutputSelectionFields, type OutputSelectionValue } from "./output-selection-fields";

const NONE: OutputSelectionValue = { categoryKeys: [], inputTypeKey: null, outputTypeKeys: [] };

function renderFields(value: OutputSelectionValue = NONE, inputTypeMessage: string | null = null) {
  const onCategoryKeys = vi.fn();
  const onInputTypeKey = vi.fn();
  const onOutputTypeKeys = vi.fn();
  render(
    <OutputSelectionFields
      options={OPTIONS_ZH}
      value={value}
      inputTypeMessage={inputTypeMessage}
      onCategoryKeys={onCategoryKeys}
      onInputTypeKey={onInputTypeKey}
      onOutputTypeKeys={onOutputTypeKeys}
    />,
  );
  return { user: userEvent.setup(), onCategoryKeys, onInputTypeKey, onOutputTypeKeys };
}

describe("OutputSelectionFields", () => {
  it("shows the caller's value: the chosen chips are selected", () => {
    renderFields({
      categoryKeys: ["classification", "generation"],
      inputTypeKey: "item_pair",
      outputTypeKeys: ["single_label", "free_text"],
    });

    expect(screen.getByRole("checkbox", { name: "分類" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "生成" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "回歸" })).not.toBeChecked();
    expect(screen.getByRole("radio", { name: "項目對" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "單一標籤" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "自由文字" })).toBeChecked();
  });

  it("reports each change to the caller without keeping it", async () => {
    const { user, onCategoryKeys, onInputTypeKey } = renderFields();

    await user.click(screen.getByRole("checkbox", { name: "序列" }));
    await user.click(screen.getByRole("radio", { name: "單一項目" }));

    expect(onCategoryKeys).toHaveBeenCalledWith(["sequence"]);
    expect(onInputTypeKey).toHaveBeenCalledWith("single_item");
    expect(screen.getByRole("checkbox", { name: "序列" })).not.toBeChecked();
  });

  it("replaces the one choice of a single-selection category and keeps the other categories'", async () => {
    const { user, onOutputTypeKeys } = renderFields({
      categoryKeys: ["classification", "generation"],
      inputTypeKey: null,
      outputTypeKeys: ["single_label", "free_text"],
    });

    await user.click(screen.getByRole("radio", { name: "多標籤" }));

    expect(onOutputTypeKeys).toHaveBeenCalledWith(["free_text", "multi_label"]);
  });

  it("asks for a category first while none is chosen", () => {
    renderFields();

    expect(screen.getByText("請先選擇大分類")).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: "單一標籤" })).toBeNull();
  });

  it("shows the input type message under its group", () => {
    renderFields(NONE, "請先選擇輸入類型");

    expect(
      screen.getByRole("radiogroup", { name: "輸入類型（單選）" }),
    ).toHaveAccessibleDescription("請先選擇輸入類型");
  });
});
