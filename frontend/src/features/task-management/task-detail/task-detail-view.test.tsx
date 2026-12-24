/**
 * The task detail's screen for each model (ui-design §畫面狀態; spec
 * task-detail 「任務詳情的載入中顯示骨架」, 「整頁與分頁的載入失敗…」,
 * 「尚未開放的分頁只顯示一句暫時說明」, 「六個分頁依角色出現且順序固定」).
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { TaskDetailData } from "@/api/generated/label-suite.schemas";
import { createQueryClient } from "@/app/query-client";
import { server } from "@/test/msw-server";

import { storedDataset } from "./settings/basic-info/basic-dataset";
import { TASK_ID, TASK_NAME, taskData } from "./task-detail-fixtures.test-helper";
import { renderInRouter } from "./task-detail-render.test-helper";
import {
  getSettingsEdit,
  pruneSettingsEdits,
  settingsEditKey,
  startSettingsEdit,
} from "./settings/settings-edit-store";
import {
  settingsData,
  detailHandler,
  settingsOptionsHandler,
  settingsUrl,
} from "./settings/settings-fixtures.test-helper";
import { envelope, memberUrl, overviewData } from "./members/member-fixtures.test-helper";
import { overviewHandler } from "./overview/overview-fixtures.test-helper";
import { TaskDetailView } from "./task-detail-view";
import type { TaskDetailState } from "./use-task-detail";
import type { TaskDetailTab } from "./use-task-detail-params";

const retryAll = vi.fn();

function ready(task: TaskDetailData = taskData()): TaskDetailState {
  return { kind: "ready", task, retryAll };
}

function renderView(
  detail: TaskDetailState,
  tab: TaskDetailTab = "overview",
  blocked: React.ReactNode = null,
  guardLeave: (proceed: () => void) => void = (proceed) => {
    proceed();
  },
) {
  const onSelectTab = vi.fn();
  renderInRouter(
    <QueryClientProvider client={createQueryClient()}>
      <TaskDetailView
        detail={detail}
        tab={tab}
        onSelectTab={onSelectTab}
        tabHref={(value) => `/task-management/task-detail?task_id=${TASK_ID}&tab=${value}`}
        blocked={blocked}
        settingsKey={settingsEditKey("tab-1", TASK_ID)}
        guardLeave={guardLeave}
        onAccessLoss={vi.fn()}
        notify={vi.fn()}
      />
    </QueryClientProvider>,
  );
  return onSelectTab;
}

beforeEach(() => {
  server.use(overviewHandler().handler);
});

describe("TaskDetailView", () => {
  it("載入中顯示骨架: skeletons, one 載入中 status, no tab, no name and no 尚無資料", () => {
    renderView({ kind: "loading", retryAll });

    expect(screen.getByRole("status")).toHaveTextContent("載入中");
    expect(screen.queryAllByRole("tab")).toEqual([]);
    expect(screen.queryByText(TASK_NAME)).toBeNull();
    expect(screen.queryByText(/尚無資料/)).toBeNull();
    expect(document.querySelectorAll("[data-slot='skeleton']").length).toBeGreaterThan(2);
  });

  it("draws the header, six tabs and the overview's panel for a project leader", () => {
    renderView(ready());

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(TASK_NAME);
    expect(screen.getAllByRole("tab")).toHaveLength(6);
    expect(screen.getByRole("tabpanel", { name: "概覽" })).toBeInTheDocument();
  });

  it("draws the overview in the overview's panel", async () => {
    renderView(ready());

    const panel = screen.getByRole("tabpanel", { name: "概覽" });
    expect(
      await within(panel).findByRole("region", { name: "任務狀態與執行控制" }),
    ).toBeInTheDocument();
  });

  it("管理成員那一格被關掉時分頁仍在", () => {
    const task = taskData();
    renderView(ready({ ...task, viewer: { ...task.viewer, canManageMembers: false } }));

    expect(screen.getByRole("tab", { name: "成員管理" })).toBeInTheDocument();
  });

  it.each(["annotation-progress", "annotation-results", "work-log"] as const)(
    "shows the one temporary sentence on %s, with no button or table",
    (tab) => {
      renderView(ready(), tab);

      const panel = screen.getByRole("tabpanel");
      expect(panel).toHaveTextContent("這個分頁尚未開放，其他分頁可以照常使用。");
      expect(within(panel).queryAllByRole("button")).toEqual([]);
      expect(within(panel).queryAllByRole("table")).toEqual([]);
    },
  );

  it("draws the overview for a reviewer whose URL still names member management", () => {
    renderView(ready(taskData({ roles: ["reviewer"] })), "member-management");

    expect(screen.queryByRole("tab", { name: "成員管理" })).toBeNull();
    expect(screen.getByRole("tab", { name: "概覽" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel", { name: "概覽" })).toBeInTheDocument();
  });

  it("switches tabs through the page's callback, after the leave guard", async () => {
    const user = userEvent.setup();
    const guardLeave = vi.fn((proceed: () => void) => {
      proceed();
    });
    const onSelectTab = renderView(ready(), "overview", null, guardLeave);

    await user.click(screen.getByRole("tab", { name: "工時紀錄" }));

    expect(guardLeave).toHaveBeenCalledOnce();
    expect(onSelectTab).toHaveBeenCalledWith("work-log");
  });

  it("stays on the tab while the leave guard keeps the edit", async () => {
    const user = userEvent.setup();
    const onSelectTab = renderView(ready(), "settings", null, vi.fn());

    await user.click(screen.getByRole("tab", { name: "工時紀錄" }));

    expect(onSelectTab).not.toHaveBeenCalled();
  });

  it.each([
    ["an unchanged", "任務"],
    ["a changed", "改過"],
  ])(
    "keeps %s edit when the selected 設定 tab is clicked again, without asking",
    async (_, name) => {
      const values = {
        name: "任務",
        categoryKeys: [],
        inputTypeKey: null,
        outputTypeKeys: [],
        data: storedDataset(settingsData()),
      };
      const key = settingsEditKey("tab-1", TASK_ID);
      startSettingsEdit(key, {
        section: "basic",
        revision: "r1",
        base: values,
        draft: { ...values, name },
        outcome: null,
      });
      server.use(detailHandler().handler, settingsOptionsHandler().handler);
      const guardLeave = vi.fn((proceed: () => void) => {
        proceed();
      });
      const onSelectTab = renderView(ready(), "settings", null, guardLeave);

      await userEvent.setup().click(screen.getByRole("tab", { name: "設定" }));

      expect(guardLeave).not.toHaveBeenCalled();
      expect(onSelectTab).not.toHaveBeenCalled();
      expect(getSettingsEdit(key)?.draft).toMatchObject({ name });
      pruneSettingsEdits([]);
    },
  );

  it("設定分頁不再是暫時說明: the settings tab draws its sections", async () => {
    server.use(detailHandler().handler, settingsOptionsHandler().handler);
    renderView(ready(), "settings");

    const panel = screen.getByRole("tabpanel", { name: "設定" });
    expect(await within(panel).findByRole("tablist", { name: "設定區塊" })).toBeInTheDocument();
    expect(panel).not.toHaveTextContent("這個分頁尚未開放，其他分頁可以照常使用。");
  });

  it("前往成員管理 in review settings switches to member management through the guard", async () => {
    server.use(
      detailHandler().handler,
      settingsOptionsHandler().handler,
      http.get(settingsUrl("task-review-roster"), () =>
        HttpResponse.json({
          success: true,
          code: "OK",
          message: "Success",
          data: { revision: "r", eligibleReviewers: [] },
          timestamp: "2026-12-17T03:16:00.000Z",
          traceId: "6b2a1c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
        }),
      ),
    );
    const onSelectTab = vi.fn();
    const guardLeave = vi.fn((proceed: () => void) => {
      proceed();
    });
    renderInRouter(
      <QueryClientProvider client={createQueryClient()}>
        <TaskDetailView
          detail={ready()}
          tab="settings"
          onSelectTab={onSelectTab}
          tabHref={(value) => `/task-management/task-detail?task_id=${TASK_ID}&tab=${value}`}
          blocked={null}
          settingsKey={settingsEditKey("tab-1", TASK_ID)}
          guardLeave={guardLeave}
          onAccessLoss={vi.fn()}
          notify={vi.fn()}
        />
      </QueryClientProvider>,
      "/task-management/task-detail?task_id=T&tab=settings&section=review",
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "編輯審核設定" }));

    await user.click(await screen.findByRole("button", { name: "前往成員管理" }));

    expect(guardLeave).toHaveBeenCalled();
    expect(onSelectTab).toHaveBeenCalledWith("member-management");
    pruneSettingsEdits([]);
  });

  it("成員管理分頁不再是暫時說明: member management draws its three cards", async () => {
    server.use(
      http.get(memberUrl("task-member-overview"), () =>
        HttpResponse.json(envelope(overviewData())),
      ),
    );
    renderView(ready(), "member-management");

    const panel = screen.getByRole("tabpanel", { name: "成員管理" });
    expect(await within(panel).findByRole("heading", { name: "審核指派" })).toBeInTheDocument();
    expect(
      within(panel)
        .getAllByRole("heading", { level: 2 })
        .map((heading) => heading.textContent),
    ).toEqual(["加入成員", "目前成員清單", "審核指派"]);
    expect(panel).not.toHaveTextContent("這個分頁尚未開放，其他分頁可以照常使用。");
  });

  it("未開放的分頁不冒充空狀態: work log says the temporary sentence, not an empty state", () => {
    renderView(ready(), "work-log");

    const panel = screen.getByRole("tabpanel", { name: "工時紀錄" });
    expect(panel).toHaveTextContent("這個分頁尚未開放，其他分頁可以照常使用。");
    expect(panel).not.toHaveTextContent(/尚無資料|沒有資料/);
  });

  it("整頁載入失敗顯示重試: 任務詳情 as the h1, no tabs or stage, and Retry reads everything again", async () => {
    const user = userEvent.setup();
    retryAll.mockClear();
    renderView({ kind: "error", retryAll });

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("任務詳情");
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.queryByText("草稿")).toBeNull();
    expect(screen.getByText("任務詳情載入失敗")).toBeInTheDocument();
    expect(screen.getByText("請重試或稍後再回到任務詳情。")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "重試" }));

    expect(retryAll).toHaveBeenCalledOnce();
  });

  it.each(["notFound", "denied"] as const)(
    "draws the page's blocked screen under a fallback header for %s",
    (kind) => {
      const detail: TaskDetailState =
        kind === "notFound"
          ? { kind, taskId: TASK_ID, retryAll }
          : { kind, taskId: TASK_ID, retryAll };
      renderView(detail, "overview", <section aria-label="擋下">擋下的畫面</section>);

      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("任務詳情");
      expect(screen.getByText("擋下的畫面")).toBeInTheDocument();
      expect(screen.queryByRole("tablist")).toBeNull();
      const nav = screen.getByRole("navigation", { name: "頁面路徑" });
      expect(within(nav).queryByText(TASK_ID)).toBeNull();
    },
  );
});
