/**
 * When the shell keeps a page and when it draws it anew
 * (list-page-stays-mounted system-design §一條規則; spec 07-02 §切換頁籤與狀態
 * 還原). The shell, its tabs and the router are the real ones; the list is a
 * page of this test, on the task list's path so the sidebar's link leads to
 * it. Its typed draft lives in the page alone, and at every drawing it
 * compares the address it gets with the tab and the task it was mounted for,
 * so a wrong page is noted even when the next drawing puts it right.
 */
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { useEffect, useState } from "react";
import { createMemoryRouter, useLocation, useNavigate, useSearchParams } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  clearWorkspaceTabs,
  dismissToast,
  getWorkspaceTabsSnapshot,
  reportBlocked,
  reportUnsaved,
} from "@/features/app-shell";
import { DASHBOARD_HREF, TASK_LIST_HREF } from "@/lib/route-paths";
import { server } from "@/test/msw-server";
import { CURRENT_SESSION_URL, SPEC_MEMBER, sessionBody } from "@/test/session-fixtures";

import { AppRoot } from "./app-root";
import { AppShellLayout } from "./app-shell-layout";
import { AppProviders } from "./providers";
import { createQueryClient } from "./query-client";

const DASHBOARD_TAB = {
  kind: "dashboard",
  title: "workspaceTabs.pageName.dashboard",
  iconNavKey: "dashboard",
  identity: "viewState",
  reportsUnsaved: false,
};

const LIST_TAB = {
  kind: "testList",
  title: "workspaceTabs.pageName.taskList",
  taskIdParam: { query: "task" },
  iconNavKey: "taskManagement",
  identity: "viewState",
  reportsUnsaved: true,
};

/** How often the list was mounted and drawn, the dashboard drawn, and every wrong drawing. */
const seen = { mounts: 0, drawings: 0, dashboards: 0, wrong: [] as string[] };

/** What a page was mounted for. */
interface MountedFor {
  /** The tab that was active. */
  tabId: string | null;
  /** The task in the address. */
  task: string | null;
}

/**
 * Notes whether this drawing at `address` is wrong. A page is mounted at the
 * very address of its tab; later it may be ahead of the tab, but never with
 * another tab active, another task, or the address of another open tab.
 */
function check(mounted: MountedFor | null, address: string, task: string | null): void {
  seen.drawings += 1;
  const { tabs, activeId } = getWorkspaceTabsSnapshot().state;
  const active = tabs.find((tab) => tab.id === activeId);
  const others = tabs.filter((tab) => tab.id !== activeId);
  if (mounted === null) {
    if (active?.url !== address) seen.wrong.push(`mounted at ${address} for ${active?.url ?? "-"}`);
    return;
  }
  if (mounted.tabId !== activeId) seen.wrong.push(`${address} drawn by another tab's page`);
  if (mounted.task !== task) seen.wrong.push(`${address} drawn by another task's page`);
  if (others.some((tab) => tab.url === address)) seen.wrong.push(`${address} is another tab's`);
}

function Dashboard() {
  seen.dashboards += 1;
  return <h1>dashboard page</h1>;
}

/** A list whose box is applied when the typed text ends with `!`. */
function ListPage() {
  const { pathname, search } = useLocation();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const task = params.get("task");
  const [mounted, setMounted] = useState<MountedFor | null>(null);
  check(mounted, `${pathname}${search}`, task);
  if (mounted === null) {
    setMounted({ tabId: getWorkspaceTabsSnapshot().state.activeId, task });
  }
  useEffect(() => {
    seen.mounts += 1;
  }, []);
  return (
    <div>
      <h1>{`list ${params.get("task") ?? "-"} ${params.get("q") ?? "-"}`}</h1>
      <input
        aria-label="search"
        onChange={(event) => {
          if (params.get("unsaved") !== null) reportUnsaved(true);
          const typed = event.target.value;
          if (!typed.endsWith("!")) return;
          const next = new URLSearchParams(params);
          next.set("q", typed.slice(0, -1));
          void navigate(`${TASK_LIST_HREF}?${next.toString()}`, { replace: true });
        }}
      />
      <button
        type="button"
        onClick={() => {
          reportBlocked(true);
        }}
      >
        lose access
      </button>
    </div>
  );
}

let memory: ReturnType<typeof createMemoryRouter> | undefined;

