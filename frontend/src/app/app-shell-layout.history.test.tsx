/**
 * Back and Forward with several workspace tabs open, on the browser's own
 * history (tab-history-back specs 「上一頁與下一頁只走自己頁籤的紀錄」, 「不屬於
 * 自己頁籤的紀錄留在原地」). The app's own router, guards, shell and pages;
 * MSW only drives the screens. jsdom goes back in a task of its own, so a test
 * waits for the entry to have been reached, which a listener set up before the
 * first router counts: later ones never hear of an entry the shell keeps.
 */
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { clearWorkspaceTabs, dismissToast, getWorkspaceTabsSnapshot } from "@/features/app-shell";
import {
  envelope,
  leaderRow,
  memberUrl,
  overviewData,
} from "@/features/task-management/task-detail/members/member-fixtures.test-helper";
import { overviewHandler } from "@/features/task-management/task-detail/overview/overview-fixtures.test-helper";
import {
  settingsBody,
  settingsOptionsHandler,
  settingsUrl,
} from "@/features/task-management/task-detail/settings/settings-fixtures.test-helper";
import {
  OTHER_TASK_ID,
  TASK_ID,
  TASK_NAME,
  getTaskHandler,
  taskData,
} from "@/features/task-management/task-detail/task-detail-fixtures.test-helper";
import {
  accessHandler,
  catalogHandler,
  pageHandler,
  taskItem,
} from "@/features/task-management/task-list/task-list-fixtures.test-helper";
import { DASHBOARD_HREF, TASK_LIST_HREF, taskDetailHref } from "@/lib/route-paths";
import { forgetShownTasks } from "@/pages/task-management-task-detail/shown-tasks";
import { server } from "@/test/msw-server";
import {
  CURRENT_SESSION_URL,
  SESSIONS_URL,
  SPEC_MEMBER,
  authOptionsHandler,
  sessionBody,
  sessionCreatedResponse,
  signedInHandler,
  signedOutHandlers,
} from "@/test/session-fixtures";

import { App } from "./app";
import { AppRoot } from "./app-root";
import { AppShellLayout } from "./app-shell-layout";
import { AppProviders } from "./providers";
import { createQueryClient } from "./query-client";
import { createAppRouter, type AppRouter } from "./router";

/** How many entries Back and Forward have reached, and what the browser did to the scroll there. */
const reached = { count: 0, scroll: null as "before" | "after the next frame" | null };
window.addEventListener("popstate", () => {
  reached.count += 1;
  const { scroll } = reached;
  if (scroll === "before") {
    setScrollY(0);
    // The browser tells of it afterwards, as it does.
    setTimeout(() => window.dispatchEvent(new Event("scroll")), 0);
  } else if (scroll !== null) {
    requestAnimationFrame(() => {
      setTimeout(setScrollY, 0, 0);
    });
  }
});

const OTHER_NAME = "新聞情緒標記";
const A = taskDetailHref(TASK_ID);
const B = taskDetailHref(OTHER_TASK_ID);
const MEMBERS = "&tab=member-management";
const WORK_LOG = "&tab=work-log";
const SETTINGS = "&tab=settings";
const LEAVE = "放棄未儲存的變更？";

let router: AppRouter | undefined;
let observer: MutationObserver | undefined;

function setScrollY(y: number): void {
  Object.defineProperty(window, "scrollY", { configurable: true, value: y });
}

/** Opens `path` as a page load would. */
function openAt(path: string): void {
  window.history.pushState(null, "", path);
  router = createAppRouter();
  render(<App router={router} queryClient={createQueryClient()} />);
}

/** Goes to `path` as a link would. */
async function go(path: string): Promise<void> {
  await act(async () => {
    await router?.navigate(path);
  });
}

/** Presses Back (or Forward) and waits until the browser is at the entry. */
async function press(step: -1 | 1): Promise<void> {
  const before = reached.count;
  await act(async () => {
    window.history.go(step);
    await vi.waitFor(() => {
      expect(reached.count).toBe(before + 1);
    });
    // Whatever the router and a frame would still do with it.
    await new Promise((resolve) => setTimeout(resolve, 80));
  });
}

/** The address bar. */
function address(): string {
  return window.location.pathname + window.location.search;
}

