/** The four figures (spec task-overview 「四張數字卡顯示實際的值，沒有值時顯示破折號」). */
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { TaskOverviewData } from "@/api/generated/label-suite.schemas";

import { taskData } from "../task-detail-fixtures.test-helper";
import { emptyOverview, runningOverview, waitingOverview } from "./overview-fixtures.test-helper";
import { overviewModel } from "./overview-model";
import { OverviewMetrics } from "./overview-metrics";

function renderTiles(overview: TaskOverviewData): string[] {
  render(<OverviewMetrics metrics={overviewModel(overview, taskData().viewer).metrics} />);
  return within(screen.getByTestId("overview-metrics"))
    .getAllByTestId("overview-metric")
    .map((tile) => tile.textContent);
}

describe("OverviewMetrics", () => {
  it("非草稿任務沒有回合資料時也不補數字: four tiles in order, each a dash and never a zero", () => {
    expect(renderTiles(emptyOverview("waiting_iaa_confirmation"))).toEqual([
      "目前回合—",
      "最新 IAA—",
      "已用試標—",
      "正式標記池—",
    ]);
    expect(screen.getByTestId("overview-metrics").textContent).not.toMatch(/0|-(?!—)/);
  });

  it("已用試標顯示成分數", () => {
    expect(renderTiles(runningOverview())).toEqual([
      "目前回合R1",
      "最新 IAA—",
      "已用試標20 / 100",
      "正式標記池80",
    ]);
  });

  it("最新 IAA 沒有數值時的寫法: 無法計算", () => {
    expect(renderTiles(waitingOverview())[1]).toBe("最新 IAA無法計算");
  });
});
