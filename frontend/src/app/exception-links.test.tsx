/**
 * Nothing leads to a project leader's workspace yet (final-exceptions D8; spec
 * exception-workspace 「現在沒有任何入口連到例外處置」): he only gets there by its
 * address. #1259 lists the exceptions on the task detail page, and takes this
 * file away.
 */
import { act, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";

import {
  getTaskHandler,
  taskData,
} from "@/features/task-management/task-detail/task-detail-fixtures.test-helper";
import { TASK_DETAIL_TABS } from "@/features/task-management/task-detail/use-task-detail-params";
import { server } from "@/test/msw-server";
import { taskRoleSummaryHandler } from "@/test/task-role-fixtures";

import { DETAIL_URL, currentRouter, openAt } from "./task-detail-page.test-helper";

/** Every module of the app, as text. */
const SOURCES = import.meta.glob<string>("../**/*.{ts,tsx}", {
  eager: true,
  query: "?raw",
  import: "default",
});

it("任何頁面都沒有連結: no page of a project leader has one", async () => {
  server.use(
    taskRoleSummaryHandler(["project_leader"]),
    getTaskHandler(taskData({ status: "official_run_in_progress" })).handler,
  );
  const pages = [
    "/dashboard/dashboard",
    "/task-management/task-list",
    ...TASK_DETAIL_TABS.map((tab) => `${DETAIL_URL}&tab=${tab}`),
  ];
  openAt("/dashboard/dashboard");
  for (const page of pages) {
    await act(() => currentRouter().navigate(page));
    await waitFor(() => {
      expect(screen.getAllByRole("heading", { level: 1 }).length).toBeGreaterThan(0);
    });
    await act(() => new Promise((resolve) => setTimeout(resolve, 80)));
    const hrefs = screen.getAllByRole("link").map((link) => link.getAttribute("href"));

    expect(hrefs.length).toBeGreaterThan(0);
    expect(hrefs.filter((href) => href?.includes("role=project_leader"))).toEqual([]);
  }
});

it("and none is made anywhere: only the address module knows how", () => {
  const uses = Object.entries(SOURCES).flatMap(([path, text]) =>
    /\.test(-helper)?\.tsx?$/.test(path) || !/\bexceptionHref\b/.test(text) ? [] : [path],
  );

  expect(uses).toEqual(["../lib/annotation-address.ts"]);
});