function openAt(...entries: string[]) {
  memory = createMemoryRouter(
    [
      {
        element: <AppRoot />,
        children: [
          {
            element: <AppShellLayout />,
            children: [
              {
                path: DASHBOARD_HREF,
                element: <Dashboard />,
                handle: { navKey: "dashboard", workspaceTab: DASHBOARD_TAB },
              },
              {
                path: TASK_LIST_HREF,
                // Answers a moment later, as a route loaded on first use does, so the
                // tab is seen to change before the address follows.
                loader: () => new Promise((resolve) => setTimeout(resolve, 5, null)),
                element: <ListPage />,
                handle: { navKey: "taskManagement", workspaceTab: LIST_TAB },
              },
            ],
          },
        ],
      },
    ],
    { initialEntries: entries, initialIndex: entries.length - 1 },
  );
  render(
    <AppProviders client={createQueryClient()}>
      <RouterProvider useTransitions={false} router={memory} />
    </AppProviders>,
  );
}

function url(): string {
  const location = memory?.state.location;
  return `${location?.pathname ?? ""}${location?.search ?? ""}`;
}

async function go(to: string | number): Promise<void> {
  await act(async () => {
    if (typeof to === "number") await memory?.navigate(to);
    else await memory?.navigate(to);
  });
}

/** The list at `query`. */
function list(query: string): string {
  return query === "" ? TASK_LIST_HREF : `${TASK_LIST_HREF}?${query}`;
}

/** The addresses of the open tabs, left to right. */
function tabUrls(): string[] {
  return getWorkspaceTabsSnapshot().state.tabs.map((tab) => tab.url);
}

/** Types a draft into the search box and returns the box. */
async function typeDraft(text = "draft"): Promise<HTMLElement> {
  const box = await screen.findByRole("textbox", { name: "search" });
  await userEvent.type(box, text);
  return box;
}

/** The page on screen is a new one: another box, empty. */
async function expectNewPage(old: HTMLElement, mounts: number): Promise<void> {
  await waitFor(() => {
    expect(seen.mounts).toBe(mounts);
  });
  const box = await screen.findByRole("textbox", { name: "search" });
  expect(box).not.toBe(old);
  expect(box).toHaveValue("");
}

async function clickSidebarLink(): Promise<void> {
  const nav = screen.getByRole("navigation", { name: "主導覽" });
  await userEvent.click(within(nav).getByRole("link", { name: "任務管理" }));
}

beforeEach(() => {
  window.sessionStorage.clear();
  clearWorkspaceTabs();
  dismissToast();
  seen.mounts = 0;
  seen.dashboards = 0;
  seen.drawings = 0;
  seen.wrong = [];
  server.use(http.get(CURRENT_SESSION_URL, () => HttpResponse.json(sessionBody(SPEC_MEMBER))));
});

afterEach(() => {
  memory?.dispose();
  memory = undefined;
  clearWorkspaceTabs();
  dismissToast();
});

