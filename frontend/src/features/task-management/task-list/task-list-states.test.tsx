/**
 * The list area's four screen states (task-list ui-design §畫面狀態 列表區,
 * §資料來源, §讀取設定與快取; clarification D21; spec task-list 「第一次載入、空狀態與
 * 載入失敗都保留表頭」). MSW only drives the screen; whether a person may see a
 * task is verified by the backend integration tests.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { server } from "@/test/msw-server";
import {
  CURRENT_SESSION_URL,
  SESSION_REFRESH_URL,
  sessionBody,
  sessionCreatedResponse,
} from "@/test/session-fixtures";

import { renderTaskList, LIST_PATH } from "./render-task-list.test-helper";
import {
  CATALOG_EN,
  CATALOG_URL,
  CATALOG_ZH,
  accessHandler,
  catalogBody,
  catalogHandler,
  listHandler,
  pageBody,
  pageHandler,
  requestLanguage,
  taskErrorBody,
  taskErrorResponse,
  taskItem,
  viewDenied,
} from "./task-list-fixtures.test-helper";

const HEADERS = ["任務名稱", "輸出類型", "標記階段", "狀態", "更新時間", "操作"];

/** A promise a handler can wait on, and the way to let it through. */
function gate() {
  let open: () => void = () => undefined;
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { wait, open };
}

/** The task table, found by its accessible name. */
function table(): HTMLElement {
  return screen.getByRole("table", { name: "任務列表" });
}

function expectHeaderRow(): void {
  const headers = within(table()).getAllByRole("columnheader");
  expect(headers.map((header) => header.textContent)).toEqual(HEADERS);
}

function pagination(): HTMLElement | null {
  return screen.queryByRole("navigation", { name: "分頁" });
}

