/**
 * The pagination bar (task-list ui-design §元件樹 TaskListPagination; spec
 * 03-01 §排序與分頁, Q31): the summary, the page size and the page buttons.
 */
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { server } from "@/test/msw-server";

import { LIST_PATH, renderTaskList } from "./render-task-list.test-helper";
import {
  accessHandler,
  catalogHandler,
  listHandler,
  pageBody,
  taskItem,
} from "./task-list-fixtures.test-helper";

/** Serves `total` tasks, paged as the request asks. */
function serveList(total: number) {
  const list = listHandler((request) => {
    const url = new URL(request.url);
    const offset = Number(url.searchParams.get("offset") ?? "0");
    const limit = Number(url.searchParams.get("limit") ?? "20");
    const count = Math.max(0, Math.min(limit, total - offset));
    const items = Array.from({ length: count }, (_, index) =>
      taskItem({ name: `任務 ${String(offset + index + 1)}` }),
    );
    return HttpResponse.json(pageBody({ items, total, limit, offset }));
  });
  server.use(catalogHandler(), accessHandler(true), list);
  return list;
}

function lastQuery(list: ReturnType<typeof listHandler>): URLSearchParams {
  const url = list.urls().at(-1);
  if (url === undefined) throw new Error("no list request");
  return url.searchParams;
}

describe("分頁列", () => {
  it("[03-01-S15] 改每頁筆數回到第一頁: 50 per page, the first page, 「50 筆/頁」", async () => {
    const user = userEvent.setup();
    const list = serveList(120);
    const view = renderTaskList({ url: `${LIST_PATH}?page=3` });
    await screen.findByRole("link", { name: "任務 41" });

    await user.selectOptions(screen.getByRole("combobox", { name: "每頁顯示" }), "50");

    await screen.findByRole("link", { name: "任務 50" });
    expect(lastQuery(list).get("limit")).toBe("50");
    expect(lastQuery(list).get("offset")).toBe("0");
    expect(view.location()).toBe(`${LIST_PATH}?limit=50`);
    const pageSize = screen.getByRole("combobox", { name: "每頁顯示" });
    if (!(pageSize instanceof HTMLSelectElement)) throw new Error("not a select");
    expect(pageSize.selectedOptions[0]?.text).toBe("50 筆/頁");
    expect(screen.getAllByRole("link", { name: /^任務 \d+$/ })).toHaveLength(50);
  });

  it("[03-01-S24] 第一頁的上一頁不能點", async () => {
    serveList(45);
    renderTaskList();
    await screen.findByRole("link", { name: "任務 1" });

    expect(screen.getByRole("button", { name: "上一頁" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "下一頁" })).toBeEnabled();
  });

  it("[03-01-S25] 最後一頁的下一頁不能點", async () => {
    serveList(45);
    renderTaskList({ url: `${LIST_PATH}?page=3` });
    await screen.findByRole("link", { name: "任務 41" });

    expect(screen.getByRole("button", { name: "下一頁" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "上一頁" })).toBeEnabled();
  });

  it("[03-01-S26] 只有一頁時兩邊都不能點", async () => {
    serveList(7);
    renderTaskList();
    await screen.findByRole("link", { name: "任務 1" });

    expect(screen.getByRole("button", { name: "上一頁" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "下一頁" })).toBeDisabled();
    expect(screen.getByText("共 7 筆 · 第 1 / 1 頁")).toBeVisible();
  });

  it("[03-01-S27] 點頁碼直接跳頁: page three of five, the filters kept", async () => {
    const user = userEvent.setup();
    const list = serveList(90);
    const view = renderTaskList({ url: `${LIST_PATH}?status=draft` });
    await screen.findByRole("link", { name: "任務 1" });

    await user.click(screen.getByRole("button", { name: "3" }));

    await screen.findByRole("link", { name: "任務 41" });
    expect(screen.getByText("共 90 筆 · 第 3 / 5 頁")).toBeVisible();
    expect(lastQuery(list).get("status")).toBe("draft");
    expect(lastQuery(list).get("offset")).toBe("40");
    expect(view.location()).toBe(`${LIST_PATH}?status=draft&page=3`);
  });

  it("用 page 大於總頁數的網址進入: the first page, 「第 1 / N 頁」 and no page in the URL", async () => {
    const list = serveList(30);
    const view = renderTaskList({ url: `${LIST_PATH}?page=9` });

    expect(await screen.findByText("共 30 筆 · 第 1 / 2 頁")).toBeVisible();
    expect(view.location()).toBe(LIST_PATH);
    await waitFor(() => {
      expect(lastQuery(list).get("offset")).toBe("0");
    });
    expect(screen.queryByText("找不到符合條件的任務")).not.toBeInTheDocument();
    expect(screen.queryByText("尚無任務")).not.toBeInTheDocument();
  });
});
