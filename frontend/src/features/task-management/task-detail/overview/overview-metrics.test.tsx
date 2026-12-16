/** The four figures (spec task-overview 「四張數字卡沒有資料時顯示破折號」). */
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { overviewModel } from "./overview-model";
import { OverviewMetrics } from "./overview-metrics";

describe("OverviewMetrics", () => {
  it("概覽顯示四張數字卡: four tiles in order, each value a dash and never a zero", () => {
    const { metrics } = overviewModel("waiting_iaa_confirmation", {
      roles: ["project_leader"],
      canEditSettings: true,
      canManageMembers: true,
      canManageLifecycle: false,
    });
    render(<OverviewMetrics metrics={metrics} />);

    const tiles = within(screen.getByTestId("overview-metrics")).getAllByTestId("overview-metric");
    expect(tiles.map((tile) => tile.textContent)).toEqual([
      "目前回合—",
      "最新 IAA—",
      "已用試標—",
      "正式標記池—",
    ]);
    expect(screen.getByTestId("overview-metrics").textContent).not.toMatch(/0|-(?!—)/);
  });
});
