/**
 * The tab row (spec task-detail 「六個分頁依角色出現且順序固定」, 「分頁列可以
 * 用方向鍵移動」; ui-design §響應式與 a11y): a tablist of links in a fixed
 * order, member management only for a project leader, arrows that move and
 * switch, and a skeleton of the same height before the roles are known.
 */
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import type { TaskViewerDataRolesItem } from "@/api/generated/label-suite.schemas";

import { renderInRouter } from "./task-detail-render.test-helper";
import { TaskDetailTabs, TaskDetailTabsSkeleton } from "./task-detail-tabs";
import type { TaskDetailTab } from "./use-task-detail-params";
import { TASK_DETAIL_PANEL_ID } from "./visible-tabs";

const SIX = ["概覽", "設定", "成員管理", "標記進度", "標記結果", "工時紀錄"];

function renderTabs(
  roles: TaskViewerDataRolesItem[],
  tab: TaskDetailTab = "overview",
  onSelect = vi.fn(),
) {
  renderInRouter(
    <TaskDetailTabs
      roles={roles}
      tab={tab}
      onSelect={onSelect}
      hrefFor={(value) => `/task-management/task-detail?task_id=T&tab=${value}`}
    />,
  );
  return onSelect;
}

function names(): string[] {
  return screen.getAllByRole("tab").map((each) => each.textContent);
}

describe("TaskDetailTabs", () => {
  it("分頁依固定順序排列: six tabs for a project leader, the current one selected", () => {
    renderTabs(["project_leader"]);

    expect(screen.getByRole("tablist", { name: "任務詳情分頁" })).toBeInTheDocument();
    expect(names()).toEqual(SIX);
    expect(screen.getByRole("tab", { name: "概覽" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "概覽" })).toHaveAttribute(
      "aria-controls",
      TASK_DETAIL_PANEL_ID,
    );
  });

  it("審核員只看到五個分頁", () => {
    renderTabs(["reviewer"]);

    expect(names()).toEqual(SIX.filter((name) => name !== "成員管理"));
  });

  it("同一人有多個角色看得到六個分頁", () => {
    renderTabs(["project_leader", "reviewer"]);

    expect(names()).toEqual(SIX);
  });

  it("方向鍵可以移動分頁: right moves to the next tab and switches, wrapping at the end", async () => {
    const user = userEvent.setup();
    const onSelect = renderTabs(["project_leader"], "work-log");

    screen.getByRole("tab", { name: "工時紀錄" }).focus();
    await user.keyboard("{ArrowRight}");

    expect(screen.getByRole("tab", { name: "概覽" })).toHaveFocus();
    expect(onSelect).toHaveBeenLastCalledWith("overview");
  });

  it("switches in place on a click and keeps each tab's address as its href", async () => {
    const user = userEvent.setup();
    const onSelect = renderTabs(["project_leader"]);

    const settings = screen.getByRole("tab", { name: "設定" });
    expect(settings).toHaveAttribute("href", "/task-management/task-detail?task_id=T&tab=settings");
    await user.click(settings);

    expect(onSelect).toHaveBeenCalledWith("settings");
  });

  it("keeps focus on the tab switched to, in the same row", async () => {
    function Row() {
      const [tab, setTab] = useState<TaskDetailTab>("overview");
      return (
        <TaskDetailTabs
          roles={["project_leader"]}
          tab={tab}
          onSelect={setTab}
          hrefFor={(value) => `/task-management/task-detail?task_id=T&tab=${value}`}
        />
      );
    }
    const user = userEvent.setup();
    renderInRouter(<Row />);
    const settings = screen.getByRole("tab", { name: "設定" });
    screen.getByRole("tab", { name: "概覽" }).focus();
    await user.keyboard("{ArrowRight}");

    expect(settings).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "設定" })).toBe(settings);
    expect(settings).toHaveFocus();
  });

  it("does not take focus on a mount that no switch asked for", () => {
    renderTabs(["project_leader"], "settings");

    expect(document.body).toHaveFocus();
  });

  it("is a skeleton of the same row without any tab before the roles are known", () => {
    renderInRouter(<TaskDetailTabsSkeleton />);

    expect(screen.queryAllByRole("tab")).toEqual([]);
    expect(document.querySelectorAll("[data-slot='skeleton']").length).toBeGreaterThan(0);
  });
});