describe("never draws a page under another tab's address", () => {
  // Holds for every case below, at every single drawing.
  afterEach(() => {
    expect(seen.drawings).toBeGreaterThan(0);
    expect(seen.wrong).toEqual([]);
  });

  describe("the page stays", () => {
    it("打字時頁面留著: the same box with its text and focus, mounted once", async () => {
      openAt(list("task=1"));
      const box = await typeDraft("news!");

      await screen.findByRole("heading", { name: "list 1 news" });
      expect(url()).toBe(list("task=1&q=news"));
      expect(screen.getByRole("textbox", { name: "search" })).toBe(box);
      expect(box).toHaveValue("news!");
      expect(box).toHaveFocus();
      expect(seen.mounts).toBe(1);
      expect(tabUrls()).toEqual([list("task=1&q=news")]);
    });

    it("同一個任務按上一頁: the same page with the earlier address", async () => {
      openAt(list("task=1"));
      const box = await typeDraft();
      await go(list("task=1&view=work"));
      await go(-1);

      expect(url()).toBe(list("task=1"));
      expect(screen.getByRole("textbox", { name: "search" })).toBe(box);
      expect(box).toHaveValue("draft");
      expect(seen.mounts).toBe(1);
      expect(tabUrls()).toEqual([list("task=1")]);
    });

    it("側欄的目標就是現在的網址: nothing changes", async () => {
      openAt(list(""));
      const box = await typeDraft();
      await clickSidebarLink();

      expect(screen.getByRole("textbox", { name: "search" })).toBe(box);
      expect(box).toHaveValue("draft");
      expect(seen.mounts).toBe(1);
      expect(tabUrls()).toEqual([list("")]);
    });
  });

  describe("the page starts anew", () => {
    it("同一個頁籤換成另一個任務", async () => {
      openAt(list("task=1"));
      const box = await typeDraft();
      await go(list("task=2"));

      await expectNewPage(box, 2);
      expect(screen.getByRole("heading", { name: "list 2 -" })).toBeInTheDocument();
      expect(tabUrls()).toEqual([list("task=2")]);
    });

    it("搜尋到一半切到另一個列表頁籤, and back", async () => {
      openAt(list("q=one"));
      await screen.findByRole("heading", { name: "list - one" });
      await go(DASHBOARD_HREF);
      await go(list("q=two"));
      const box = await typeDraft();
      const before = seen.mounts;

      const [firstTab] = screen.getAllByRole("tab");
      if (firstTab === undefined) throw new Error("no tab");
      await userEvent.click(firstTab);
      await expectNewPage(box, before + 1);
      expect(screen.getByRole("heading", { name: "list - one" })).toBeInTheDocument();
      expect(tabUrls()).toEqual([list("q=one"), DASHBOARD_HREF, list("q=two")]);
    });

    it("帶著條件時從側欄點同一頁: a new tab, the old one keeps its address", async () => {
      openAt(list("q=one"));
      const box = await typeDraft();
      await clickSidebarLink();

      await expectNewPage(box, 2);
      expect(tabUrls()).toEqual([list("q=one"), list("")]);
      expect(url()).toBe(list(""));
    });

    it("打字打到已開著的條件: switches to that tab", async () => {
      openAt(list("q=new"));
      await screen.findByRole("heading", { name: "list - new" });
      await clickSidebarLink();
      await screen.findByRole("heading", { name: "list - -" });
      const box = await typeDraft("new!");

      await expectNewPage(box, 3);
      expect(screen.getByRole("heading", { name: "list - new" })).toBeInTheDocument();
      expect(await screen.findByText("已切換至既有頁籤")).toBeInTheDocument();
      expect(tabUrls()).toEqual([list("q=new"), list("")]);
    });

    it("停在無權限的頁籤改變網址", async () => {
      openAt(list("task=1"));
      const box = await typeDraft();
      await userEvent.click(screen.getByRole("button", { name: "lose access" }));
      await go(list("task=1&view=work"));

      await expectNewPage(box, 2);
      expect(tabUrls()).toEqual([list("task=1&view=work")]);
    });

    it("closing a tab for one on the same path, then reopening it", async () => {
      openAt(list("q=one"));
      await screen.findByRole("heading", { name: "list - one" });
      await clickSidebarLink();
      await screen.findByRole("heading", { name: "list - -" });
      const second = await typeDraft();

      // The tab keys are left to the text field while it has the focus.
      await userEvent.click(screen.getByRole("heading", { level: 1 }));
      await userEvent.keyboard("{Alt>}w{/Alt}");
      await expectNewPage(second, 3);
      expect(screen.getByRole("heading", { name: "list - one" })).toBeInTheDocument();
      expect(tabUrls()).toEqual([list("q=one")]);

      const first = await typeDraft();
      await userEvent.click(screen.getByRole("heading", { level: 1 }));
      await userEvent.keyboard("{Alt>}{Shift>}t{/Shift}{/Alt}");
      await expectNewPage(first, 4);
      expect(screen.getByRole("heading", { name: "list - -" })).toBeInTheDocument();
      expect(tabUrls()).toEqual([list("q=one"), list("")]);
    });

    // Without a task the refused address differs from the tab's by its view alone, so
    // only the navigation back still to come tells that the page may not be drawn.
    it.each([
      ["of eight tasks", "task", (value: string) => `list ${value} -`],
      ["without a task", "q", (value: string) => `list - ${value}`],
    ])("an open refused because eight lists %s have unsaved work", async (_name, key, title) => {
      openAt(list(`unsaved=1&${key}=1`));
      for (const value of ["1", "2", "3", "4", "5", "6", "7", "8"]) {
        if (value !== "1") {
          await go(DASHBOARD_HREF);
          await go(list(`unsaved=1&${key}=${value}`));
        }
        await screen.findByRole("heading", { name: title(value) });
        await typeDraft("x");
        if (value === "2") {
          // The dashboard's tab has no unsaved work; it only made room for the second list.
          await userEvent.click(screen.getByRole("button", { name: "關閉 儀表板" }));
        }
      }
      const box = screen.getByRole("textbox", { name: "search" });
      const before = seen.mounts;
      const open = tabUrls();

      await clickSidebarLink();
      await expectNewPage(box, before + 1);
      expect(url()).toBe(list(`unsaved=1&${key}=8`));
      expect(tabUrls()).toEqual(open);
    });

    it("在列表按上一頁離開又被導回: the page left for is never drawn", async () => {
      openAt(DASHBOARD_HREF, list("task=1"));
      const box = await typeDraft();
      await go(-1);

      await expectNewPage(box, 2);
      expect(url()).toBe(list("task=1"));
      expect(tabUrls()).toEqual([list("task=1")]);
      expect(seen.dashboards).toBe(0);
    });
  });
});
