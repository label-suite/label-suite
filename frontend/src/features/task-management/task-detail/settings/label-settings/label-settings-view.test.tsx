/**
 * The label settings in view (ui-design §元件樹 LabelSettingsView, §版面與控制項
 * 對照「標記設定（檢視）」; spec task-settings 「標記設定的檢視固定兩列加每個輸出
 * 類型一列」).
 */
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";

import { OPTIONS_ZH } from "../../../task-new/task-new-fixtures.test-helper";
import { settingsData } from "../settings-fixtures.test-helper";
import { LabelSettingsView } from "./label-settings-view";

function rows() {
  return screen.getAllByTestId("settings-row").map((row) => ({
    label: within(row).getByTestId("settings-row-label").textContent,
    value: within(row).getByTestId("settings-row-value").textContent,
  }));
}

const TREE_TASK = settingsData({
  categories: ["classification"],
  outputTypes: ["multi_label"],
  config: {
    input_type: "single_item",
    outputs: [
      {
        type: "multi_label",
        config: {
          label_options: [
            {
              id: "emotion",
              name: "情緒",
              color: null,
              children: [
                {
                  id: "negative",
                  name: "負向",
                  color: null,
                  children: [{ id: "sad", name: "悲傷", color: null, children: [] }],
                },
              ],
            },
          ],
          max_selections: 2,
          allow_bypass: true,
        },
      },
    ],
  },
});

describe("LabelSettingsView", () => {
  it("標記設定固定兩列加動態列: two fixed rows, then one per output type in order", () => {
    render(
      <LabelSettingsView
        detail={settingsData({ configFileName: "labels.yaml" })}
        options={OPTIONS_ZH}
      />,
    );

    expect(rows()).toEqual([
      { label: "設定檔", value: "labels.yaml" },
      { label: "標記類型", value: "單一標籤、自由文字" },
      { label: "單一標籤*必填", value: "標籤選項：退款，物流" },
      {
        label: "自由文字*必填",
        value: "輸入區說明：請閱讀以下對話 · 作答區說明：請寫下摘要 · 最大字數：200",
      },
    ]);
  });

  it("已發布任務間距過大的舊設定凍結不顯示錯誤: no field, no message", () => {
    render(
      <LabelSettingsView
        detail={settingsData({
          outputTypes: ["single_dimension"],
          config: {
            input_type: "single_item",
            outputs: [
              {
                type: "single_dimension",
                config: { dimension_name: "流暢度", min: 1, max: 6, step: 7, allow_bypass: true },
              },
            ],
          },
        })}
        options={OPTIONS_ZH}
      />,
    );

    expect(screen.getByText(/流暢度/)).toBeInTheDocument();
    expect(document.querySelector("[aria-invalid], input, [role='slider']")).toBeNull();
    expect(document.body.textContent).not.toContain("間距不能大於");
  });

  it("標籤是「設定檔」: no 設定檔版本 anywhere", () => {
    render(
      <LabelSettingsView
        detail={settingsData({ configFileName: "labels.yaml" })}
        options={OPTIONS_ZH}
      />,
    );

    expect(screen.queryByText(/設定檔版本/)).toBeNull();
  });

  it("沒上傳設定檔時那一列是空的: a dash, read as 沒有上傳設定檔", () => {
    render(<LabelSettingsView detail={settingsData()} options={OPTIONS_ZH} />);

    const value = screen.getAllByTestId("settings-row-value")[0];
    expect(within(value ?? document.body).getByText("—")).toHaveAttribute("aria-hidden", "true");
    expect(within(value ?? document.body).getByText("沒有上傳設定檔")).toHaveClass("sr-only");
  });

  it("摘要不含允許跳過: the bypass switch is never worded", () => {
    render(<LabelSettingsView detail={settingsData()} options={OPTIONS_ZH} />);

    expect(screen.queryByText(/允許無法判定/)).toBeNull();
  });

  it("階層標籤用縮排清單: the tree as a list, not in the words", () => {
    render(<LabelSettingsView detail={TREE_TASK} options={OPTIONS_ZH} />);

    const row = screen.getAllByTestId("settings-row")[2];
    expect(
      within(row ?? document.body).getByRole("listitem", { name: "情緒 › 負向 › 悲傷" }),
    ).toBeInTheDocument();
    expect(rows()[2]?.value.startsWith("最多可選數量（0 = 不限）：2")).toBe(true);
  });

  it("[03-03-S149] 一個輸出類型都還沒選: only the two rows, 標記類型 a dash", () => {
    render(
      <LabelSettingsView
        detail={settingsData({
          outputTypes: [],
          config: { input_type: "single_item", outputs: [] },
        })}
        options={OPTIONS_ZH}
      />,
    );

    expect(rows()).toEqual([
      { label: "設定檔", value: "—沒有上傳設定檔" },
      { label: "標記類型", value: "—" },
    ]);
  });

  it("[03-03-S342] 含必填欄位的輸出類型紅星: only the row whose type has a required field carries *必填", () => {
    const options: TaskCreationOptionsData = {
      ...OPTIONS_ZH,
      categories: OPTIONS_ZH.categories.map((category) => ({
        ...category,
        outputTypes: category.outputTypes.map((type) =>
          type.key === "free_text"
            ? {
                ...type,
                settings: {
                  ...type.settings,
                  fields: type.settings.fields.map((field) => ({ ...field, required: false })),
                },
              }
            : type,
        ),
      })),
    };

    render(<LabelSettingsView detail={settingsData()} options={options} />);

    const [, , single, free] = screen.getAllByTestId("settings-row");
    expect(within(single ?? document.body).getByTestId("settings-row-label")).toHaveTextContent(
      "單一標籤*必填",
    );
    // The star is drawn in the error semantic colour (text-error), not left plain.
    expect(within(single ?? document.body).getByText("*")).toHaveClass("text-error");
    expect(within(free ?? document.body).queryByText("*")).toBeNull();
    expect(within(free ?? document.body).getByTestId("settings-row-label").textContent).toBe(
      "自由文字",
    );
  });
});
