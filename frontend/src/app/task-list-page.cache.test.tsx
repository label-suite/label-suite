/**
 * The task list's reads live until their tab closes (task-list ui-design
 * §讀取設定與快取), through the real router, shell and workspace tabs: a closed
 * tab's list read is gone, so reopening the address loads afresh instead of
 * drawing the stale list, while a read another open tab still holds stays.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { getListTasksQueryKey } from "@/api/generated/label-suite";
import {
  TASKS_URL,
  pageBody,
  taskItem,
} from "@/features/task-management/task-list/task-list-fixtures.test-helper";
import { server } from "@/test/msw-server";

import { createQueryClient } from "./query-client";
import { LIST_PATH, openAt, tabNames } from "./task-list-page.test-helper";

const STALE = taskItem({ name: "關閉前的任務" });
const FRESH = taskItem({ name: "重新讀到的任務" });

/** Serves `first` once, then holds every later read until released, answering `later`. */
function heldAfterFirst() {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let reads = 0;
  server.use(
    http.get(TASKS_URL, async () => {
      reads += 1;
      if (reads > 1) await held;
      return HttpResponse.json(pageBody({ items: [reads > 1 ? FRESH : STALE] }));
    }),
  );
  return { release };
}

/** The list reads the cache still holds, by their parameters. */
function cachedListParams(client: ReturnType<typeof createQueryClient>): unknown[] {
  return client
    .getQueryCache()
    .findAll({ queryKey: getListTasksQueryKey() })
    .filter((query) => query.state.data !== undefined)
    .map((query) => query.queryKey[1]);
}

describe("task list caches end with their tabs", () => {
  it("loads afresh when a closed task list tab is opened again, never the stale list", async () => {
    const user = userEvent.setup();
    const gate = heldAfterFirst();
    const client = createQueryClient();
    openAt("/dashboard/dashboard", client);
    await user.click(await screen.findByRole("link", { name: "任務管理" }));
    expect(await screen.findByRole("link", { name: STALE.name })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "關閉 任務列表" }));
    await waitFor(() => {
      expect(tabNames()).toEqual(["儀表板"]);
    });
    expect(cachedListParams(client)).toEqual([]);
    await user.click(screen.getByRole("link", { name: "任務管理" }));

    expect(await screen.findByText("載入中", { selector: "[role='status']" })).toBeInTheDocument();
    expect(screen.queryByText(STALE.name)).not.toBeInTheDocument();
    await act(async () => {
      gate.release();
      await Promise.resolve();
    });
    expect(await screen.findByRole("link", { name: FRESH.name })).toBeInTheDocument();
  });

  it("keeps a list read another open tab still holds when one of the two closes", async () => {
    const user = userEvent.setup();
    server.use(http.get(TASKS_URL, () => HttpResponse.json(pageBody({ items: [STALE] }))));
    const client = createQueryClient();
    const router = openAt(`${LIST_PATH}?status=draft`, client);
    await screen.findByRole("link", { name: STALE.name });
    await user.click(screen.getByRole("link", { name: "儀表板" }));
    await screen.findByRole("heading", { level: 1, name: "儀表板" });
    // A parameter the list ignores: another tab, the same list read.
    await act(async () => {
      await router.navigate(`${LIST_PATH}?status=draft&scope=all`);
    });
    await screen.findByRole("link", { name: STALE.name });
    expect(tabNames()).toEqual(["任務列表", "儀表板", "任務列表"]);

    const strip = screen.getByRole("tablist", { name: "工作頁籤" });
    const closers = within(strip).getAllByRole("button", { name: "關閉 任務列表" });
    await user.click(closers[1] ?? strip);
    await waitFor(() => {
      expect(tabNames()).toEqual(["任務列表", "儀表板"]);
    });

    expect(cachedListParams(client)).toEqual([{ status: "draft", limit: 20, offset: 0 }]);
  });
});
