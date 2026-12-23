/**
 * A task list tab that is already open while 「檢視任務列表」 is closed (spec
 * task-list 「已開著的任務列表頁籤在那一格關掉後換成無權限畫面」; task-list
 * tasks 7.6; design decision 9; D22). The page keeps the tab, draws the shared
 * blocked screen in place of everything else and never turns it into the load
 * error or an empty list. MSW only drives the screen states.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { createQueryClient } from "@/app/query-client";
import {
  ACCESS_URL,
  CATALOG_URL,
  TASKS_URL,
  catalogHandler,
  accessHandler,
  deleteHandler,
  listHandler,
  pageBody,
  taskErrorResponse,
  taskItem,
  viewDenied,
} from "@/features/task-management/task-list/task-list-fixtures.test-helper";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";
import { SAMPLE_ADMIN, signedInHandler } from "@/test/session-fixtures";

import {
  BLOCKED_DESCRIPTION,
  BLOCKED_TITLE,
  DASHBOARD_PATH,
  DATASET_NOTICE,
  LISTED,
  LIST_PATH,
  currentUrl,
  openAt,
  tabNames,
  viewClosed,
  datasetLinkReady,
  leadThenLoseRole,
} from "./task-list-page.test-helper";

const FIRST = LISTED[0]?.name ?? "";

/** Expects the blocked screen and nothing of the list. */
async function expectBlockedScreen(): Promise<void> {
  expect(await screen.findByRole("heading", { level: 1, name: BLOCKED_TITLE })).toBeVisible();
  expect(screen.getByText(BLOCKED_DESCRIPTION)).toBeVisible();
  expect(screen.getByRole("link", { name: "回儀表板" })).toBeVisible();
  for (const task of LISTED) expect(screen.queryByText(task.name)).toBeNull();
  expect(screen.queryByRole("search")).toBeNull();
  expect(screen.queryByRole("navigation", { name: "分頁" })).toBeNull();
  expect(screen.queryByText("任務列表載入失敗")).toBeNull();
  expect(screen.queryByText("尚無任務")).toBeNull();
}

/** Opens the list, waits for it, then leaves for the dashboard tab. */
async function openListThenDashboard(user: ReturnType<typeof userEvent.setup>, path = LIST_PATH) {
  const router = openAt(path);
  await screen.findByRole("link", { name: FIRST });
  await user.click(screen.getByRole("link", { name: "儀表板" }));
  await screen.findByRole("heading", { level: 1, name: "儀表板" });
  return router;
}

