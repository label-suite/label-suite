/**
 * The basics editor (ui-design §元件樹 BasicInfoEditor, §版面與控制項對照「基本資料
 * （編輯）」; spec task-settings 「基本資料的編輯只改得到存著的欄位」).
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { TaskSettingsDetailData } from "@/api/generated/label-suite.schemas";

import { OPTIONS_ZH } from "../../../task-new/task-new-fixtures.test-helper";
import type { BasicInfoValues } from "../settings-edit-store";
import { settingsData } from "../settings-fixtures.test-helper";
import { BasicInfoEditor } from "./basic-info-editor";
import { basicValuesOf, type BasicErrors } from "./basic-info-form";

const THREAD = {
  column: "turns",
  text: "utterance",
  speaker: "who",
  turnId: null,
  replyTo: null,
};

function renderEditor(
  detail: TaskSettingsDetailData = settingsData(),
  errors: BasicErrors = {},
  draft: BasicInfoValues = basicValuesOf(detail),
) {
  const onChange = vi.fn();
  render(
    <BasicInfoEditor
      detail={detail}
      options={OPTIONS_ZH}
      draft={draft}
      errors={errors}
      saving={false}
      onChange={onChange}
    />,
  );
  return { onChange, user: userEvent.setup() };
}

describe("BasicInfoEditor", () => {
  it("進編輯時反映存著的任務類型: only the stored choices are selected", () => {
    renderEditor();

    expect(screen.getByRole("checkbox", { name: "分類" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "生成" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "回歸" })).not.toBeChecked();
    expect(screen.getByRole("radio", { name: "單一項目" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "單一標籤" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "自由文字" })).toBeChecked();
    expect(screen.getByLabelText(/任務名稱/)).toHaveValue(settingsData().name);
  });

  it("資料集在編輯狀態不顯示檔案: a dash and the sentence, no upload", () => {
    const { container } = render(
      <BasicInfoEditor
        detail={settingsData()}
        options={OPTIONS_ZH}
        draft={basicValuesOf(settingsData())}
        errors={{}}
        saving={false}
        onChange={vi.fn()}
      />,
    );

    const dataset = screen.getByTestId("dataset-summary-field");
    expect(dataset).toHaveTextContent("—");
    expect(dataset).toHaveTextContent("資料集的檔案清單、追加與移除要等資料集匯入開放後才能使用。");
    expect(container.querySelector("input[type='file']")).toBeNull();
    expect(screen.queryByRole("button", { name: /上傳|移除/ })).toBeNull();
  });

  it("欄位角色表只列存著的欄位: one row per stored column, no data value or type badge", () => {
    renderEditor();

    const table = screen.getByRole("table", { name: "欄位預覽・指定欄位角色" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((row) => within(row).getAllByRole("cell")[0]?.textContent)).toEqual([
      "message",
      "channel",
      "intent",
    ]);
    expect(within(table).getByRole("combobox", { name: "角色：channel" })).toHaveValue("evidence");
    expect(screen.getByText("資料集內容不在平台上，這裡只列欄位名稱與用途。")).toBeInTheDocument();
    expect(within(table).queryByText("字串")).toBeNull();
  });

  it("changes a column's role through onChange", async () => {
    const { onChange, user } = renderEditor();

    await user.selectOptions(screen.getByRole("combobox", { name: "角色：intent" }), "unused");

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        fieldRoles: { message: "input", channel: "evidence", intent: "unused" },
      }),
      "roles",
    );
  });

  it("對話串任務帶出確認區: the tick on and the stored mapping as text", async () => {
    const detail = settingsData({ threadFields: THREAD });
    const { onChange, user } = renderEditor(detail);

    const tick = screen.getByRole("checkbox", { name: "以對話串呈現此輸入欄位" });
    expect(tick).toBeChecked();
    expect(screen.getByTestId("dialogue-mapping-text")).toHaveTextContent("utterance");
    expect(screen.getByTestId("dialogue-mapping-text")).toHaveTextContent("who");

    await user.click(tick);
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ threadEnabled: false }), null);
  });

  it("非對話串任務不顯示確認區", () => {
    renderEditor();

    expect(screen.queryByRole("checkbox", { name: "以對話串呈現此輸入欄位" })).toBeNull();
  });

  it("drops the output types of a category taken off", async () => {
    const { onChange, user } = renderEditor();

    await user.click(screen.getByRole("checkbox", { name: "生成" }));

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        categoryKeys: ["classification"],
        outputTypeKeys: ["single_label"],
      }),
      "selection",
    );
  });

  it("shows each field's message below it, the name marked invalid", () => {
    renderEditor(settingsData(), {
      name: { key: "settings.basic.errors.nameRequired" },
      roles: { key: "settings.basic.errors.listTitleColumn", values: { column: "title" } },
      selection: { key: "settings.basic.errors.selectionIncomplete" },
    });

    const name = screen.getByLabelText(/任務名稱/);
    expect(name).toHaveAttribute("aria-invalid", "true");
    expect(name).toHaveAccessibleDescription(/請輸入任務名稱/);
    expect(
      screen.getByText("清單標題使用的欄位「title」不能改成 Output 或不使用"),
    ).toBeInTheDocument();
    expect(screen.getByText("請至少選擇大分類、輸入類型與輸出類型各一項。")).toBeInTheDocument();
  });

  it("binds the task type's message to its group, marked required and invalid", () => {
    renderEditor(settingsData(), {
      selection: { key: "settings.basic.errors.selectionIncomplete" },
    });

    const group = screen.getByRole("group", { name: /^任務類型/ });
    expect(group).toHaveAccessibleDescription("請至少選擇大分類、輸入類型與輸出類型各一項。");
    expect(group).toHaveAttribute("aria-invalid", "true");
    expect(group).toHaveAttribute("aria-required", "true");
  });

  it("leaves the task type group valid without a message", () => {
    renderEditor();

    const group = screen.getByRole("group", { name: /^任務類型/ });
    expect(group).not.toHaveAttribute("aria-invalid");
    expect(group).toHaveAttribute("aria-required", "true");
  });
});
