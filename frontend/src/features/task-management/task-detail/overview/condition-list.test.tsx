/**
 * The next-step conditions (spec task-overview 「條件清單的三種圖示附看得見的
 * 文字」): checked with fixed props; which rows a task gets is next-step-conditions'.
 */
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ConditionList } from "./condition-list";

const GROUPS = [
  {
    title: "這個動作需要",
    items: [
      { id: "pool", status: "met", label: "正式標記池有剩餘", value: "80 筆" },
      { id: "annotators", status: "unmet", label: "啟用中標記者 ≥ 3", value: "2 位" },
      { id: "arbiter", status: "reminder", label: "仲裁者", value: "尚未指派" },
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

  it("gives every row an id a disabled button can be described by, with its whole text", () => {
    render(
      <>
        <button type="button" disabled aria-describedby="annotators">
          新增試標回合 R1
        </button>
        <ConditionList groups={GROUPS} />
      </>,
    );

    expect(screen.getByRole("button")).toHaveAccessibleDescription(
      /未滿足.*啟用中標記者 ≥ 3.*2 位/,
    );
    expect(screen.getByTestId("condition-group-title")).toHaveTextContent("這個動作需要");
    const text = (id: string) => screen.getAllByTestId(id).map((each) => each.textContent);
    expect(text("condition-status")).toEqual(["已滿足", "未滿足", "提醒"]);
    expect(text("condition-label")).toEqual(["正式標記池有剩餘", "啟用中標記者 ≥ 3", "仲裁者"]);
    expect(text("condition-value")).toEqual(["80 筆", "2 位", "尚未指派"]);
  });
});
