/**
 * The guideline view (spec task-settings 「標記說明的檢視分兩個角色」; ui-design
 * §元件樹 GuidelineView): two cards of three rows, the four status words, the
 * 80-character summary and attachment links that open in a new tab.
 */
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { TaskGuidelineData } from "@/api/generated/label-suite.schemas";

import { TASK_ID } from "../../task-detail-fixtures.test-helper";
import { settingsData } from "../settings-fixtures.test-helper";
import { guidelineState, guidelineSummary } from "./guideline-form";
import { GuidelineView } from "./guideline-view";

const PDF = { index: 0, fileName: "rules.pdf", mediaType: "application/pdf", byteSize: 10 };
const PNG = { index: 1, fileName: "map.png", mediaType: "image/png", byteSize: 20 };

function renderView(guideline: Partial<TaskGuidelineData> = {}) {
  const detail = settingsData({
    guideline: {
      versionNo: 2,
      forceGuideline: true,
      annotator: { text: "請標出客戶的意圖。", attachments: [PDF, PNG] },
      reviewer: { text: "", attachments: [] },
      ...guideline,
    },
  });
  render(<GuidelineView detail={detail} taskId={TASK_ID} />);
}

describe("GuidelineView", () => {
  it("draws two role cards of three rows and the force-display row outside them", () => {
    renderView();

    const annotator = screen.getByRole("region", { name: "提供給標記員" });
    const reviewer = screen.getByRole("region", { name: "提供給審核員" });
    for (const card of [annotator, reviewer]) {
      expect(
        within(card)
          .getAllByTestId("settings-row-label")
          .map((row) => row.textContent),
      ).toEqual(["說明內容狀態", "附件清單", "說明內容摘要"]);
    }
    expect(within(annotator).getByText("說明與附件都有")).toBeInTheDocument();
    expect(within(reviewer).getByText("尚無說明")).toBeInTheDocument();
    expect(within(reviewer).getByText("無附件")).toBeInTheDocument();
    expect(within(reviewer).getByText("尚無說明內容")).toBeInTheDocument();
    expect(screen.getByText("開始標記前強制顯示")).toBeInTheDocument();
    expect(screen.getByText("已啟用")).toBeInTheDocument();
  });

  it("links each attachment to its download, opening a new tab and saying so", () => {
    renderView();

    const link = screen.getByRole("link", { name: "rules.pdf（在新分頁開啟）" });
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(link.getAttribute("href")).toMatch(
      new RegExp(`/api/v1/tasks/${TASK_ID}/task-guideline-attachments/2/annotator/0$`),
    );
    expect(screen.getByRole("link", { name: "map.png（在新分頁開啟）" })).toBeInTheDocument();
  });

  it("reads 未啟用 when the guideline is not forced", () => {
    renderView({ forceGuideline: false });

    expect(screen.getByText("未啟用")).toBeInTheDocument();
  });
});

describe("guidelineState", () => {
  it.each([
    ["text", [], "text"],
    ["", [PDF], "files"],
    ["text", [PDF], "both"],
    ["  ", [], "none"],
  ] as const)("reads %j with %j as %s", (text, attachments, state) => {
    expect(guidelineState({ text, attachments: [...attachments] })).toBe(state);
  });
});

describe("guidelineSummary", () => {
  it("keeps up to 80 characters and adds … past them", () => {
    expect(guidelineSummary("字".repeat(80), "…")).toBe("字".repeat(80));
    expect(guidelineSummary("字".repeat(81), "…")).toBe(`${"字".repeat(80)}…`);
    expect(guidelineSummary("", "…")).toBeNull();
  });
});
