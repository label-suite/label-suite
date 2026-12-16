/**
 * The next-step conditions (spec task-overview 「條件清單的三種圖示附看得見的
 * 文字」): checked with fixed props, since no condition data has a source yet.
 */
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ConditionList } from "./condition-list";

const GROUPS = [
  {
    title: "這個動作需要",
    items: [
      { status: "met", label: "正式標記池有剩餘", value: "80 筆" },
      { status: "unmet", label: "啟用中標記者 ≥ 3", value: "2 位" },
      { status: "reminder", label: "仲裁者", value: "尚未指派" },
    ],
  },
] as const;

describe("ConditionList", () => {
  it("[03-03-S63] 未滿足不用紅色的叉: three rows with visible status words, hidden icons and no error cross", () => {
    render(<ConditionList groups={GROUPS} />);

    const rows = screen.getAllByRole("listitem");
    expect(rows.map((row) => row.getAttribute("data-status"))).toEqual([
      "met",
      "unmet",
      "reminder",
    ]);
    expect(
      rows.map((row) => within(row).getAllByText(/已滿足|未滿足|提醒/)[0]?.textContent),
    ).toEqual(["已滿足", "未滿足", "提醒"]);
    for (const row of rows) {
      const icon = row.querySelector("svg");
      expect(icon).toHaveAttribute("aria-hidden", "true");
    }
    const unmetIcon = rows[1]?.querySelector("svg");
    expect(unmetIcon?.getAttribute("class")).toContain("lucide-circle");
    expect(unmetIcon?.getAttribute("class")).not.toMatch(/lucide-x|text-error|text-destructive/);
    expect(unmetIcon?.getAttribute("class")).toContain("text-muted-foreground");
    expect(rows[0]?.querySelector("svg")?.getAttribute("class")).toContain("lucide-check");
    expect(rows[2]?.querySelector("svg")?.getAttribute("class")).toContain("lucide-info");
    expect(screen.getByText("這個動作需要")).toBeInTheDocument();
    expect(within(rows[1] ?? document.body).getByText("2 位")).toBeInTheDocument();
  });
});