describe("第一次載入、空狀態與載入失敗", () => {
  it("[03-01-S70] 第一次載入顯示骨架列: header, toolbar and table head, skeleton rows, no pagination", async () => {
    const answer = gate();
    server.use(
      catalogHandler(),
      accessHandler(true),
      listHandler(async () => {
        await answer.wait;
        return HttpResponse.json(pageBody({ items: [taskItem()] }));
      }),
    );
    renderTaskList();

    expect(await screen.findByRole("heading", { level: 1, name: "任務列表" })).toBeVisible();
    expect(screen.getByRole("search", { name: "任務搜尋與篩選" })).toBeInTheDocument();
    expectHeaderRow();
    expect(table().closest("[aria-busy='true']")).not.toBeNull();
    expect(screen.getByText("載入中", { selector: "[role='status']" })).toBeInTheDocument();
    expect(pagination()).toBeNull();
    expect(screen.queryByText("尚無任務")).not.toBeInTheDocument();
    expect(screen.queryByText("任務列表載入失敗")).not.toBeInTheDocument();
    answer.open();
    expect(await screen.findByRole("link", { name: /示範任務/ })).toBeInTheDocument();
  });

  it("[03-01-S30] 完全沒有任務: the header stays and the table says 尚無任務, not an error", async () => {
    server.use(catalogHandler(), accessHandler(true), pageHandler({ items: [] }));
    renderTaskList();

    expect(await screen.findByText("尚無任務")).toBeVisible();
    expect(
      screen.getByText("你目前沒有任何任務。建立第一個任務以開始標記工作流程。"),
    ).toBeVisible();
    expectHeaderRow();
    expect(screen.queryByText("任務列表載入失敗")).not.toBeInTheDocument();
  });

  it("[03-01-S32] 空狀態不顯示分頁列", async () => {
    server.use(catalogHandler(), accessHandler(true), pageHandler({ items: [] }));
    renderTaskList();

    await screen.findByText("尚無任務");
    expect(pagination()).toBeNull();
  });

  it("[03-01-S33] 尚無任務時只有一顆新增: only the toolbar's New Task", async () => {
    server.use(catalogHandler(), accessHandler(true), pageHandler({ items: [] }));
    renderTaskList();

    await screen.findByText("尚無任務");
    await waitFor(() => {
      expect(screen.getAllByRole("link", { name: "新增任務" })).toHaveLength(1);
    });
    expect(within(table()).queryByRole("link", { name: "新增任務" })).toBeNull();
  });

  it("[03-01-S74] 沒有建立任務權限時不顯示新增: no New Task, and only the first sentence", async () => {
    const access = gate();
    server.use(
      catalogHandler(),
      http.get(/task-list-access$/, async () => {
        await access.wait;
        return HttpResponse.json({
          success: true,
          code: "OK",
          message: "Success",
          data: { canCreateTask: false },
          timestamp: "2026-12-10T08:00:00.000Z",
          traceId: "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
        });
      }),
      pageHandler({ items: [] }),
    );
    renderTaskList();

    await screen.findByText("尚無任務");
    access.open();
    await waitFor(() => {
      expect(screen.getByText("你目前沒有任何任務。")).toBeVisible();
    });
    expect(screen.queryByRole("link", { name: "新增任務" })).toBeNull();
    expect(screen.queryByText(/建立第一個任務以開始標記工作流程/)).toBeNull();
  });

  it("[03-01-S28] 篩選後沒有結果: the header stays, 找不到符合條件的任務 and 清除所有篩選", async () => {
    server.use(catalogHandler(), accessHandler(true), pageHandler({ items: [] }));
    renderTaskList({ url: `${LIST_PATH}?status=completed&keyword=xyz` });

    expect(await screen.findByText("找不到符合條件的任務")).toBeVisible();
    expect(screen.getByText("請調整搜尋條件或清除篩選，重新查詢。")).toBeVisible();
    expect(within(table()).getByRole("button", { name: "清除所有篩選" })).toBeVisible();
    expectHeaderRow();
    expect(pagination()).toBeNull();
  });

  it("[03-01-S71] 沒有任務卻帶條件進來: the filtered empty state, not 尚無任務", async () => {
    server.use(catalogHandler(), accessHandler(true), pageHandler({ items: [] }));
    renderTaskList({ url: `${LIST_PATH}?status=draft` });

    expect(await screen.findByText("找不到符合條件的任務")).toBeVisible();
    expect(screen.queryByText("尚無任務")).not.toBeInTheDocument();
  });

  it("[03-01-S34] 列表載入失敗: the header stays, the error row with Retry, never an empty list", async () => {
    server.use(
      catalogHandler(),
      accessHandler(true),
      listHandler(() => taskErrorResponse("INTERNAL_ERROR", 500)),
    );
    renderTaskList();

    const title = await screen.findByText("任務列表載入失敗");
    expect(title).toHaveClass("text-error");
    expect(screen.getByText("請重試或稍後再回到任務列表。")).toBeVisible();
    expect(within(table()).getByRole("button", { name: "重試" })).toBeVisible();
    expectHeaderRow();
    expect(screen.queryByText("尚無任務")).not.toBeInTheDocument();
    expect(screen.queryByText(/backend message/)).not.toBeInTheDocument();
    expect(pagination()).toBeNull();
  });

  it("a 401 while the sign-in is good is a failed read with Retry, for the list and for the catalog", async () => {
    const user = userEvent.setup();
    let listRefused = true;
    let catalogRefused = false;
    const refused = () =>
      HttpResponse.json(
        { ...taskErrorBody("INTERNAL_ERROR"), code: "AUTH_REQUIRED" },
        { status: 401 },
      );
    server.use(
      http.post(SESSION_REFRESH_URL, () => sessionCreatedResponse()),
      http.get(CURRENT_SESSION_URL, () => HttpResponse.json(sessionBody())),
      accessHandler(true),
      http.get(CATALOG_URL, ({ request }) =>
        catalogRefused
          ? refused()
          : HttpResponse.json(
              catalogBody(requestLanguage(request) === "en" ? CATALOG_EN : CATALOG_ZH),
            ),
      ),
      listHandler(() =>
        listRefused
          ? refused()
          : HttpResponse.json(pageBody({ items: [taskItem({ name: "重試後的任務" })] })),
      ),
    );
    const first = renderTaskList();
    expect(await screen.findByText("任務列表載入失敗")).toBeVisible();

    listRefused = false;
    await user.click(screen.getByRole("button", { name: "重試" }));
    expect(await screen.findByRole("link", { name: "重試後的任務" })).toBeVisible();

    first.unmount();
    catalogRefused = true;
    renderTaskList();
    expect(await screen.findByText("任務列表載入失敗")).toBeVisible();
    expect(screen.getByRole("button", { name: "重試" })).toBeVisible();
  });

  it("a 403 whose recheck then answers a 401 is a failed read, not the blocked page", async () => {
    const list = listHandler((_, n) =>
      n === 1
        ? viewDenied()
        : HttpResponse.json(
            { ...taskErrorBody("INTERNAL_ERROR"), code: "AUTH_REQUIRED" },
            { status: 401 },
          ),
    );
    server.use(
      http.post(SESSION_REFRESH_URL, () => sessionCreatedResponse()),
      http.get(CURRENT_SESSION_URL, () => HttpResponse.json(sessionBody())),
      catalogHandler(),
      accessHandler(true),
      list,
    );
    renderTaskList();

    expect(await screen.findByText("任務列表載入失敗")).toBeVisible();
    expect(screen.getByRole("button", { name: "重試" })).toBeVisible();
  });

  it("[03-01-S35] 載入失敗後重試: Retry shows loading, then the list loads", async () => {
    const user = userEvent.setup();
    const second = gate();
    const list = listHandler(async (_request, n) => {
      if (n === 1) return taskErrorResponse("DATABASE_UNAVAILABLE", 503);
      await second.wait;
      return HttpResponse.json(pageBody({ items: [taskItem({ name: "重試後的任務" })] }));
    });
    server.use(catalogHandler(), accessHandler(true), list);
    renderTaskList();

    await user.click(await screen.findByRole("button", { name: "重試" }));

    const retry = screen.getByRole("button", { name: "重試" });
    expect(retry).toHaveAttribute("aria-busy", "true");
    expect(retry).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText("任務列表載入失敗")).toBeVisible();
    second.open();
    expect(await screen.findByRole("link", { name: "重試後的任務" })).toBeVisible();
    expect(list.count()).toBe(2);
  });

  it("[03-01-S36] 重試時任務已被別人封存: the reloaded list no longer has it", async () => {
    const user = userEvent.setup();
    const kept = taskItem({ name: "留下的任務" });
    server.use(
      catalogHandler(),
      accessHandler(true),
      listHandler((_request, n) =>
        n === 1
          ? taskErrorResponse("INTERNAL_ERROR", 500)
          : HttpResponse.json(pageBody({ items: [kept] })),
      ),
    );
    renderTaskList();

    await user.click(await screen.findByRole("button", { name: "重試" }));

    expect(await screen.findByRole("link", { name: "留下的任務" })).toBeVisible();
    expect(screen.queryByText("被封存的任務")).not.toBeInTheDocument();
  });

  it("輸出類型名單讀不到時當成載入失敗: no list request, the error row, and Retry reads both", async () => {
    const user = userEvent.setup();
    let catalogCalls = 0;
    const list = listHandler(() => HttpResponse.json(pageBody({ items: [taskItem()] })));
    server.use(
      http.get(CATALOG_URL, () => {
        catalogCalls += 1;
        return catalogCalls === 1
          ? taskErrorResponse("INTERNAL_ERROR", 500)
          : HttpResponse.json({
              success: true,
              code: "OK",
              message: "Success",
              data: { outputTypes: [{ key: "single_label", name: "單一標籤", group: "single" }] },
              timestamp: "2026-12-10T08:00:00.000Z",
              traceId: "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5e",
            });
      }),
      accessHandler(true),
      list,
    );
    renderTaskList();

    expect(await screen.findByText("任務列表載入失敗")).toBeVisible();
    expect(list.count()).toBe(0);
    expect(pagination()).toBeNull();

    await user.click(screen.getByRole("button", { name: "重試" }));

    expect(await screen.findByText("單一標籤")).toBeVisible();
    expect(catalogCalls).toBe(2);
    expect(list.count()).toBe(1);
  });

  it("one Retry rereads the catalog and then the list, keeping the error row loading until both answer", async () => {
    const user = userEvent.setup();
    const listGate = gate();
    let catalogCalls = 0;
    const list = listHandler(async () => {
      await listGate.wait;
      return HttpResponse.json(pageBody({ items: [taskItem({ name: "重試後才有的任務" })] }));
    });
    server.use(
      http.get(CATALOG_URL, () => {
        catalogCalls += 1;
        return catalogCalls === 1
          ? taskErrorResponse("INTERNAL_ERROR", 500)
          : HttpResponse.json({
              success: true,
              code: "OK",
              message: "Success",
              data: { outputTypes: [{ key: "single_label", name: "單一標籤", group: "single" }] },
              timestamp: "2026-12-10T08:00:00.000Z",
              traceId: "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5f",
            });
      }),
      accessHandler(true),
      list,
    );
    renderTaskList();
    await user.click(await screen.findByRole("button", { name: "重試" }));

    // The catalog has answered and the list is on its way: still the error row, Retry loading.
    await waitFor(() => {
      expect(list.count()).toBe(1);
    });
    expect(catalogCalls).toBe(2);
    expect(screen.getByText("任務列表載入失敗")).toBeVisible();
    expect(screen.getByRole("button", { name: "重試" })).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByText("載入中", { selector: "[role='status']" })).not.toBeInTheDocument();

    await act(async () => {
      listGate.open();
      await Promise.resolve();
    });
    expect(await screen.findByRole("link", { name: "重試後才有的任務" })).toBeVisible();
    expect(screen.queryByText("任務列表載入失敗")).not.toBeInTheDocument();
  });

  it("one Retry after a failed list rereads the catalog, then the list, keeping the error row loading", async () => {
    const user = userEvent.setup();
    const catalogGate = gate();
    let catalogCalls = 0;
    let accessCalls = 0;
    const list = listHandler((_request, n) =>
      n === 1
        ? taskErrorResponse("INTERNAL_ERROR", 500)
        : HttpResponse.json(pageBody({ items: [taskItem({ name: "名單與列表都重讀了" })] })),
    );
    server.use(
      http.get(CATALOG_URL, async () => {
        catalogCalls += 1;
        if (catalogCalls > 1) await catalogGate.wait;
        return HttpResponse.json({
          success: true,
          code: "OK",
          message: "Success",
          data: { outputTypes: [{ key: "single_label", name: "單一標籤", group: "single" }] },
          timestamp: "2026-12-10T08:00:00.000Z",
          traceId: "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c60",
        });
      }),
      http.get(/task-list-access$/, () => {
        accessCalls += 1;
        return HttpResponse.json({
          success: true,
          code: "OK",
          message: "Success",
          data: { canCreateTask: true },
          timestamp: "2026-12-10T08:00:00.000Z",
          traceId: "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c61",
        });
      }),
      list,
    );
    renderTaskList();
    await user.click(await screen.findByRole("button", { name: "重試" }));

    // The catalog is read again first; the list waits for it.
    await waitFor(() => {
      expect(catalogCalls).toBe(2);
    });
    expect(list.count()).toBe(1);
    expect(screen.getByText("任務列表載入失敗")).toBeVisible();
    expect(screen.getByRole("button", { name: "重試" })).toHaveAttribute("aria-busy", "true");

    await act(async () => {
      catalogGate.open();
      await Promise.resolve();
    });
    expect(await screen.findByRole("link", { name: "名單與列表都重讀了" })).toBeVisible();
    expect(list.count()).toBe(2);
    expect(accessCalls).toBe(2);
  });

  it("列表載入失敗時新增任務照實顯示", async () => {
    server.use(
      catalogHandler(),
      accessHandler(true),
      listHandler(() => taskErrorResponse("INTERNAL_ERROR", 500)),
    );
    renderTaskList();

    await screen.findByText("任務列表載入失敗");
    expect(await screen.findByRole("link", { name: "新增任務" })).toBeVisible();
  });

  it("[03-01-S14] 換頁保留篩選條件: the first page's rows stay until the second page arrives", async () => {
    const user = userEvent.setup();
    const secondPage = gate();
    const first = Array.from({ length: 20 }, (_, index) =>
      taskItem({ name: `第一頁任務 ${String(index + 1)}` }),
    );
    const list = listHandler(async (request) => {
      const offset = new URL(request.url).searchParams.get("offset");
      if (offset === "20") {
        await secondPage.wait;
        return HttpResponse.json(
          pageBody({
            items: [taskItem({ name: "第二頁任務" })],
            total: 21,
            offset: 20,
          }),
        );
      }
      return HttpResponse.json(pageBody({ items: first, total: 21 }));
    });
    server.use(catalogHandler(), accessHandler(true), list);
    const view = renderTaskList({ url: `${LIST_PATH}?status=draft` });

    await screen.findByRole("link", { name: "第一頁任務 1" });
    await user.click(screen.getByRole("button", { name: "下一頁" }));

    await waitFor(() => {
      expect(list.count()).toBe(2);
    });
    expect(screen.getByRole("link", { name: "第一頁任務 1" })).toBeVisible();
    expect(screen.queryByText("載入中", { selector: "[role='status']" })).not.toBeInTheDocument();
    await act(async () => {
      secondPage.open();
      await Promise.resolve();
    });
    expect(await screen.findByRole("link", { name: "第二頁任務" })).toBeVisible();
    expect(view.location()).toBe(`${LIST_PATH}?status=draft&page=2`);
    expect(list.urls().at(-1)?.searchParams.get("status")).toBe("draft");
  });
});
