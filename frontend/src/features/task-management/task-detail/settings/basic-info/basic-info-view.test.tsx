/**
 * The basics in view (ui-design §元件樹 BasicInfoView, §版面與控制項對照「基本
 * 資料（檢視）」; spec task-settings 「基本資料的檢視依序六列且必填有紅星」).
 */
import { act, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";
import { formatLocalDateTime } from "@/lib/date";
import { i18n } from "@/lib/i18n";

import { OPTIONS_ZH } from "../../../task-new/task-new-fixtures.test-helper";
import { settingsData } from "../settings-fixtures.test-helper";
import { BasicInfoView } from "./basic-info-view";

/** The options with every name marked, so nothing can be written into the code. */
const CANARY: TaskCreationOptionsData = {
  ...OPTIONS_ZH,
  categories: OPTIONS_ZH.categories.map((category) => ({
    ...category,
    name: `CANARY-${category.key}`,
    outputTypes: category.outputTypes.map((type) => ({ ...type, name: `CANARY-${type.key}` })),
  })),
  inputTypes: OPTIONS_ZH.inputTypes.map((type) => ({ ...type, name: `CANARY-${type.key}` })),
};

function rows(): { label: string; value: string }[] {
  return screen.getAllByTestId("settings-row").map((row) => ({
    label: within(row).getByTestId("settings-row-label").textContent,
    value: within(row).getByTestId("settings-row-value").textContent,
  }));
}

describe("BasicInfoView", () => {
  it("[03-03-S93] 基本資料的檢視只顯示筆數: six rows in order, the dataset's total and no file name", () => {
    const detail = settingsData({ totalItemCount: 1698 });
    render(<BasicInfoView detail={detail} options={OPTIONS_ZH} />);

    expect(rows()).toEqual([
      { label: "任務名稱*必填", value: detail.name },
      {
        label: "任務類型*必填",
        value: "大分類：分類、生成；輸入類型：單一項目；輸出類型：單一標籤、自由文字",
      },
      { label: "資料集*必填", value: "1,698 筆" },
      { label: "建立者", value: "王小明" },
      { label: "建立時間", value: formatLocalDateTime(detail.createdAt) },
      { label: "最近更新時間", value: formatLocalDateTime(detail.updatedAt) },
    ]);
    expect(screen.queryByText(/\.json/)).toBeNull();
  });

  it("writes the total in English too", async () => {
    await act(() => i18n.changeLanguage("en"));
    try {
      render(
        <BasicInfoView detail={settingsData({ totalItemCount: 1698 })} options={OPTIONS_ZH} />,
      );
      expect(rows()[2]).toEqual({ label: "Dataset*required", value: "1,698 items" });
    } finally {
      await act(() => i18n.changeLanguage("zh-TW"));
    }
  });

  it("沒有資料集的草稿: the dataset row is a dash", () => {
    render(<BasicInfoView detail={settingsData({ totalItemCount: null })} options={OPTIONS_ZH} />);

    expect(rows()[2]?.value).toBe("—");
  });

  it("任務類型寫出三組選擇: every name comes from the options", () => {
    render(<BasicInfoView detail={settingsData()} options={CANARY} />);

    expect(rows()[1]?.value).toBe(
      "大分類：CANARY-classification、CANARY-generation；輸入類型：CANARY-single_item；輸出類型：CANARY-single_label、CANARY-free_text",
    );
  });

  it("必填星號在檢視狀態也要有: three red stars, hidden from screen readers, with 必填 read instead", () => {
    render(<BasicInfoView detail={settingsData()} options={OPTIONS_ZH} />);

    const stars = screen.getAllByText("*");
    expect(stars).toHaveLength(3);
    for (const star of stars) expect(star).toHaveAttribute("aria-hidden", "true");
    expect(screen.getAllByText("必填")).toHaveLength(3);
  });

  it("names a deleted creator by the short code", () => {
    render(
      <BasicInfoView
        detail={settingsData({ createdBy: { name: null, deletedCode: "ab12cd" } })}
        options={OPTIONS_ZH}
      />,
    );

    expect(rows()[3]?.value).toBe("已刪除的使用者 #ab12cd");
  });

  it("writes a dash for a choice with nothing chosen", () => {
    render(
      <BasicInfoView
        detail={settingsData({ outputTypes: [], categories: [] })}
        options={OPTIONS_ZH}
      />,
    );

    expect(rows()[1]?.value).toBe("大分類：—；輸入類型：單一項目；輸出類型：—");
  });
});
