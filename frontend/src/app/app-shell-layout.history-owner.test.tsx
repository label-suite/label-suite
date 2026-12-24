/**
 * Whose an entry of the browser's history is, and where the shell has no say
 * (tab-history-back system-design §寫主人, §每一種導頁, §守門).
 */
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { describe, expect, it, vi } from "vitest";

import { clearWorkspaceTabs } from "@/features/app-shell";
import { TASK_NAME } from "@/features/task-management/task-detail/task-detail-fixtures.test-helper";
import { DASHBOARD_HREF, TASK_LIST_HREF } from "@/lib/route-paths";
import { server } from "@/test/msw-server";
import { signedOutHandlers } from "@/test/session-fixtures";

import { AppRoot } from "./app-root";
import { AppShellLayout } from "./app-shell-layout";
import { AppProviders } from "./providers";
import { createQueryClient } from "./query-client";
import {
  A,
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
  reached,
  stepTo,
} from "./tab-history.test-helper";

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

  it("an own step gone back from before the shell has marked it can still be gone forward to", async () => {
    openAt(A);
    await titled(TASK_NAME);

    // Inside one `act` the shell draws nothing, so Back comes before the new entry has its owner.
    await act(async () => {
      const before = reached.count;
      await stepTo(A + WORK_LOG);
      window.history.back();
      await vi.waitFor(() => {
        expect(reached.count).toBe(before + 1);
      });
    });
    expect(address()).toBe(A);

    await press(1);

    expect(address()).toBe(A + WORK_LOG);
    expect(screen.getByRole("tab", { name: "工時紀錄" })).toHaveAttribute("aria-selected", "true");
    expect(tabUrls()).toEqual([A + WORK_LOG]);
    expect(entry().tabId).toBe(activeId());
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
