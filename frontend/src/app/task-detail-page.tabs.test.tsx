/**
 * The task detail as a workspace tab (spec task-detail 「任務詳情是一種以完整
 * 檢視狀態去重的工作頁籤」; workspace-tabs 「帶回合數的參數值選出帶數字的小標籤」).
 */
import { act, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  TASK_NAME,
  taskData,
} from "@/features/task-management/task-detail/task-detail-fixtures.test-helper";

import {
  DETAIL_URL,
  activeTabName,
  answerTask,
  currentRouter,
  openAt,
  tabNames,
} from "./task-detail-page.test-helper";

describe("the task detail's workspace tab", () => {
  it("階段小標跟著網址的階段: official, r2 and none are three tabs with three chips", async () => {
    answerTask(taskData());
    openAt(`${DETAIL_URL}&ap_stage=official`);
    await screen.findByRole("heading", { level: 1, name: TASK_NAME });

    // Each address is opened from another page, as a link elsewhere would.
    for (const [url, title] of [
      [`${DETAIL_URL}&ap_stage=r2`, `試標 R2 ${TASK_NAME}`],
      [DETAIL_URL, `詳情 ${TASK_NAME}`],
    ] as const) {
      await act(() => currentRouter().navigate("/dashboard/dashboard"));
      await screen.findByRole("heading", { level: 1, name: "儀表板" });
      await act(() => currentRouter().navigate(url));
      await waitFor(() => {
        expect(activeTabName()).toBe(title);
      });
    }

    const detailTabs = tabNames().filter((name) => name !== "儀表板");
    expect(detailTabs).toHaveLength(3);
    expect(new Set(detailTabs)).toEqual(
      new Set([`正式 ${TASK_NAME}`, `試標 R2 ${TASK_NAME}`, `詳情 ${TASK_NAME}`]),
    );
  });

  it("在任務詳情頁時任務管理是目前位置", async () => {
    answerTask(taskData());

    openAt(DETAIL_URL);
    await screen.findByRole("heading", { level: 1, name: TASK_NAME });

    expect(screen.getByRole("link", { name: "任務管理", current: "page" })).toBeInTheDocument();
    expect(
      screen.getAllByRole("link").filter((link) => link.getAttribute("aria-current") === "page"),
    ).toHaveLength(1);
  });
});
