/**
 * Shared set-up for the tests of Back and Forward on the browser's own history
 * (tab-history-back): the app's own router, guards, shell and pages; MSW only
 * drives the screens. jsdom goes back in a task of its own, so a test waits for
 * the entry to have been reached, which a listener set up here, before the
 * first router, counts: later ones never hear of an entry the shell keeps.
 */
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, expect, vi } from "vitest";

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
import { DASHBOARD_HREF, taskDetailHref } from "@/lib/route-paths";
import { forgetShownTasks } from "@/pages/task-management-task-detail/shown-tasks";
import { server } from "@/test/msw-server";
import { SPEC_MEMBER, authOptionsHandler, signedInHandler } from "@/test/session-fixtures";

import { App } from "./app";
import { createQueryClient } from "./query-client";
import { createAppRouter, type AppRouter } from "./router";

/** How many entries Back and Forward have reached, and what the browser did to the scroll there. */
export const reached = { count: 0, scrollsTo: null as number | null };
window.addEventListener("popstate", () => {
  reached.count += 1;
  if (reached.scrollsTo !== null) setScrollY(reached.scrollsTo);
});

export const OTHER_NAME = "新聞情緒標記";
export const A = taskDetailHref(TASK_ID);
export const B = taskDetailHref(OTHER_TASK_ID);
export const MEMBERS = "&tab=member-management";
export const WORK_LOG = "&tab=work-log";
export const SETTINGS = "&tab=settings";
export const LEAVE = "放棄未儲存的變更？";

let router: AppRouter | undefined;
let observer: MutationObserver | undefined;

export function setScrollY(y: number): void {
  Object.defineProperty(window, "scrollY", { configurable: true, value: y });
}

/** Opens `path` as a page load would. */
export function openAt(path: string): void {
  window.history.pushState(null, "", path);
  router = createAppRouter();
  render(<App router={router} queryClient={createQueryClient()} />);
}

/** Goes to `path` as a link would, with `state` for the page. */
export async function go(path: string, state?: unknown): Promise<void> {
  await act(async () => {
    await router?.navigate(path, { state });
  });
}

/**
 * A step to `path` and Back at once. Inside one `act` the shell draws nothing,
 * so Back comes before the shell has judged the new entry.
 */
export async function stepAndBack(path: string): Promise<void> {
  await act(async () => {
    const before = reached.count;
    const tabs = tabUrls();
    await router?.navigate(path);
    // The shell takes its answer to the tabs, so they show that it has not come yet.
    expect(tabUrls()).toEqual(tabs);
    window.history.back();
    await vi.waitFor(() => {
      expect(reached.count).toBe(before + 1);
    });
  });
}

/** Loads the page again where the browser stands: the history and the stored tabs are still there. */
export function reload(): void {
  leave();
  router = createAppRouter();
  render(<App router={router} queryClient={createQueryClient()} />);
}

/** Takes the app away as a closed page would, keeping the browser's history. */
export function leave(): void {
  cleanup();
  router?.dispose();
  router = undefined;
}

/** Presses Back (or Forward) and waits until the browser is at the entry. */
export async function press(step: -1 | 1): Promise<void> {
  const before = reached.count;
  await act(async () => {
    window.history.go(step);
    await vi.waitFor(() => {
      expect(reached.count).toBe(before + 1);
    });
    // Whatever the router and a frame would still do with it.
    await new Promise((resolve) => setTimeout(resolve, 40));
  });
}

/** The address bar. */
export function address(): string {
  return window.location.pathname + window.location.search;
}

/** Every open tab's address, left to right. */
export function tabUrls(): string[] {
  return getWorkspaceTabsSnapshot().state.tabs.map((tab) => tab.url);
}

export function activeId(): string | null {
  return getWorkspaceTabsSnapshot().state.activeId;
}

/** What the current entry carries. */
export function entry(): Record<string, unknown> {
  const state: unknown = window.history.state;
  if (typeof state !== "object" || state === null) throw new Error("the entry carries nothing");
  return { ...state };
}

export async function titled(name: string): Promise<void> {
  await screen.findByRole("heading", { level: 1, name }, { timeout: 3000 });
}

/** The workspace tab at `index`, left to right. */
export function tabAt(index: number): HTMLElement {
  const list = screen.getByRole("tablist", { name: "工作頁籤" });
  const tab = within(list).getAllByRole("tab")[index];
  if (tab === undefined) throw new Error(`no tab ${String(index)}`);
  return tab;
}

/** Notes every level-1 heading and task name that is drawn from now on. */
export function watchHeadings(): () => string[] {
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
export async function twoTasks(b = B + MEMBERS): Promise<void> {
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
  reached.scrollsTo = null;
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
  leave();
  dismissToast();
  setScrollY(0);
  window.scrollTo = () => undefined;
  document.title = "";
  window.sessionStorage.clear();
  clearWorkspaceTabs();
});
