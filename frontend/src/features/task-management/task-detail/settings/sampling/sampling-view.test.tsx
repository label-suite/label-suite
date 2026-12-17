/**
 * The sampling section's view (spec task-settings 「抽樣設定的檢視」「基本資料
 * 重設的抽樣筆數標到下一次儲存抽樣設定」; ui-design §元件樹 SamplingView, E1, W11).
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { TaskSamplingData } from "@/api/generated/label-suite.schemas";

import { settingsData } from "../settings-fixtures.test-helper";
import { SamplingView } from "./sampling-view";

function renderView(sampling: Partial<TaskSamplingData> = {}, reset = false) {
  const base = settingsData();
  render(
    <SamplingView
      detail={settingsData({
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
  it("shows the four rows in order and none of the round rows or metric list", () => {
    renderView();

    expect(rowLabels()).toEqual([
      "每回合抽樣筆數*必填",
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

  it("adds the small-sample advice below 5", () => {
    renderView({ samplingValue: 3 });

    expect(screen.getByTestId("sampling-small-sample-note")).toHaveTextContent(
      "樣本數過小時，IAA 指標僅為描述性估計，不具統計推論意義。",
    );
  });

  it("has no advice at 5", () => {
    renderView({ samplingValue: 5 });

    expect(screen.queryByTestId("sampling-small-sample-note")).not.toBeInTheDocument();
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
