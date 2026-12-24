/**
 * Whose an entry of the browser's history is, and where the shell has no say
 * (tab-history-back system-design §每一種導頁, §守門). The numbers in the titles
 * are the rows of the table in §誰寫主人.
 */
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { describe, expect, it } from "vitest";

import { clearWorkspaceTabs } from "@/features/app-shell";
import { TASK_NAME } from "@/features/task-management/task-detail/task-detail-fixtures.test-helper";
import { chooseFilter } from "@/features/task-management/task-list/filters.test-helper";
import { DASHBOARD_HREF, TASK_LIST_HREF } from "@/lib/route-paths";
import { server } from "@/test/msw-server";
import { signedOutHandlers } from "@/test/session-fixtures";

import { AppRoot } from "./app-root";
import { AppShellLayout } from "./app-shell-layout";
import { AppProviders } from "./providers";
import { createQueryClient } from "./query-client";
import {
  A,
  B,
  MEMBERS,
  OTHER_NAME,
  WORK_LOG,
  openAt,
  address,
  tabUrls,
  activeId,
  entry,
  tabAt,
  go,
  press,
  titled,
  leave,
  stepAndBack,
  reload,
} from "./tab-history.test-helper";
import { noteSidebarLink } from "./workspace-tabs/use-workspace-tabs";

describe("whose entry it is", () => {
  it("is the active tab's after every way to get somewhere, beside the router's own fields", async () => {
    openAt(TASK_LIST_HREF);
    await titled("任務列表");
    const nav = within(screen.getByRole("navigation", { name: "主導覽" }));
    const steps: [string, () => Promise<unknown>, string][] = [
      ["a page load", () => Promise.resolve(), TASK_LIST_HREF],
      [
        "the page's own condition",
        () => chooseFilter("狀態", "草稿"),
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
      ["a link to where another tab stands (row 3)", () => go(DASHBOARD_HREF), DASHBOARD_HREF],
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

    await go(TASK_LIST_HREF, { note: 1 });
    await titled("任務列表");

    expect(entry()).toMatchObject({ usr: { note: 1 }, tabId: activeId() });
  });

  it("a memory router changes nothing in the browser's history", async () => {
    openAt(DASHBOARD_HREF);
    await titled("儀表板");
    leave();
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

describe("a step gone back from before the shell has judged it", () => {
  /** Opens the members in one tab and the overview of the same task in another, and ends on the overview. */
  async function twoTabsOfOneTask(): Promise<void> {
    openAt(A + MEMBERS);
    await titled(TASK_NAME);
    await go(DASHBOARD_HREF);
    await titled("儀表板");
    await go(A);
    await titled(TASK_NAME);
    expect(tabUrls()).toEqual([A + MEMBERS, DASHBOARD_HREF, A]);
  }

  /** Goes to the members by the tab bar and types there; Forward must change nothing. */
  async function expectMembersUntouched(): Promise<void> {
    await userEvent.click(tabAt(0));
    const email = await screen.findByLabelText("邀請的電子郵件");
    await userEvent.type(email, "some");

    await press(1);

    expect(address()).toBe(A + MEMBERS);
    expect(screen.getByLabelText("邀請的電子郵件")).toBe(email);
    expect(email).toHaveValue("some");
    expect(tabUrls()).toEqual([A + MEMBERS, DASHBOARD_HREF, A]);
  }

  it("can still be gone forward to in its own tab (row 1)", async () => {
    openAt(A);
    await titled(TASK_NAME);
    await stepAndBack(A + WORK_LOG);
    expect(address()).toBe(A);

    await press(1);

    expect(address()).toBe(A + WORK_LOG);
    expect(screen.getByRole("tab", { name: "工時紀錄" })).toHaveAttribute("aria-selected", "true");
    expect(tabUrls()).toEqual([A + WORK_LOG]);
    expect(entry().tabId).toBe(activeId());
  });

  it("is not another tab's of the same task (row 1)", async () => {
    await twoTabsOfOneTask();
    await stepAndBack(A + WORK_LOG);

    await expectMembersUntouched();
  });

  it("is not another tab's after the page was loaded again (row 1)", async () => {
    await twoTabsOfOneTask();
    await stepAndBack(A + WORK_LOG);
    reload();
    await titled(TASK_NAME);

    await expectMembersUntouched();
  });

  it("stays its own tab's after the page was loaded again (row 1)", async () => {
    openAt(A);
    await titled(TASK_NAME);
    await stepAndBack(A + WORK_LOG);
    reload();
    await titled(TASK_NAME);

    await press(1);

    expect(address()).toBe(A + WORK_LOG);
    expect(tabUrls()).toEqual([A + WORK_LOG]);
  });

  it.each(["open", "closed since"])(
    "to where another tab stands (%s): it is nobody's, and Forward changes nothing (row 2)",
    async (then) => {
      await twoTabsOfOneTask();
      await stepAndBack(A + MEMBERS);
      if (then === "closed since") {
        const [first] = screen.getAllByRole("button", { name: `關閉 詳情 ${TASK_NAME}` });
        if (first === undefined) throw new Error("no tab to close");
        await userEvent.click(first);
      }
      const tabs = tabUrls();
      expect(tabs.at(-1)).toBe(A);

      await press(1);

      expect(address()).toBe(A);
      expect(tabUrls()).toEqual(tabs);
      expect(screen.getByRole("tab", { name: "概覽" })).toHaveAttribute("aria-selected", "true");
    },
  );

  it.each([
    ["another page", DASHBOARD_HREF, false],
    ["the sidebar's link to the same page, which opens a tab", TASK_LIST_HREF, true],
  ])(
    "to %s: it is nobody's, and Forward changes nothing (row 4)",
    async (_name, target, sidebar) => {
      const filtered = `${TASK_LIST_HREF}?status=draft`;
      openAt(filtered);
      const row = await screen.findByRole("link", { name: "列表上的任務" });
      if (sidebar) noteSidebarLink(target);
      await stepAndBack(target);
      expect(address()).toBe(filtered);

      await press(1);

      expect(address()).toBe(filtered);
      expect(tabUrls()).toEqual([filtered]);
      expect(screen.getByRole("link", { name: "列表上的任務" })).toBe(row);
    },
  );

  it("to another task in the same tab: it is nobody's, and Forward changes nothing (row 6)", async () => {
    openAt(A);
    await titled(TASK_NAME);
    await stepAndBack(B);

    await press(1);

    expect(address()).toBe(A);
    expect(screen.getByRole("heading", { level: 1, name: TASK_NAME })).toBeVisible();
    expect(tabUrls()).toEqual([A]);
  });

  it("to another task, judged: it is the tab's own, there and back (row 7)", async () => {
    openAt(A);
    await titled(TASK_NAME);
    await go(B);
    await titled(OTHER_NAME);
    expect(entry().tabId).toBe(activeId());

    await press(-1);

    await titled(TASK_NAME);
    expect(tabUrls()).toEqual([A]);
  });

  it("is lost with its tab: closed and opened again, the tab is a new one (row 1)", async () => {
    openAt(DASHBOARD_HREF);
    await titled("儀表板");
    await go(A);
    await titled(TASK_NAME);
    await stepAndBack(A + WORK_LOG);
    await userEvent.click(screen.getByRole("button", { name: `關閉 詳情 ${TASK_NAME}` }));
    await titled("儀表板");
    await userEvent.keyboard("{Alt>}{Shift>}t{/Shift}{/Alt}");
    await titled(TASK_NAME);

    await press(1);

    expect(address()).toBe(A);
    expect(tabUrls()).toEqual([DASHBOARD_HREF, A]);
  });
});
