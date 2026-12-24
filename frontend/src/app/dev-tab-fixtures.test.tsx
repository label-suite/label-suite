/**
 * The tab fixtures inside the real shell (workspace-tabs task 6.1; design D4,
 * D7, D9): they report task names, unsaved changes and their own
 * confirmation, draw both blocked screens and report them, keep the expanded
 * section out of the URL, write `page`, and show the last content first when
 * a tab comes back. A memory router over the real fixture routes; MSW
 * answers the session; nothing of this project is mocked.
 */
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { StrictMode } from "react";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  clearWorkspaceTabs,
  getWorkspaceTabsSnapshot,
  loadWorkspaceTabs,
} from "@/features/app-shell";
import { server } from "@/test/msw-server";
import { CURRENT_SESSION_URL, SPEC_MEMBER, sessionBody } from "@/test/session-fixtures";

import {
  devTabFixtureRoutes,
  registerDevTabFixtureText,
} from "@/pages/dev-tab-fixtures/fixture-routes";
import {
  hideFixtureName,
  removeFixtureTask,
  resetFixtureTasks,
  revokeFixtureTask,
} from "@/pages/dev-tab-fixtures/fixture-store";

import { AppRoot } from "./app-root";
import { AppShellLayout } from "./app-shell-layout";
import { AppProviders } from "./providers";
import { createQueryClient } from "./query-client";

const DETAIL = "/dev/tabs/tasks/T-1001/detail";
const WORKSPACE = "/dev/tabs/tasks/T-1001/workspace?mode=annotate";

let current: ReturnType<typeof createMemoryRouter> | undefined;

function openAt(path: string) {
  current = createMemoryRouter(
    [
      {
        element: <AppRoot />,
        children: [{ element: <AppShellLayout />, children: devTabFixtureRoutes() }],
      },
    ],
    { initialEntries: [path] },
  );
  // StrictMode as in src/main.tsx: its double-run effects re-register a page's confirmation.
  render(
    <StrictMode>
      <AppProviders client={createQueryClient()}>
        <RouterProvider useTransitions={false} router={current} />
      </AppProviders>
    </StrictMode>,
  );
  return current;
}

function url(): string {
  const location = current?.state.location;
  return location === undefined ? "" : location.pathname + location.search;
}

async function visit(path: string): Promise<void> {
  await act(async () => {
    await current?.navigate(path);
  });
}

async function tabTitles(): Promise<string[]> {
  const list = await screen.findByRole("tablist", { name: "工作頁籤" });
  return within(list)
    .getAllByRole("tab")
    .map((tab) => tab.getAttribute("title") ?? "");
}

beforeEach(() => {
  registerDevTabFixtureText();
  window.sessionStorage.clear();
  clearWorkspaceTabs();
  resetFixtureTasks();
  server.use(http.get(CURRENT_SESSION_URL, () => HttpResponse.json(sessionBody(SPEC_MEMBER))));
});

afterEach(() => {
  current?.dispose();
  current = undefined;
  clearWorkspaceTabs();
  resetFixtureTasks();
});

describe("the task fixtures", () => {
  it("shows loading once, then reports the task name to its tab", async () => {
    openAt(DETAIL);

    expect(await screen.findByRole("status")).toHaveTextContent("載入中");
    expect(
      await screen.findByRole("heading", { level: 1, name: "任務詳情 新聞情緒標記" }),
    ).toBeInTheDocument();
    await waitFor(async () => {
      expect(await tabTitles()).toEqual(["詳情 新聞情緒標記"]);
    });
    expect(document.title).toBe("Label Suite — 任務詳情 新聞情緒標記");
  });

  it("falls back to the task id when the name cannot be found and none was recorded", async () => {
    hideFixtureName("T-1001");
    openAt(DETAIL);

    await screen.findByRole("heading", { level: 1 });
    await waitFor(async () => {
      expect(await tabTitles()).toEqual(["詳情 T-1001"]);
    });
  });

  it.each([
    ["denied", revokeFixtureTask, "無權限檢視此任務"],
    ["notFound", removeFixtureTask, "找不到這個任務"],
  ] as const)("draws the %s blocked screen and reports it", async (_kind, change, title) => {
    change("T-1001");
    openAt(DETAIL);

    expect(await screen.findByRole("heading", { level: 1, name: title })).toBeInTheDocument();
    expect(within(screen.getByRole("tabpanel")).getByText("T-1001")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "回儀表板" })).toHaveAttribute(
      "href",
      "/dashboard/dashboard",
    );
    await waitFor(() => {
      const { state } = getWorkspaceTabsSnapshot();
      expect(state.blockedIds).toEqual([state.activeId]);
    });
  });
});

