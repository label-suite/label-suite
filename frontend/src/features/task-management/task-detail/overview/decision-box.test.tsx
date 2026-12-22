/** The decision box (spec task-overview 「判定框依任務狀態說明現況」). */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DecisionBox } from "./decision-box";

describe("DecisionBox", () => {
  it("草稿任務的判定框: the sentence and its line", () => {
    render(
      <DecisionBox
        title={{ key: "overview.decision.draft.title" }}
        description={{ key: "overview.decision.draft.description" }}
      />,
    );

    expect(screen.getByText("尚未建立試標回合")).toBeInTheDocument();
    expect(
      screen.getByText("先建立第一個試標回合，確認一致性門檻是否合理，再決定是否進入正式標記。"),
    ).toBeInTheDocument();
  });

  it.each([
    ["dryRun", "試標回合進行中，全員送出後進入等待 IAA 確認"],
    ["waitingIaa", "試標回合已結束，請決定下一步"],
    ["official", "正式標記進行中"],
    ["completed", "正式標記已完成"],
  ])("沒有回合資料時判定框不帶數字 (%s)", (key, title) => {
    const { container } = render(
      <DecisionBox
        title={{ key: `overview.decision.${key}.title` }}
        description={{ key: `overview.decision.${key}.description` }}
      />,
    );

    expect(screen.getByText(title)).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/R\d|\d+ 筆/);
  });

  it.each([
    ["dryRunRound", { round: 2 }, "R2 進行中，全員送出後進入等待 IAA 確認"],
    ["iaaComputing", undefined, "IAA 計算中"],
    ["iaaFailed", undefined, "IAA 計算失敗"],
    ["undetermined", { round: 2 }, "R2 尚無法判定是否達標"],
    ["officialCount", { count: 80 }, "正式標記進行中，共 80 筆"],
    ["completedCount", { count: 80 }, "正式標記已完成，共 80 筆"],
  ])("判定框依最新回合說明現況 (%s)", (key, values, title) => {
    const { container } = render(
      <DecisionBox
        title={{ key: `overview.decision.${key}.title`, values }}
        description={{ key: "overview.decision.waitingIaa.description" }}
      />,
    );

    expect(screen.getByText(title)).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/已達標|未達標|\{\{/);
  });
});
