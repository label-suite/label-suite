/**
 * The whole overview (spec task-overview 「概覽依序顯示六塊且不另設階段標示」,
 * 「四張數字卡沒有資料時顯示破折號」, 「概覽只呈現彙總資料」).
 */
import { render, screen, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import type { TaskDetailDataStatus } from "@/api/generated/label-suite.schemas";
import { TEST_API_BASE_URL } from "@/test/envelope-fixtures";
import { server } from "@/test/msw-server";

import { taskData } from "../task-detail-fixtures.test-helper";
import { OverviewTab } from "./overview-tab";

function renderOverview(status: TaskDetailDataStatus = "draft") {
  return render(<OverviewTab task={taskData({ status })} />);
}

/** The order the six blocks appear in, by a mark each block carries. */
function blockOrder(container: HTMLElement): string[] {
  const marks: [string, Element | null][] = [
    ["stepper", container.querySelector("[data-testid='overview-stage-stepper']")],
    ["decision", container.querySelector("[data-testid='overview-decision']")],
    ["metrics", container.querySelector("[data-testid='overview-metrics']")],
    ["pool", container.querySelector("[data-testid='overview-split-summary']")],
    ["nextStep", container.querySelector("[data-testid='next-step-card']")],
    ["rounds", screen.getByRole("heading", { level: 3, name: "試標回合歷程" })],
  ];
  return marks
    .filter((mark): mark is [string, Element] => mark[1] !== null)
    .sort(([, a], [, b]) =>
      a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
    )
    .map(([name]) => name);
}

describe("OverviewTab", () => {
  it("概覽依序顯示六塊 under 任務狀態與執行控制", () => {
    const { container } = renderOverview();

    expect(screen.getByRole("region", { name: "任務狀態與執行控制" })).toBeInTheDocument();
    expect(blockOrder(container)).toEqual([
      "stepper",
      "decision",
      "metrics",
      "pool",
      "nextStep",
      "rounds",
    ]);
  });

  it("草稿任務的概覽: dashes, 總筆數 —, the draft sentence and no round row", () => {
    renderOverview("draft");

    const tiles = screen.getAllByTestId("overview-metric");
    expect(tiles.map((tile) => tile.textContent.endsWith("—"))).toEqual([true, true, true, true]);
    expect(screen.getByTestId("overview-split-summary")).toHaveTextContent("總筆數 —");
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("概覽沒有已完成試標回合那張卡, 執行控制區沒有狀態徽章 and no notes", () => {
    const { container } = renderOverview();

    expect(screen.getAllByTestId("overview-metric")).toHaveLength(4);
    expect(screen.queryByText(/已完成試標回合/)).toBeNull();
    expect(container.querySelectorAll("[data-slot='badge']")).toHaveLength(0);
    expect(screen.queryByText(/已隔離|isolated|已用 \d+ 個回合|正式池 \d+ 筆/)).toBeNull();
  });

  it("概覽不含設定區塊, 概覽不顯示達標條件, 階段進度指示不是權威的標示", () => {
    const { container } = renderOverview("waiting_iaa_confirmation");

    for (const text of [
      /基本資料|標記設定|審核設定|抽樣設定|標記說明/,
      /一致性指標|目標門檻|標準差門檻|最少標記者/,
    ]) {
      expect(container.textContent).not.toMatch(text);
    }
    expect(screen.queryByText(/目前任務階段/)).toBeNull();
    expect(container.querySelector("[data-testid='overview-stage-stepper']")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
  });

  it("兼任標記員的審核員在概覽看不到答案: no other read, and no canary in the overview", async () => {
    const canary = ["GOLD", "CANARY", "6610"].join("-");
    const requests: string[] = [];
    server.events.on("request:start", ({ request }) => {
      requests.push(request.url);
    });
    server.use(
      http.get(`${TEST_API_BASE_URL}/api/v1/*`, () =>
        HttpResponse.json({ data: { guideline: canary, labels: [canary], files: [canary] } }),
      ),
    );

    const { container } = render(
      <OverviewTab
        task={taskData({ status: "waiting_iaa_confirmation", roles: ["reviewer", "annotator"] })}
      />,
    );
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(container.textContent).not.toContain(canary);
    expect(requests).toEqual([]);
    expect(within(container).getByText("只有專案負責人能操作")).toBeInTheDocument();
    server.events.removeAllListeners();
  });
});
