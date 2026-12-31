/**
 * Shared set-up for the annotation list page tests that go through the real
 * router, guards and signed-in shell (annotation-list-shell tasks 8.1–8.5).
 * MSW answers the three reads and only drives the screen states; whether a
 * role may really read a task is the backend integration tests' business
 * (testing-agent-rules T1).
 */
import { type QueryClient } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach } from "vitest";

import { clearWorkspaceTabs, dismissToast } from "@/features/app-shell";
import { reviewSummaryDataHandler } from "@/features/annotation/annotation-list/review/review-fixtures.test-helper";
import { clearListFocus } from "@/lib/list-focus";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";
import { SPEC_MEMBER, authOptionsHandler, signedInHandler } from "@/test/session-fixtures";

import { App } from "./app";
import { createQueryClient } from "./query-client";
import { createAppRouter, type AppRouter } from "./router";

export const LIST_PATH = "/annotation/annotation-list";
export const DASHBOARD_PATH = "/dashboard/dashboard";

let router: AppRouter | undefined;

/** Opens `path` in a fresh browser tab with `client`, through the real router. */
export function openAt(path: string, client: QueryClient = createQueryClient()): AppRouter {
  window.history.replaceState(null, "", path);
  router = createAppRouter();
  render(<App router={router} queryClient={client} />);
  return router;
}

/** The router in use. */
export function currentRouter(): AppRouter {
  if (router === undefined) throw new Error("no page is open");
  return router;
}

/** The pathname and query the router is on. */
export function currentUrl(): string {
  const { location } = currentRouter().state;
  return `${location.pathname}${location.search}`;
}

/** The current query as parameters. */
export function currentQuery(): URLSearchParams {
  return new URLSearchParams(currentRouter().state.location.search);
}

/** The workspace tab bar's titles, in order. */
export function tabNames(): string[] {
  const list = screen.getByRole("tablist", { name: "工作頁籤" });
  return within(list)
    .getAllByRole("tab")
    .map((tab) => tab.textContent);
}

beforeEach(() => {
  // A reviewer's card always reads the summary; a test that looks at it brings its own.
  server.use(signedInHandler(SPEC_MEMBER), authOptionsHandler(), reviewSummaryDataHandler());
});

afterEach(async () => {
  dismissToast();
  router?.dispose();
  router = undefined;
  document.title = "";
  window.history.replaceState(null, "", "/");
  window.sessionStorage.clear();
  clearWorkspaceTabs();
  clearListFocus();
  await changeInterfaceLanguage("zh-TW");
});