describe("切回失權的任務列表頁籤", () => {
  it.each([
    ["clicking the tab", "tab"],
    ["clicking Task Management in the sidebar", "sidebar"],
  ] as const)(
    "[03-01-S69] 切回失權的任務列表頁籤 (%s): the same tab, the blocked screen, not closed",
    async (_how, how) => {
      const user = userEvent.setup();
      await openListThenDashboard(user);
      viewClosed();

      if (how === "tab") await user.click(screen.getByRole("tab", { name: "任務列表" }));
      else await user.click(screen.getByRole("link", { name: "任務管理" }));

      await expectBlockedScreen();
      expect(currentUrl()).toBe(LIST_PATH);
      expect(tabNames()).toEqual(["任務列表", "儀表板"]);
      expect(screen.getByRole("tab", { name: "任務列表", selected: true })).toBeInTheDocument();

      await user.click(screen.getByRole("link", { name: "回儀表板" }));
      await waitFor(() => {
        expect(currentUrl()).toBe(DASHBOARD_PATH);
      });
    },
  );

  it("[03-01-S78] 之後切回帶條件的頁籤顯示無權限畫面: the address is kept and the tab stays", async () => {
    const user = userEvent.setup();
    await openListThenDashboard(user, `${LIST_PATH}?status=draft`);
    viewClosed();
    await user.click(screen.getByRole("link", { name: "任務管理" }));
    await screen.findByText("無權限檢視任務列表");

    await user.click(screen.getByRole("tab", { name: "任務列表" }));

    await expectBlockedScreen();
    expect(currentUrl()).toBe(`${LIST_PATH}?status=draft`);
    expect(tabNames()).toEqual(["任務列表", "儀表板"]);
  });

  it("英文介面的無權限畫面", async () => {
    const user = userEvent.setup();
    await changeInterfaceLanguage("en");
    openAt(LIST_PATH);
    await screen.findByRole("link", { name: FIRST });
    await user.click(screen.getByRole("link", { name: "Dashboard" }));
    await screen.findByRole("heading", { level: 1, name: "Dashboard" });
    viewClosed();

    await user.click(screen.getByRole("tab", { name: "Task List" }));

    expect(
      await screen.findByRole("heading", { level: 1, name: "Can't open the task list" }),
    ).toBeVisible();
    expect(
      screen.getByText(
        "Your current permissions don't allow access to this page. Contact your platform operator to check the permission settings.",
      ),
    ).toBeVisible();
    expect(screen.getByRole("link", { name: "Back to Dashboard" })).toBeVisible();
  });

  it("無權限畫面優先於資料集分析的說明", async () => {
    const user = userEvent.setup();
    const loseRole = leadThenLoseRole();
    await openListThenDashboard(user);
    const link = await datasetLinkReady();
    viewClosed();
    loseRole();

    await user.click(link);

    await expectBlockedScreen();
    expect(screen.queryByText(DATASET_NOTICE)).toBeNull();
  });

  it("那一格重新打開後切回恢復列表: the list and its conditions come back", async () => {
    const user = userEvent.setup();
    await openListThenDashboard(user, `${LIST_PATH}?status=draft`);
    viewClosed();
    await user.click(screen.getByRole("tab", { name: "任務列表" }));
    await expectBlockedScreen();
    await user.click(screen.getByRole("link", { name: "儀表板" }));
    await screen.findByRole("heading", { level: 1, name: "儀表板" });
    server.use(
      catalogHandler(),
      accessHandler(true),
      listHandler(() => HttpResponse.json(pageBody({ items: LISTED }))),
    );

    await user.click(screen.getByRole("tab", { name: "任務列表" }));

    expect(await screen.findByRole("link", { name: FIRST })).toBeVisible();
    expect(currentUrl()).toBe(`${LIST_PATH}?status=draft`);
    expect(screen.getByRole("combobox", { name: "依狀態篩選" })).toHaveValue("draft");
  });

  it("drops only the current list read on a refusal; the conditioned tab's cached read stays", async () => {
    const user = userEvent.setup();
    const client = createQueryClient();
    openAt(`${LIST_PATH}?status=draft`, client);
    await screen.findByRole("link", { name: FIRST });
    await user.click(screen.getByRole("link", { name: "任務管理" }));
    await waitFor(() => {
      expect(currentUrl()).toBe(LIST_PATH);
    });
    await screen.findByRole("link", { name: FIRST });
    await user.click(screen.getByRole("link", { name: "儀表板" }));
    await screen.findByRole("heading", { level: 1, name: "儀表板" });
    viewClosed();

    await user.click(
      within(screen.getByRole("tablist", { name: "工作頁籤" })).getAllByRole("tab", {
        name: "任務列表",
      })[1] ?? document.body,
    );
    await expectBlockedScreen();

    const cached = client
      .getQueryCache()
      .findAll({ queryKey: ["/api/v1/tasks"] })
      .filter((query) => query.state.data !== undefined)
      .map((query) => JSON.stringify(query.queryKey));
    expect(cached).toHaveLength(1);
    expect(cached[0]).toContain('"status":"draft"');
  });
});

