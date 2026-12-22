/**
 * Shared set-up for the task detail page tests that go through the real
 * router, guards and signed-in shell (task-detail-overview task 4.5). MSW
 * answers `getTask`, the overview and the task list's endpoints and only drives the screen
 * states; whether a cell is really closed is the backend integration tests'
 * business (testing-agent-rules T1).
 */
import { type QueryClient } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach } from "vitest";

import { clearWorkspaceTabs, dismissToast, getWorkspaceTabsSnapshot } from "@/features/app-shell";
import { overviewHandler } from "@/features/task-management/task-detail/overview/overview-fixtures.test-helper";
import {
  TASK_ID,
  getTaskHandler,
  type TaskAnswer,
} from "@/features/task-management/task-detail/task-detail-fixtures.test-helper";
import {
  accessHandler,
  catalogHandler,
  pageHandler,
} from "@/features/task-management/task-list/task-list-fixtures.test-helper";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { forgetShownTasks } from "@/pages/task-management-task-detail/shown-tasks";
import { server } from "@/test/msw-server";
import { SPEC_MEMBER, authOptionsHandler, signedInHandler } from "@/test/session-fixtures";

import { App } from "./app";
import { createQueryClient } from "./query-client";
import { createAppRouter, type AppRouter } from "./router";

export const DETAIL_PATH = "/task-management/task-detail";
export const DETAIL_URL = `${DETAIL_PATH}?task_id=${TASK_ID}`;
export const LIST_PATH = "/task-management/task-list";
export const DENIED_NOTICE = "無權限檢視任務詳情";

let router: AppRouter | undefined;

/** Opens `path` in a fresh browser tab with `client`, through the real router. */
export function openAt(path: string, client: QueryClient = createQueryClient()): AppRouter {
  window.history.replaceState(null, "", path);
  router = createAppRouter();
  render(<App router={router} queryClient={client} />);
  return router;
}

/** Unmounts the page as a reload would, keeping the stored tabs but not this load's memory. */
export function reload(path: string): AppRouter {
  cleanup();
  router?.dispose();
  forgetShownTasks();
  return openAt(path);
}

/** Answers `getTask` in turn and returns the request count. */
export function answerTask(answers: TaskAnswer | readonly TaskAnswer[]): () => number {
  const read = getTaskHandler(answers);
  server.use(read.handler);
  return read.requests;
}

/** The pathname and query the router is on. */
export function currentUrl(): string {
  if (router === undefined) throw new Error("no page is open");
  return `${router.state.location.pathname}${router.state.location.search}`;
}

/** The router in use. */
export function currentRouter(): AppRouter {
  if (router === undefined) throw new Error("no page is open");
  return router;
}

/** The workspace tab bar's titles, in order. */
export function tabNames(): string[] {
  const list = screen.getByRole("tablist", { name: "工作頁籤" });
  return within(list)
    .getAllByRole("tab")
    .map((tab) => tab.textContent);
}

/** The active workspace tab's title. */
export function activeTabName(): string | null {
  const list = screen.getByRole("tablist", { name: "工作頁籤" });
  return (
    within(list)
      .getAllByRole("tab")
      .find((tab) => tab.getAttribute("aria-selected") === "true")?.textContent ?? null
  );
}

/** True when the active workspace tab carries the blocked mark. */
export function activeTabBlocked(): boolean {
  const { state } = getWorkspaceTabsSnapshot();
  return state.activeId !== null && state.blockedIds.includes(state.activeId);
}

beforeEach(() => {
  forgetShownTasks();
  server.use(
    signedInHandler(SPEC_MEMBER),
    authOptionsHandler(),
    catalogHandler(),
    accessHandler(true),
    pageHandler({ items: [] }),
    overviewHandler().handler,
  );
});

afterEach(async () => {
  dismissToast();
  router?.dispose();
  router = undefined;
  document.title = "";
  window.history.replaceState(null, "", "/");
  window.sessionStorage.clear();
  clearWorkspaceTabs();
  await changeInterfaceLanguage("zh-TW");
});

/** Finds the paragraph whose whole text is `text`, across the identifier's own element. */
export function paragraphText(text: string): HTMLElement {
  return screen.getByText(
    (_content, element) => element?.tagName === "P" && element.textContent === text,
  );
}