/** Every open tab's address, left to right. */
function tabUrls(): string[] {
  return getWorkspaceTabsSnapshot().state.tabs.map((tab) => tab.url);
}

function activeId(): string | null {
  return getWorkspaceTabsSnapshot().state.activeId;
}

/** What the current entry carries. */
function entry(): Record<string, unknown> {
  const state: unknown = window.history.state;
  if (typeof state !== "object" || state === null) throw new Error("the entry carries nothing");
  return { ...state };
}

async function titled(name: string): Promise<void> {
  await screen.findByRole("heading", { level: 1, name }, { timeout: 3000 });
}

/** The workspace tab at `index`, left to right. */
function tabAt(index: number): HTMLElement {
  const list = screen.getByRole("tablist", { name: "工作頁籤" });
  const tab = within(list).getAllByRole("tab")[index];
  if (tab === undefined) throw new Error(`no tab ${String(index)}`);
  return tab;
}

/** Notes every level-1 heading and task name that is drawn from now on. */
function watchHeadings(): () => string[] {
  const seen = new Set<string>();
  const check = () => {
    for (const each of document.querySelectorAll("h1")) seen.add(each.textContent);
  };
  check();
  observer = new MutationObserver(check);
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  return () => {
    check();
    return [...seen];
  };
}

/**
 * Opens A's detail, the dashboard and B's detail at `b`, each its own tab, and
 * switches A's inner tab, so the entry before B's is A's. Ends on B.
 */
async function twoTasks(b = B + MEMBERS): Promise<void> {
  openAt(A);
  await titled(TASK_NAME);
  await go(DASHBOARD_HREF);
  await titled("儀表板");
  await go(b);
  await titled(b.startsWith(B) ? OTHER_NAME : TASK_NAME);
  await userEvent.click(tabAt(0));
  await titled(TASK_NAME);
  await go(A + WORK_LOG);
  await go(DASHBOARD_HREF);
  await titled("儀表板");
  await userEvent.click(tabAt(0));
  await titled(TASK_NAME);
  // Entries: A, dashboard, A, A's work log, A's work log (was the dashboard); the last becomes B's.
  await userEvent.click(tabAt(2));
  await titled(b.startsWith(B) ? OTHER_NAME : TASK_NAME);
  expect(tabUrls()).toEqual([A + WORK_LOG, DASHBOARD_HREF, b]);
}

beforeEach(() => {
  reached.scroll = null;
  forgetShownTasks();
  server.use(
    signedInHandler(SPEC_MEMBER),
    authOptionsHandler(),
    catalogHandler(),
    accessHandler(true),
    pageHandler({ items: [taskItem({ name: "列表上的任務" })] }),
    getTaskHandler(taskData()).handler,
    getTaskHandler(taskData({ id: OTHER_TASK_ID, name: OTHER_NAME }), OTHER_TASK_ID).handler,
    overviewHandler().handler,
    settingsOptionsHandler().handler,
    http.get(settingsUrl("task-settings-options", OTHER_TASK_ID), () =>
      HttpResponse.redirect(settingsUrl("task-settings-options")),
    ),
  );
  for (const taskId of [TASK_ID, OTHER_TASK_ID]) {
    server.use(
      http.get(memberUrl("task-member-overview").replace(TASK_ID, taskId), () =>
        HttpResponse.json(envelope(overviewData([leaderRow()]))),
      ),
      http.get(settingsUrl("task-settings-detail", taskId), () =>
        HttpResponse.json(settingsBody()),
      ),
    );
  }
});

afterEach(() => {
  vi.restoreAllMocks();
  observer?.disconnect();
  observer = undefined;
  cleanup();
  dismissToast();
  router?.dispose();
  router = undefined;
  setScrollY(0);
  window.scrollTo = () => undefined;
  document.title = "";
  window.sessionStorage.clear();
  clearWorkspaceTabs();
});