describe("還沒讀完就切走再切回", () => {
  it("stays on the blocked screen: a tab left before its first result is no longer just opened", async () => {
    const user = userEvent.setup();
    let answer: () => void = () => undefined;
    const reading = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const heldThenDenied = async () => {
      await reading;
      return viewDenied();
    };
    server.use(
      http.get(TASKS_URL, heldThenDenied),
      http.get(CATALOG_URL, heldThenDenied),
      http.get(ACCESS_URL, heldThenDenied),
    );
    openAt(DASHBOARD_PATH);
    await screen.findByRole("heading", { level: 1, name: "儀表板" });
    await user.click(screen.getByRole("link", { name: "任務管理" }));
    await screen.findByRole("tab", { name: "任務列表", selected: true });
    await user.click(screen.getByRole("tab", { name: "儀表板" }));
    await screen.findByRole("heading", { level: 1, name: "儀表板" });
    viewClosed();
    answer();

    await user.click(screen.getByRole("tab", { name: "任務列表" }));

    await expectBlockedScreen();
    expect(currentUrl()).toBe(LIST_PATH);
    expect(tabNames()).toEqual(["儀表板", "任務列表"]);
    expect(screen.queryByText("無權限檢視任務列表")).toBeNull();
  });
});

describe("系統管理員的全平台範圍也要過那一格", () => {
  /** Opens the list as a system administrator with two pages and a failing list for (5). */
  async function onList(failing = false) {
    server.use(signedInHandler(SAMPLE_ADMIN));
    let closed = false;
    const rows = Array.from({ length: 20 }, (_, index) =>
      taskItem({ name: `管理員任務 ${String(index + 1)}` }),
    );
    const remove = deleteHandler(() => viewDenied());
    server.use(
      http.get(TASKS_URL, () => {
        if (closed) return viewDenied();
        if (failing) return taskErrorResponse("INTERNAL_ERROR", 500);
        return HttpResponse.json(pageBody({ items: rows, total: 30 }));
      }),
      remove,
    );
    openAt(LIST_PATH);
    if (failing) await screen.findByText("任務列表載入失敗");
    else await screen.findByRole("link", { name: "管理員任務 1" });
    return {
      remove,
      close: () => {
        closed = true;
        viewClosed();
      },
    };
  }

  /** The blocked screen, with none of the admin's tasks. */
  async function expectBlocked(): Promise<void> {
    expect(await screen.findByRole("heading", { level: 1, name: BLOCKED_TITLE })).toBeVisible();
    expect(screen.queryByText(/管理員任務/)).toBeNull();
    expect(screen.queryByText("任務列表載入失敗")).toBeNull();
    expect(screen.queryByText("找不到符合條件的任務")).toBeNull();
    expect(tabNames()).toEqual(["任務列表"]);
  }

  it("[03-01-S06] (1) typing a keyword turns the tab into the blocked screen", async () => {
    const user = userEvent.setup();
    const page = await onList();
    page.close();

    await user.type(screen.getByRole("searchbox"), "情緒");

    await expectBlocked();
  });

  it("[03-01-S06] (2) changing a filter turns the tab into the blocked screen", async () => {
    const user = userEvent.setup();
    const page = await onList();
    page.close();

    await user.selectOptions(screen.getByRole("combobox", { name: "依狀態篩選" }), "draft");

    await expectBlocked();
  });

  it("[03-01-S06] (3) the next page turns the tab into the blocked screen", async () => {
    const user = userEvent.setup();
    const page = await onList();
    page.close();

    await user.click(screen.getByRole("button", { name: "下一頁" }));

    await expectBlocked();
  });

  it("[03-01-S06] (4) confirming a delete closes the dialog and turns the tab into the blocked screen", async () => {
    const user = userEvent.setup();
    const page = await onList();
    const row = screen.getByRole("link", { name: "管理員任務 1" }).closest("tr");
    if (row === null) throw new Error("no row");
    await user.click(within(row).getByRole("button", { name: "刪除" }));
    const dialog = await screen.findByRole("alertdialog");
    page.close();

    await user.click(within(dialog).getByRole("button", { name: "刪除" }));

    await expectBlocked();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(page.remove.count()).toBe(1);
    expect(screen.queryByText("任務已移至封存")).toBeNull();
  });

  it("[03-01-S06] (5) Retry after a failed read turns the tab into the blocked screen, not another error", async () => {
    const user = userEvent.setup();
    const page = await onList(true);
    page.close();

    await user.click(screen.getByRole("button", { name: "重試" }));

    await expectBlocked();
  });
});
