/**
 * What changing the task list's conditions leaves behind while the page stays
 * on screen (list-page-stays-mounted specs/task-list).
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

const ALL = [taskItem({ name: "情緒分類" }), taskItem({ name: "新聞實體標註" })];

/** Serves every task without a condition, the first for the keyword 情緒, none for another. */
function serveByKeyword(): void {
  server.use(
    catalogHandler(),
    accessHandler(true),
    listHandler((request) => {
      const keyword = new URL(request.url).searchParams.get("keyword");
      const items = keyword === null ? ALL : ALL.filter((task) => task.name.includes(keyword));
      return HttpResponse.json(pageBody({ items }));
    }),
  );
}

describe("清除篩選後的焦點", () => {
  it("goes to the table from the toolbar's button, which goes away", async () => {
    serveByKeyword();
    const user = userEvent.setup();
    const view = renderTaskList({ url: `${LIST_PATH}?keyword=情緒&status=draft` });
    await screen.findByText("情緒分類");

    screen.getByRole("button", { name: "清除篩選" }).focus();
    await user.keyboard("{Enter}");

    expect(await screen.findByText("新聞實體標註")).toBeVisible();
    expect(view.location()).toBe(LIST_PATH);
    expect(screen.getByRole("searchbox")).toHaveValue("");
    expect(screen.queryByRole("button", { name: "清除篩選" })).toBeNull();
    expect(screen.getByRole("region", { name: "任務列表" })).toHaveFocus();
  });

  it("goes to the table from the empty result's button too", async () => {
    serveByKeyword();
    const user = userEvent.setup();
    renderTaskList({ url: `${LIST_PATH}?keyword=沒有` });
    const clear = await screen.findByRole("button", { name: "清除所有篩選" });

    clear.focus();
    await user.keyboard("{Enter}");

    expect(await screen.findByText("新聞實體標註")).toBeVisible();
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "清除所有篩選" })).toBeNull();
    });
    expect(screen.getByRole("region", { name: "任務列表" })).toHaveFocus();
  });
});