describe("an entry that is not the active tab's", () => {
  it("別的頁籤的紀錄不動到打到一半的字: nothing is drawn anew, and B's own history still works", async () => {
    await twoTasks();
    const email = await screen.findByLabelText("邀請的電子郵件");
    await userEvent.type(email, "some");
    const headings = watchHeadings();
    const tabs = tabUrls();

    await press(-1);
    await press(-1);

    expect(address()).toBe(B + MEMBERS);
    expect(screen.getByLabelText("邀請的電子郵件")).toBe(email);
    expect(email).toHaveValue("some");
    expect(email).toHaveFocus();
    expect(headings()).toEqual([OTHER_NAME]);
    expect(tabUrls()).toEqual(tabs);
    expect(entry()).toMatchObject({ usr: null, tabId: activeId() });
    expect(entry().idx).toEqual(expect.any(Number));

    // From here on B's own steps, and Back takes them back.
    await userEvent.click(screen.getByRole("tab", { name: "工時紀錄" }));
    await waitFor(() => {
      expect(address()).toBe(B + WORK_LOG);
    });
    await press(-1);
    expect(address()).toBe(B + MEMBERS);
    expect(await screen.findByLabelText("邀請的電子郵件")).toBeVisible();
    expect(tabUrls()).toEqual(tabs);
  });

  it("下一頁也是同一條規則: back and forth, the tabs and the text stay", async () => {
    await twoTasks();
    const email = await screen.findByLabelText("邀請的電子郵件");
    await userEvent.type(email, "some");
    const tabs = tabUrls();

    for (const step of [-1, 1, -1, -1, 1, 1] as const) {
      await press(step);
      expect(address()).toBe(B + MEMBERS);
      expect(tabUrls()).toEqual(tabs);
    }
    expect(screen.getByLabelText("邀請的電子郵件")).toBe(email);
    expect(email).toHaveValue("some");
  });

  it("同一個任務的兩個頁籤: neither inner tab moves", async () => {
    await twoTasks(A + MEMBERS);
    const second = activeId();
    const email = await screen.findByLabelText("邀請的電子郵件");

    await press(-1);

    expect(address()).toBe(A + MEMBERS);
    expect(screen.getByLabelText("邀請的電子郵件")).toBe(email);
    expect(tabUrls()).toEqual([A + WORK_LOG, DASHBOARD_HREF, A + MEMBERS]);
    expect(activeId()).toBe(second);
  });

  it("已關閉的頁籤不會回來", async () => {
    await twoTasks();
    await userEvent.click(screen.getByRole("button", { name: `關閉 詳情 ${TASK_NAME}` }));
    expect(tabUrls()).toEqual([DASHBOARD_HREF, B + MEMBERS]);

    await press(-1);

    expect(screen.getByRole("heading", { level: 1, name: OTHER_NAME })).toBeVisible();
    expect(address()).toBe(B + MEMBERS);
    expect(tabUrls()).toEqual([DASHBOARD_HREF, B + MEMBERS]);
  });

  it("自己的上一個狀態開在另一個頁籤: stays, without a jump or a notice", async () => {
    openAt(A);
    await titled(TASK_NAME);
    await go(A + WORK_LOG);
    const first = activeId();
    await go(DASHBOARD_HREF);
    await titled("儀表板");
    // A's overview opens as a tab of its own, since the first one has left it.
    await go(A);
    await titled(TASK_NAME);
    await userEvent.click(tabAt(0));
    await waitFor(() => {
      expect(activeId()).toBe(first);
    });

    await press(-1);
    await press(-1);
    await press(-1);

    expect(activeId()).toBe(first);
    expect(address()).toBe(A + WORK_LOG);
    expect(tabUrls()).toEqual([A + WORK_LOG, DASHBOARD_HREF, A]);
    expect(screen.queryByText("已切換至既有頁籤")).toBeNull();
  });

  it("關閉的確認開著時帶回別的頁籤: the question stays, and its answer still closes", async () => {
    await twoTasks(B + SETTINGS);
    await userEvent.click(await screen.findByRole("button", { name: "編輯基本資料" }));
    await userEvent.type(screen.getByLabelText(/任務名稱/), "x");
    await userEvent.click(screen.getByRole("button", { name: `關閉 詳情 ${OTHER_NAME}` }));
    const question = await screen.findByRole("alertdialog", { name: LEAVE });

    await press(-1);

    expect(screen.getByRole("alertdialog", { name: LEAVE })).toBe(question);
    await userEvent.click(screen.getByRole("button", { name: "放棄變更" }));
    await waitFor(() => {
      expect(tabUrls()).toEqual([A + WORK_LOG, DASHBOARD_HREF]);
    });
  });

  it("外殼以外的頁面: a mail link opened while signed in is not gone back to", async () => {
    openAt(TASK_LIST_HREF);
    await titled("任務列表");
    await go("/account/verify-email");
    await waitFor(() => {
      expect(screen.queryByRole("tablist", { name: "工作頁籤" })).toBeNull();
    });
    await go(DASHBOARD_HREF);
    await titled("儀表板");

    await press(-1);

    expect(address()).toBe(DASHBOARD_HREF);
    expect(screen.getByRole("heading", { level: 1, name: "儀表板" })).toBeVisible();
    expect(tabUrls()).toEqual([TASK_LIST_HREF, DASHBOARD_HREF]);
  });

  it("登入前看過的頁面: neither the register page nor the sign-in page comes back", async () => {
    server.use(
      ...signedOutHandlers(),
      http.post(SESSIONS_URL, () => sessionCreatedResponse(SPEC_MEMBER)),
    );
    openAt("/account/login");
    await screen.findByRole("region", { name: "登入" });
    await go("/account/register");
    await go("/account/login");
    await userEvent.type(
      await screen.findByRole("textbox", { name: /電子郵件/ }),
      SPEC_MEMBER.email,
    );
    await userEvent.type(screen.getByLabelText("密碼"), "Passw0rd-1396");
    server.use(http.get(CURRENT_SESSION_URL, () => HttpResponse.json(sessionBody(SPEC_MEMBER))));
    await userEvent.click(screen.getByRole("button", { name: "登入" }));
    await titled("儀表板");
    const headings = watchHeadings();

    await press(-1);
    await press(-1);

    expect(address()).toBe(DASHBOARD_HREF);
    expect(headings()).toEqual(["儀表板"]);
    expect(tabUrls()).toEqual([DASHBOARD_HREF]);
  });

  // The browser puts an entry's own position back in a task of its own, which a
  // busy page reaches before or after its next frame.
  it.each(["before", "after the next frame"] as const)(
    "keeps the shell's scroll position, though the browser moves the page %s",
    async (scroll) => {
      await twoTasks();
      window.scrollTo = ((_x: number, y: number) => {
        setScrollY(y);
      }) as typeof window.scrollTo;
      setScrollY(600);
      window.dispatchEvent(new Event("scroll"));
      reached.scroll = scroll;

      await press(-1);

      await waitFor(() => {
        expect(window.scrollY).toBe(600);
      });
    },
  );

  it("keeps it over two quick presses, the second before the first has settled", async () => {
    await twoTasks();
    window.scrollTo = ((_x: number, y: number) => {
      setScrollY(y);
    }) as typeof window.scrollTo;
    setScrollY(600);
    window.dispatchEvent(new Event("scroll"));
    reached.scroll = "before";
    const before = reached.count;

    // jsdom makes one step of two asked for at once, so the second waits for the first alone.
    for (const times of [1, 2]) {
      window.history.back();
      await vi.waitFor(
        () => {
          expect(reached.count).toBe(before + times);
        },
        { interval: 1 },
      );
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
    await waitFor(() => {
      expect(window.scrollY).toBe(600);
    });
  });

  it("leaves the page and the text alone when the browser refuses the write", async () => {
    await twoTasks();
    const email = await screen.findByLabelText("邀請的電子郵件");
    await userEvent.type(email, "some");
    const refused = vi.spyOn(window.history, "replaceState").mockImplementation(() => {
      throw new DOMException("too many calls", "SecurityError");
    });

    await press(-1);

    expect(refused).toHaveBeenCalledOnce();
    expect(screen.getByLabelText("邀請的電子郵件")).toBe(email);
    expect(email).toHaveValue("some");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(OTHER_NAME);
  });
});

describe("whose entry it is", () => {
  it("is the active tab's after every way to get somewhere, beside the router's own fields", async () => {
    openAt(TASK_LIST_HREF);
    await titled("任務列表");
    const nav = within(screen.getByRole("navigation", { name: "主導覽" }));
    const steps: [string, () => Promise<unknown>, string][] = [
      ["a page load", () => Promise.resolve(), TASK_LIST_HREF],
      [
        "the page's own condition",
        () =>
          userEvent.selectOptions(screen.getByRole("combobox", { name: "依狀態篩選" }), "draft"),
        `${TASK_LIST_HREF}?status=draft`,
      ],
      [
        "a sidebar link",
        () => userEvent.click(nav.getByRole("link", { name: "儀表板" })),
        DASHBOARD_HREF,
      ],
      ["another link", () => go(A), A],
      [
        "an inner tab",
        () => userEvent.click(screen.getByRole("tab", { name: "工時紀錄" })),
        A + WORK_LOG,
      ],
      ["the tab bar", () => userEvent.click(tabAt(0)), `${TASK_LIST_HREF}?status=draft`],
      [
        "closing a tab",
        () => userEvent.click(screen.getByRole("button", { name: "關閉 任務列表" })),
        DASHBOARD_HREF,
      ],
      [
        "reopening it",
        () => userEvent.keyboard("{Alt>}{Shift>}t{/Shift}{/Alt}"),
        `${TASK_LIST_HREF}?status=draft`,
      ],
    ];

    for (const [name, take, url] of steps) {
      await take();
      await waitFor(() => {
        expect(address(), name).toBe(url);
      });
      await waitFor(() => {
        expect(entry().tabId, name).toBe(activeId());
      });
      expect(entry().idx, name).toEqual(expect.any(Number));
      if (name !== "a page load") expect(typeof entry().key, name).toBe("string");
      await waitFor(() => {
        expect(screen.getByRole("heading", { level: 1 }), name).toBeVisible();
      });
    }
  });

  it("keeps what a page was sent with", async () => {
    openAt(DASHBOARD_HREF);
    await titled("儀表板");

    await act(async () => {
      await router?.navigate(TASK_LIST_HREF, { state: { note: 1 } });
    });
    await titled("任務列表");

    expect(entry()).toMatchObject({ usr: { note: 1 }, tabId: activeId() });
  });

  it("a memory router changes nothing in the browser's history", async () => {
    openAt(DASHBOARD_HREF);
    await titled("儀表板");
    cleanup();
    router?.dispose();
    router = undefined;
    window.sessionStorage.clear();
    clearWorkspaceTabs();
    window.history.replaceState({ idx: 0 }, "", "/somewhere");

    const memory = createMemoryRouter(
      [
        {
          element: <AppRoot />,
          children: [
            {
              element: <AppShellLayout />,
              children: [
                {
                  path: "/else",
                  element: <h1>memory page</h1>,
                  handle: {
                    navKey: "dashboard",
                    workspaceTab: {
                      kind: "dashboard",
                      title: "workspaceTabs.pageName.dashboard",
                      iconNavKey: "dashboard",
                      identity: "viewState",
                      reportsUnsaved: false,
                    },
                  },
                },
              ],
            },
          ],
        },
      ],
      { initialEntries: ["/else"] },
    );
    render(
      <AppProviders client={createQueryClient()}>
        <RouterProvider useTransitions={false} router={memory} />
      </AppProviders>,
    );
    await titled("memory page");
    expect(tabUrls()).toEqual(["/else"]);

    expect(entry()).toEqual({ idx: 0 });
    memory.dispose();
  });
});

describe("where the shell has no say", () => {
  it("沒有開著的頁籤時照開啟規則", async () => {
    openAt(TASK_LIST_HREF);
    await titled("任務列表");
    await go(DASHBOARD_HREF);
    await titled("儀表板");
    await userEvent.click(screen.getByRole("button", { name: "關閉 任務列表" }));
    await userEvent.click(screen.getByRole("button", { name: "關閉 儀表板" }));
    expect(tabUrls()).toEqual([]);

    await press(-1);

    await titled("任務列表");
    expect(tabUrls()).toEqual([TASK_LIST_HREF]);
  });

  it("登出後守門不作用: Back goes between the public pages", async () => {
    openAt(DASHBOARD_HREF);
    await titled("儀表板");
    server.use(...signedOutHandlers());
    await userEvent.click(screen.getByRole("button", { name: "登出" }));
    await screen.findByRole("region", { name: "登入" });
    await go("/account/register");
    await waitFor(() => {
      expect(screen.queryByRole("region", { name: "登入" })).toBeNull();
    });

    await press(-1);

    expect(await screen.findByRole("region", { name: "登入" })).toBeVisible();
    expect(entry()).not.toHaveProperty("tabId");
  });
});