describe("the unsaved fixtures", () => {
  it("reports unsaved changes and asks with its own dialog before closing", async () => {
    const user = userEvent.setup();
    openAt("/dev/tabs/task-new");
    await user.type(await screen.findByLabelText("示意作答欄"), "x");
    expect(getWorkspaceTabsSnapshot().state.tabs[0]?.unsaved).toBe(true);

    await user.click(screen.getByRole("button", { name: "關閉 示範新增任務" }));
    const dialog = await screen.findByRole("dialog", { name: "要捨棄還沒送出的內容嗎？" });
    await user.click(within(dialog).getByRole("button", { name: "繼續編輯" }));
    expect(await tabTitles()).toEqual(["示範新增任務"]);

    await user.click(screen.getByRole("button", { name: "關閉 示範新增任務" }));
    await user.click(await screen.findByRole("button", { name: "捨棄並關閉" }));
    await waitFor(() => {
      expect(screen.queryByRole("tablist")).toBeNull();
    });
  });

  it("clears the flag with the sample submit", async () => {
    const user = userEvent.setup();
    openAt("/dev/tabs/task-new");
    await user.type(await screen.findByLabelText("示意作答欄"), "x");

    await user.click(screen.getByRole("button", { name: "示意送出" }));

    expect(getWorkspaceTabsSnapshot().state.tabs[0]?.unsaved).toBe(false);
  });

  it("標記工作區失去網址上的角色顯示找不到: last content first, then not found, closable, flag kept", async () => {
    const user = userEvent.setup();
    openAt(WORKSPACE);
    await user.type(await screen.findByLabelText("示意作答欄"), "x");
    await visit("/dev/tabs/plain/a");
    await screen.findByRole("heading", { level: 1, name: "示範頁面 A" });
    revokeFixtureTask("T-1001");

    await user.click(screen.getByRole("tab", { name: "標記 新聞情緒標記" }));

    expect(screen.queryByRole("status")).toBeNull();
    expect(
      await screen.findByRole("heading", { level: 1, name: "找不到這個任務" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("無權限檢視此任務")).toBeNull();
    const workspace = getWorkspaceTabsSnapshot().state.tabs.find((tab) =>
      tab.url.includes("workspace"),
    );
    expect(workspace?.unsaved).toBe(true);
    await waitFor(() => {
      expect(getWorkspaceTabsSnapshot().state.blockedIds).toContain(workspace?.id);
    });

    await user.click(screen.getByRole("button", { name: "關閉 標記 新聞情緒標記" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(await tabTitles()).toEqual(["示範頁面 A"]);
  });
});

describe("the view-state fixtures", () => {
  it("keeps the expanded section out of the URL", async () => {
    const user = userEvent.setup();
    openAt("/dev/tabs/plain/a?view=members");
    const toggle = await screen.findByRole("button", { name: "可展開的區段" });

    await user.click(toggle);

    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(url()).toBe("/dev/tabs/plain/a?view=members");
  });

  it("writes page 3 with 下一頁 from page 2, and never below 1 with 上一頁", async () => {
    const user = userEvent.setup();
    openAt("/dev/tabs/plain/b?page=2");
    await screen.findByRole("heading", { level: 1, name: "示範頁面 B" });

    await user.click(screen.getByRole("link", { name: "下一頁" }));
    await waitFor(() => {
      expect(url()).toBe("/dev/tabs/plain/b?page=3");
    });
    expect(screen.getByTestId("fixture-view-state")).toHaveTextContent("第 3 頁");
    await visit("/dev/tabs/plain/b");
    expect(screen.getByRole("link", { name: "上一頁" })).toHaveAttribute(
      "href",
      "/dev/tabs/plain/b?page=1",
    );
  });

  it("已載入過的頁籤不顯示載入中 when switched back", async () => {
    const user = userEvent.setup();
    openAt(DETAIL);
    await screen.findByRole("heading", { level: 1, name: "任務詳情 新聞情緒標記" });
    await visit("/dev/tabs/plain/a");
    await screen.findByRole("heading", { level: 1, name: "示範頁面 A" });

    await user.click(screen.getByRole("tab", { name: "詳情 新聞情緒標記" }));

    expect(screen.queryByRole("status")).toBeNull();
    expect(
      screen.getByRole("heading", { level: 1, name: "任務詳情 新聞情緒標記" }),
    ).toBeInTheDocument();
  });
});

describe("the item list and the item workspace", () => {
  const ITEM_LIST = "/dev/tabs/item-list";

  /** Item `sample` of `task` in the item workspace, as an annotator. */
  function itemUrl(sample: string, task = "T-1001"): string {
    return `/dev/tabs/item-workspace?task_id=${task}&role=annotator&sample_id=${sample}`;
  }

  /** Starts the page again from sessionStorage alone, as a page load of `path` would. */
  function loadAt(path: string): void {
    const { ownerId } = getWorkspaceTabsSnapshot();
    if (ownerId === null) throw new Error("no owner");
    current?.dispose();
    cleanup();
    loadWorkspaceTabs(ownerId);
    openAt(path);
  }

  it("is reached from the catalog, and links to the items and the entrances that differ", async () => {
    const user = userEvent.setup();
    openAt("/dev/tabs");

    await user.click(await screen.findByRole("link", { name: "換筆清單" }));

    expect(await screen.findByRole("heading", { level: 1, name: "換筆清單" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "T-1001 第 5 筆" })).toHaveAttribute(
      "href",
      itemUrl("5"),
    );
    expect(screen.getByRole("link", { name: "不存在的任務 T-9999" })).toHaveAttribute(
      "href",
      itemUrl("1", "T-9999"),
    );
  });

  it("shows one item, changes it in place and stops at both ends", async () => {
    const user = userEvent.setup();
    openAt(itemUrl("4"));
    expect(
      await screen.findByRole("heading", { level: 1, name: "新聞情緒標記" }),
    ).toBeInTheDocument();
    expect(document.title).toBe("Label Suite — 新聞情緒標記");
    const next = screen.getByRole("button", { name: "下一筆" });

    await user.click(next);
    expect(await screen.findByText("第 5 筆")).toBeInTheDocument();
    await user.click(next);

    expect(url()).toBe(itemUrl("5"));
    expect(next).toHaveFocus();
    expect(await tabTitles()).toEqual(["標記 新聞情緒標記"]);
    for (let presses = 0; presses < 5; presses += 1) {
      await user.click(screen.getByRole("button", { name: "上一筆" }));
    }
    expect(screen.getByTestId("fixture-item")).toHaveTextContent("第 1 筆");
  });

  it("進不去的標記工作區不留頁籤: an unknown task opened by address leaves only the list, rightmost", async () => {
    const user = userEvent.setup();
    openAt("/dev/tabs");
    await screen.findByRole("heading", { level: 1, name: "頁籤夾具" });
    await visit("/dev/tabs/plain/a");
    await user.click(screen.getByRole("tab", { name: "頁籤夾具" }));
    await screen.findByRole("heading", { level: 1, name: "頁籤夾具" });
    expect(await tabTitles()).toEqual(["頁籤夾具", "示範頁面 A"]);

    loadAt(itemUrl("1", "T-9999"));

    expect(await screen.findByRole("heading", { level: 1, name: "換筆清單" })).toBeInTheDocument();
    expect(url()).toBe(ITEM_LIST);
    expect(await tabTitles()).toEqual(["頁籤夾具", "示範頁面 A", "換筆清單"]);
    expect(getWorkspaceTabsSnapshot().state.recentlyClosed).toEqual([]);
  });

  it("從清單切到已開著的標記工作區而進不去: the tab stays and says the task was not found", async () => {
    const user = userEvent.setup();
    openAt(ITEM_LIST);
    await user.click(await screen.findByRole("link", { name: "T-1001 第 2 筆" }));
    await screen.findByRole("heading", { level: 1, name: "新聞情緒標記" });
    await user.click(screen.getByRole("tab", { name: "換筆清單" }));
    await user.click(await screen.findByRole("button", { name: "收回權限 T-1001" }));

    await user.click(screen.getByRole("link", { name: "T-1001 第 5 筆" }));

    expect(
      await screen.findByRole("heading", { level: 1, name: "找不到這個任務" }),
    ).toBeInTheDocument();
    expect(url()).toBe(itemUrl("5"));
    expect(await tabTitles()).toEqual(["換筆清單", "標記 新聞情緒標記"]);
  });
});

describe("the catalog and the page-name fixtures", () => {
  it("lists the fixtures and draws the page-name fixtures under their appShell names", async () => {
    openAt("/dev/tabs");
    expect(await screen.findByRole("heading", { level: 1, name: "頁籤夾具" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "資料匯入與版本" })).toHaveAttribute(
      "href",
      "/dev/tabs/pages/data-import",
    );

    await visit("/dev/tabs/pages/role-settings");

    expect(await screen.findByRole("heading", { level: 1, name: "角色設定" })).toBeInTheDocument();
    expect(await tabTitles()).toEqual(["頁籤夾具", "角色設定"]);
  });
});
