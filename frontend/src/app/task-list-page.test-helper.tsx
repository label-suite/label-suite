/**
 * Shared set-up for the task list page tests that go through the real router,
 * guards and signed-in shell (task-list design decision 14; tasks 7.6). MSW
 * answers the four task list endpoints and only drives the screen states;
 * whether the viewing cell is really closed is the backend integration tests'
 * business (testing-agent-rules T1).
 */
import { onlineManager, type QueryClient } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse, type HttpHandler } from "msw";
import { afterEach, beforeEach, expect } from "vitest";

import type { TaskListItem } from "@/api/generated/label-suite.schemas";
import { clearWorkspaceTabs, dismissToast } from "@/features/app-shell";
import {
  ACCESS_URL,
  CATALOG_URL,
  TASKS_URL,
  accessHandler,
  catalogHandler,
  pageHandler,
  taskItem,
  viewDenied,
} from "@/features/task-management/task-list/task-list-fixtures.test-helper";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";
import { SPEC_MEMBER, authOptionsHandler, signedInHandler } from "@/test/session-fixtures";
import { TASK_ROLE_SUMMARY_URL, taskRoleSummaryBody } from "@/test/task-role-fixtures";

import { App } from "./app";
import { createQueryClient } from "./query-client";
import { createAppRouter, type AppRouter } from "./router";

export const LIST_PATH = "/task-management/task-list";
export const DASHBOARD_PATH = "/dashboard/dashboard";
export const VIEW_NOTICE = "無權限檢視任務列表";
export const BLOCKED_TITLE = "無法開啟任務列表";
export const BLOCKED_DESCRIPTION =
  "目前的權限設定讓你無法使用這一頁。請聯絡平台維運人員檢查權限設定。";
export const DATASET_NOTICE = "資料集分析只開放給專案負責人，你目前不是任何任務的專案負責人。";

/** The tasks every test lists unless it serves its own. */
export const LISTED: TaskListItem[] = [
  taskItem({ name: "情緒分類 2026 秋" }),
  taskItem({ name: "新聞實體標註", status: "completed", annotationStage: "official_run" }),
];

let router: AppRouter | undefined;

/** Opens `path` in a fresh browser tab with `client`, through the real router. */
export function openAt(path: string, client: QueryClient = createQueryClient()): AppRouter {
  window.history.replaceState(null, "", path);
  return openHere(client);
}

/** Loads the page anew at the address the browser is on, as a reload does: its history entry stays. */
export function openHere(client: QueryClient = createQueryClient()): AppRouter {
  router = createAppRouter();
  render(<App router={router} queryClient={client} />);
  return router;
}

/** The pathname and query the router is on. */
export function currentUrl(): string {
  if (router === undefined) throw new Error("no page is open");
  return `${router.state.location.pathname}${router.state.location.search}`;
}

/** The pathname the router is on. */
export function currentPath(): string {
  if (router === undefined) throw new Error("no page is open");
  return router.state.location.pathname;
}

/** Makes every task list endpoint answer 403 PERMISSION_DENIED: the viewing cell is closed. */
export function viewClosed(): void {
  server.use(
    http.get(TASKS_URL, () => viewDenied()),
    http.get(CATALOG_URL, () => viewDenied()),
    http.get(ACCESS_URL, () => viewDenied()),
  );
}

/** The handlers of an open viewing cell, listing `items`. */
export function viewOpen(items: TaskListItem[] = LISTED): HttpHandler[] {
  return [catalogHandler(), accessHandler(true), pageHandler({ items })];
}

/**
 * Serves a task-role summary in which the person leads a task, so the sidebar
 * draws 資料集分析 clickable (sidebar-task-role-disable design D3). Call it
 * before opening a page; the returned function removes the role, as if it
 * were taken away while the sidebar still shows the item clickable.
 */
export function leadThenLoseRole(): () => void {
  let roles: Array<"project_leader"> = ["project_leader"];
  server.use(http.get(TASK_ROLE_SUMMARY_URL, () => HttpResponse.json(taskRoleSummaryBody(roles))));
  return () => {
    roles = [];
  };
}

/** Waits until the sidebar draws 資料集分析 as a link with a target. */
export async function datasetLinkReady(name = "資料集分析"): Promise<HTMLElement> {
  await waitFor(() => {
    expect(screen.getByRole("link", { name })).toHaveAttribute("href");
  });
  return screen.getByRole("link", { name });
}

/** The tab names currently on the tab bar. */
export function tabNames(): string[] {
  const list = screen.getByRole("tablist", { name: "工作頁籤" });
  return within(list)
    .getAllByRole("tab")
    .map((tab) => tab.textContent);
}

/** Records whether any listed task's name was ever drawn while it watched. */
export interface TaskWatch {
  /** True once a listed task's name was in the document. */
  seen: () => boolean;
  /** Stops watching. */
  stop: () => void;
}

/** Watches every DOM change for the names of `items`. */
export function watchTasks(items: TaskListItem[] = LISTED): TaskWatch {
  let found = false;
  const check = () => {
    const text = document.body.textContent;
    if (items.some((task) => text.includes(task.name))) found = true;
  };
  const observer = new MutationObserver(check);
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  return {
    seen: () => {
      check();
      return found;
    },
    stop: () => {
      observer.disconnect();
    },
  };
}

beforeEach(() => {
  server.use(signedInHandler(SPEC_MEMBER), authOptionsHandler(), ...viewOpen());
});

afterEach(async () => {
  // The shell's one toast lives in a module-level store.
  dismissToast();
  router?.dispose();
  router = undefined;
  onlineManager.setOnline(true);
  document.title = "";
  window.history.replaceState(null, "", "/");
  window.sessionStorage.clear();
  clearWorkspaceTabs();
  await changeInterfaceLanguage("zh-TW");
});
