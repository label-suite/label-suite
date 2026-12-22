/**
 * 「審核指派」 (spec task-members 「審核指派區塊恆為唯讀」「仲裁者有標籤」「爭議池
 * 與例外池兩列唯讀」「沒有啟用中的審核員」).
 */
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { TaskReviewAssignmentsData } from "@/api/generated/label-suite.schemas";

import { assignment } from "./member-fixtures.test-helper";
import { ReviewAssignmentPanel } from "./review-assignment-panel";

function renderPanel(reviewers: TaskReviewAssignmentsData["reviewers"]) {
  render(
    <ReviewAssignmentPanel
      assignments={{ unassignedReviews: 0, reviewers, disputesPending: 0, exceptionsPending: 0 }}
    />,
  );
  // The card and the table's scroll region share the name; the card comes first.
  const [card] = screen.getAllByRole("region", { name: "審核指派" });
  if (card === undefined) throw new Error("no card");
  return card;
}

describe("ReviewAssignmentPanel", () => {
  it("lists each active reviewer's three numbers, tags the arbiter and has no button", () => {
    const panel = renderPanel([
      assignment({ membershipId: "a", name: "林美華" }),
      assignment({ membershipId: "b", name: "陳大文", arbiter: true }),
    ]);

    expect(
      within(panel)
        .getAllByRole("columnheader")
        .map((cell) => cell.textContent),
    ).toEqual(["審核員", "已指派", "待審", "已完成"]);
    const rows = within(panel).getAllByRole("row").slice(1);
    expect(rows.map((row) => row.textContent)).toEqual(["林美華000", "陳大文仲裁000"]);
    expect(within(panel).queryByRole("button")).not.toBeInTheDocument();
    expect(panel).toHaveTextContent("未指派 0 筆");
    expect(panel).toHaveTextContent(
      "審核指派一律由系統自動執行：試標以樣本為單位、正式標記平均分派給被勾選的審核員；此區塊僅呈現結果，不提供手動操作。",
    );
  });

  it("sets its title in the shared card heading (#1176)", () => {
    const panel = renderPanel([]);

    expect(within(panel).getByRole("heading", { level: 2, name: "審核指派" })).toHaveClass(
      "heading-card",
      "text-foreground",
    );
  });

  it("ends with the dispute pool and the final exception pool, in that order", () => {
    const panel = renderPanel([]);
    const text = panel.textContent;

    expect(text.indexOf("爭議池 0 項待仲裁")).toBeGreaterThan(-1);
    expect(text.indexOf("最終例外池 0 項待處置")).toBeGreaterThan(
      text.indexOf("爭議池 0 項待仲裁"),
    );
  });

  it("says there is no active reviewer in one row", () => {
    const panel = renderPanel([]);

    expect(within(panel).getAllByRole("row")).toHaveLength(2);
    expect(panel).toHaveTextContent("還沒有啟用中的審核員。");
  });
});
