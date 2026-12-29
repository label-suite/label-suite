/**
 * The sampling section's view (spec task-settings 「抽樣設定的檢視」「基本資料
 * 重設的抽樣筆數標到下一次儲存抽樣設定」; ui-design §元件樹 SamplingView, E1, W11).
 */
import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { TaskSamplingData } from "@/api/generated/label-suite.schemas";
import { i18n } from "@/lib/i18n";

import { OPTIONS_ZH } from "../../../task-new/task-new-fixtures.test-helper";
import { settingsData, thresholdsData } from "../settings-fixtures.test-helper";
import { SamplingView } from "./sampling-view";

function renderView(
  sampling: Partial<TaskSamplingData> = {},
  reset = false,
  outputTypes: string[] = ["entity_recognition", "sequence_tagging", "free_text"],
) {
  const base = settingsData({ outputTypes });
  render(
    <SamplingView
      options={OPTIONS_ZH}
      detail={settingsData({
        outputTypes,
        sampling: { ...base.sampling, ...sampling },
        resetSettings: reset ? ["samplingValue"] : [],
      })}
    />,
  );
}

function rowLabels(): string[] {
  return screen.getAllByTestId("settings-row-label").map((label) => label.textContent);
}

describe("SamplingView", () => {
  it("shows the sample count, one metric row per output type, then the other rows, and no round row", () => {
    renderView();

    expect(rowLabels()).toEqual([
      "每回合抽樣筆數*必填",
      "實體辨識",
      "序列標註",
      "自由文字",
      "最少標記者數",
      "資料隔離狀態",
      "隔離異動",
    ]);
    expect(screen.getByText("每回合 12 筆")).toBeInTheDocument();
    expect(screen.getByText("已隔離")).toBeInTheDocument();
    expect(screen.getByText("尚無異動")).toBeInTheDocument();
    for (const absent of ["試標回合", "目前判定", "已用試標 / 可進正式", "目標 IAA"]) {
      expect(screen.queryByText(absent)).not.toBeInTheDocument();
    }
  });

  it("writes each output type's metric and threshold in force without any control", () => {
    renderView();

    expect(screen.getAllByTestId("settings-row-value").map((value) => value.textContent)).toEqual([
      "每回合 12 筆",
      "Pairwise Entity-level F1（strict）（目標門檻 0.80）",
      "Krippendorff 單位化 u-α",
      "不適用—由審核員評估",
      "2",
      "已隔離",
      "尚無異動",
    ]);
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });

  it("tags the output type whose threshold was reset and no other row", () => {
    const outputTypes = ["entity_recognition", "relation_identification"];
    renderView(
      { agreementThresholds: thresholdsData(outputTypes, {}, ["entity_recognition"]) },
      false,
      outputTypes,
    );

    const tags = screen.getAllByTestId("sampling-reset-tag");
    expect(tags).toHaveLength(1);
    expect(tags[0]?.closest("[data-testid='settings-row']")).toHaveTextContent(
      "實體辨識Pairwise Entity-level F1（strict）（目標門檻 0.80）已重設為預設值",
    );
  });

  it("adds the small-sample advice below 5", () => {
    renderView({ samplingValue: 3 });

    expect(screen.getByTestId("sampling-small-sample-note")).toHaveTextContent(
      "樣本數過小時，IAA 指標僅為描述性估計，不具統計推論意義。",
    );
  });

  it("已建立的回合顯示實際筆數: the latest round's 20, not the stored 30", () => {
    renderView({ samplingValue: 30, latestRoundItemCount: 20 });

    expect(screen.getByText("每回合 20 筆")).toBeInTheDocument();
    expect(screen.queryByText("每回合 30 筆")).toBeNull();
  });

  it("回到草稿後顯示存著的值", () => {
    renderView({ samplingValue: 30, latestRoundItemCount: null });

    expect(screen.getByText("每回合 30 筆")).toBeInTheDocument();
  });

  it("bases the small-sample advice on the count it shows", () => {
    renderView({ samplingValue: 30, latestRoundItemCount: 3 });

    expect(screen.getByText("每回合 3 筆")).toBeInTheDocument();
    expect(screen.getByTestId("sampling-small-sample-note")).toBeInTheDocument();
  });

  it("gives no advice when only the stored value is small", () => {
    renderView({ samplingValue: 3, latestRoundItemCount: 20 });

    expect(screen.queryByTestId("sampling-small-sample-note")).not.toBeInTheDocument();
  });

  it("has no advice at 5", () => {
    renderView({ samplingValue: 5 });

    expect(screen.queryByTestId("sampling-small-sample-note")).not.toBeInTheDocument();
  });

  describe.each([
    ["zh-TW", "最少標記者數", "只有 1 位標記員時，無法計算標記員之間的一致性（IAA）。"],
    [
      "en",
      "Minimum annotators",
      "With only 1 annotator, agreement between annotators (IAA) can't be computed.",
    ],
  ])("[03-03-S450] 檢視時存著 1 才有說明 (%s)", (language, label, note) => {
    beforeEach(() => i18n.changeLanguage(language));
    afterEach(() => i18n.changeLanguage("zh-TW"));

    /** The value of the row of the minimum annotators. */
    function minimumRow() {
      const row = screen.getByText(label).closest<HTMLElement>("[data-testid='settings-row']");
      if (row === null) throw new Error("no row for the minimum annotators");
      return within(row).getByTestId("settings-row-value");
    }

    it("shows the number alone for the default of 2", () => {
      renderView();

      expect(minimumRow()).toHaveTextContent(/^2$/);
      expect(screen.queryByText(note)).not.toBeInTheDocument();
    });

    it.each([[["single_label"]], [["free_text"]]])(
      "explains 1 under the number for %j",
      (types) => {
        renderView({ minAnnotators: 1 }, false, types);

        expect(minimumRow()).toHaveTextContent(`1${note}`);
        expect(within(minimumRow()).getByText(note)).toBeInTheDocument();
      },
    );
  });

  it("shows the last isolation change with its actor, time and both values", () => {
    renderView({
      isolationEnabled: false,
      isolationLastChange: {
        before: true,
        after: false,
        changedAt: "2026-12-17T03:15:00Z",
        changedBy: { name: "陳小明", deletedCode: null },
      },
    });

    expect(screen.getByText("未隔離")).toBeInTheDocument();
    expect(
      screen.getByText(/^最後異動：陳小明 · \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/),
    ).toBeInTheDocument();
    expect(screen.getByText("已隔離 → 未隔離")).toBeInTheDocument();
  });

  it("names a deleted actor by code, never blank", () => {
    renderView({
      isolationLastChange: {
        before: false,
        after: true,
        changedAt: "2026-12-17T03:15:00Z",
        changedBy: { name: null, deletedCode: "U7" },
      },
    });

    expect(screen.getByText(/最後異動：已刪除的使用者 #U7/)).toBeInTheDocument();
  });

  it("tags the sample count while it was reset and the tag is gone otherwise", () => {
    renderView({}, true);
    expect(screen.getByTestId("sampling-reset-tag")).toHaveTextContent("已重設為預設值");
  });

  it("has no reset tag when nothing was reset", () => {
    renderView();
    expect(screen.queryByTestId("sampling-reset-tag")).not.toBeInTheDocument();
  });
});
