/**
 * The settings tab's frame (ui-design §元件樹 SettingsTab, §畫面狀態; spec
 * task-settings 「設定分頁以五個區塊的導覽一次顯示一個區塊」「每個區塊的編輯入口
 * 依角色與任務狀態呈現」「設定分頁不提供成員異動」「設定分頁的載入中與載入失敗」).
 * MSW answers the two reads and only drives the screen states.
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { TaskDetailData } from "@/api/generated/label-suite.schemas";
import { createQueryClient } from "@/app/query-client";
import { server } from "@/test/msw-server";

import { TASK_ID, taskData } from "../task-detail-fixtures.test-helper";
import {
  getSettingsEdit,
  pruneSettingsEdits,
  settingsEditKey,
  startSettingsEdit,
} from "./settings-edit-store";
import {
  detailHandler,
  settingsData,
  settingsError,
  settingsOptionsHandler,
  type SettingsAnswer,
} from "./settings-fixtures.test-helper";
import { storedDataset } from "./basic-info/basic-dataset";
import { SettingsTab } from "./settings-tab";

const KEY = settingsEditKey("tab-1", TASK_ID);
const DETAIL = `/task-management/task-detail?task_id=${TASK_ID}&tab=settings`;

let location = "";
function Probe() {
  const current = useLocation();
  location = `${current.pathname}${current.search}`;
  return null;
}

function renderTab(
  answer: SettingsAnswer = settingsData(),
  task: TaskDetailData = taskData(),
  url = DETAIL,
) {
  server.use(detailHandler(answer).handler, settingsOptionsHandler().handler);
  return renderOver(task, url);
}

/** Renders the tab over the handlers the test has set; `leave` shows another tab, `enter` this one again. */
function renderOver(task: TaskDetailData, url: string) {
  const props = {
    guardLeave: vi.fn((proceed: () => void) => {
      proceed();
    }),
    onRetry: vi.fn(),
    onAccessLoss: vi.fn(),
    notify: vi.fn(),
  };
  const client = createQueryClient();
  const page = (shown: boolean) => (
    <QueryClientProvider client={client}>
      <MemoryRouter useTransitions={false} initialEntries={[url]}>
        {shown ? <SettingsTab task={task} editKey={KEY} {...props} /> : null}
        <Probe />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const view = render(page(true));
  return {
    ...props,
    user: userEvent.setup(),
    leave: () => {
      view.rerender(page(false));
    },
    enter: () => {
      view.rerender(page(true));
    },
  };
}

afterEach(() => {
  pruneSettingsEdits([]);
});

describe("SettingsTab", () => {
  it("設定分頁載入中顯示骨架: skeletons and one 載入中, no value", () => {
    renderTab();

    expect(screen.getByRole("status")).toHaveTextContent("載入中");
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.queryByText(/尚無資料/)).toBeNull();
  });

  it("設定分頁列出五個區塊: the navigation, and only the basics card", async () => {
    renderTab();

    const nav = await screen.findByRole("tablist", { name: "設定區塊" });
    expect(within(nav).getAllByRole("tab")).toHaveLength(5);
    expect(screen.getByRole("heading", { level: 2, name: "基本資料" })).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(1);
  });

  it("switches sections through the leave guard, replacing the URL", async () => {
    const { guardLeave, user } = renderTab();

    await user.click(await screen.findByRole("tab", { name: "審核設定" }));

    expect(guardLeave).toHaveBeenCalledOnce();
    await waitFor(() => {
      expect(location).toBe(`${DETAIL}&section=review`);
    });
  });

  it("不重新掛載也播報: every switch is announced on the same navigation", async () => {
    const { user } = renderTab();
    const nav = await screen.findByRole("tablist", { name: "設定區塊" });

    for (const name of ["抽樣設定", "標記說明"]) {
      await user.click(within(nav).getByRole("tab", { name }));
      expect(await screen.findByText(`已切換到${name}`)).toBeInTheDocument();
      expect(screen.getAllByText(/^已切換到/)).toHaveLength(1);
      expect(within(nav).getByRole("tab", { name })).toHaveFocus();
    }
    expect(screen.getByRole("tablist", { name: "設定區塊" })).toBe(nav);
  });

  it("切區塊不重讀設定: only leaving the tab and coming back reads again, once", async () => {
    const detail = detailHandler(settingsData());
    server.use(detail.handler, settingsOptionsHandler().handler);
    const { user, leave, enter } = renderOver(taskData(), DETAIL);

    await user.click(await screen.findByRole("tab", { name: "抽樣設定" }));
    await screen.findByRole("tabpanel", { name: "抽樣設定" });
    expect(detail.requests()).toHaveLength(1);

    leave();
    enter();
    await waitFor(() => {
      expect(detail.requests()).toHaveLength(2);
    });
    await user.click(await screen.findByRole("tab", { name: "審核設定" }));
    await screen.findByRole("tabpanel", { name: "審核設定" });
    expect(detail.requests()).toHaveLength(2);
  });

  it("五個區塊的編輯入口依角色、對應的權限與任務狀態呈現: a draft's three later sections are open to the leader", async () => {
    const { user } = renderTab(settingsData(), taskData(), `${DETAIL}&section=guideline`);

    for (const name of ["標記說明", "抽樣設定", "審核設定"]) {
      await user.click(await screen.findByRole("tab", { name }));
      const card = await screen.findByRole("tabpanel", { name });
      expect(within(card).getByRole("button", { name: `編輯${name}` })).not.toHaveAttribute(
        "aria-disabled",
      );
      expect(within(card).queryByText("這個區塊尚未開放")).toBeNull();
    }
  });

  it("審核員的設定分頁沒有編輯入口: each section says only the leader edits", async () => {
    const { user } = renderTab(settingsData(), taskData({ roles: ["reviewer"] }));

    for (const name of ["基本資料", "標記設定", "標記說明", "抽樣設定", "審核設定"]) {
      await user.click(await screen.findByRole("tab", { name }));
      const card = await screen.findByRole("tabpanel", { name });
      expect(within(card).queryByRole("button")).toBeNull();
      expect(within(card).getByText("只有專案負責人能編輯")).toBeInTheDocument();
    }
  });

  it("設定分頁不動成員: no member control in any section", async () => {
    const { user } = renderTab();

    for (const name of ["基本資料", "標記設定", "標記說明", "抽樣設定", "審核設定"]) {
      await user.click(await screen.findByRole("tab", { name }));
      expect(screen.queryByText(/成員|加入|邀請|移除成員/)).toBeNull();
    }
  });

  it("載入失敗顯示重試: the tab's error card, and Retry reads the page again", async () => {
    const { onRetry, user } = renderTab(settingsError(500, "INTERNAL_ERROR"));

    expect(await screen.findByText("這個分頁載入失敗")).toBeInTheDocument();
    expect(screen.getByText("其他分頁仍然可以使用。重試會重新載入整個頁面。")).toBeInTheDocument();
    expect(screen.queryByRole("tablist")).toBeNull();
    await user.click(screen.getByRole("button", { name: "重試" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("讀取設定時失去權限: hands the refusal to the page and drops the edit", async () => {
    startSettingsEdit(KEY, {
      section: "basic",
      revision: "r1",
      base: {
        name: "a",
        categoryKeys: [],
        inputTypeKey: null,
        outputTypeKeys: [],
        data: storedDataset(settingsData()),
      },
      draft: {
        name: "b",
        categoryKeys: [],
        inputTypeKey: null,
        outputTypeKeys: [],
        data: storedDataset(settingsData()),
      },
      outcome: null,
    });
    const { onAccessLoss } = renderTab(settingsError(403, "PERMISSION_DENIED"));

    await waitFor(() => {
      expect(onAccessLoss).toHaveBeenCalledOnce();
    });
    expect(getSettingsEdit(KEY)).toBeNull();
    expect(screen.queryByRole("button", { name: "重試" })).toBeNull();
  });
});
