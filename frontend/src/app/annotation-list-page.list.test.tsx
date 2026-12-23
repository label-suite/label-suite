/**
 * The list's states and words on the real page (annotation-list-shell 8.4;
 * spec 04-01 §標記員視圖的清單, §空的與找不到, §分頁): what the three reads
 * become on screen. MSW drives the answers only; which rows a person may see
 * is the backend's, and its integration tests prove it.
 */
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  TASK_ID,
  itemData,
  itemsPageHandler,
  taskData,
  taskDataHandler,
  itemsHandler,
  itemsBody,
} from "@/features/annotation/annotation-list/annotation-fixtures.test-helper";
import { server } from "@/test/msw-server";
import { HttpResponse } from "msw";

import { LIST_PATH, currentRouter, openAt } from "./annotation-list-page.test-helper";

const TASK_URL = `${LIST_PATH}?task_id=${TASK_ID}&role=annotator&run_type=dry_run`;

describe("清單的文案與狀態", () => {
  it("[04-01-S26] 清單沒有排序控制項", async () => {
    server.use(taskDataHandler(taskData()), itemsPageHandler({ items: [itemData()] }));
    openAt(TASK_URL);

    const table = await screen.findByRole("table", { name: "標記清單" });
    expect(within(table).queryByRole("button")).toBeNull();
    expect(screen.queryByRole("combobox", { name: /排序/ })).toBeNull();
  });

  it("[04-01-S27] 篩選後沒有結果的文案: the list has data, the filter finds none", async () => {
    server.use(taskDataHandler(taskData({ itemCount: 10 })), itemsPageHandler({ items: [] }));
    openAt(`${TASK_URL}&status=pending`);

    expect(await screen.findByText("找不到符合條件的資料。")).toBeVisible();
    expect(screen.getByRole("button", { name: "清除篩選" })).toBeVisible();
    expect(screen.queryByText("目前尚無資料。")).toBeNull();
  });

  it("[04-01-S28] 本來就沒有資料的文案, even with a status in the address", async () => {
    server.use(
      taskDataHandler(taskData({ itemCount: 0, workStats: null, resumeDatasetItemId: null })),
      itemsPageHandler({ items: [] }),
    );
    openAt(`${TASK_URL}&status=pending`);

    expect(await screen.findAllByText("目前尚無資料。")).not.toHaveLength(0);
    expect(screen.queryByText("找不到符合條件的資料。")).toBeNull();
    expect(screen.queryByRole("button", { name: "清除篩選" })).toBeNull();
  });

  it("[04-01-S29] 讀取中顯示載入中: not the empty words, not an empty table body", async () => {
    server.use(
      taskDataHandler(taskData()),
      itemsHandler(() => new Promise<Response>(() => undefined)),
    );
    openAt(TASK_URL);

    expect(await screen.findByText("載入中")).toBeVisible();
    expect(screen.queryByText("目前尚無資料。")).toBeNull();
    expect(screen.queryByText("找不到符合條件的資料。")).toBeNull();
    expect(document.querySelectorAll("tbody tr[aria-hidden='true']")).toHaveLength(5);
  });

  it("[04-01-S30] 載入中與空狀態分得出來: loading turns into the empty words", async () => {
    let release: () => void = () => undefined;
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      taskDataHandler(taskData({ itemCount: 0, workStats: null, resumeDatasetItemId: null })),
      itemsHandler(async () => {
        await waiting;
        return HttpResponse.json(itemsBody({ items: [] }));
      }),
    );
    openAt(TASK_URL);
    await screen.findByText("載入中");

    release();

    await waitFor(() => {
      expect(screen.queryByText("載入中")).toBeNull();
    });
    expect(screen.getAllByText("目前尚無資料。").length).toBeGreaterThan(0);
  });

  it("[04-01-S31] 兩種空不混用: a filter that finds none and a list without data say different things", async () => {
    const wordsAt = async (url: string) => {
      openAt(url);
      const shown = await screen.findAllByText(/^(找不到符合條件的資料|目前尚無資料)。$/);
      return [...new Set(shown.map((each) => each.textContent))];
    };
    server.use(taskDataHandler(taskData({ itemCount: 10 })), itemsPageHandler({ items: [] }));
    const filtered = await wordsAt(`${TASK_URL}&status=pending`);
    currentRouter().dispose();
    cleanup();
    server.use(
      taskDataHandler(taskData({ itemCount: 0, workStats: null, resumeDatasetItemId: null })),
      itemsPageHandler({ items: [] }),
    );
    const without = await wordsAt(TASK_URL);

    expect([filtered, without]).toEqual([["找不到符合條件的資料。"], ["目前尚無資料。"]]);
  });

  it("[04-01-S32] 分頁資訊的格式: 「共 6 筆 · 第 1 / 1 頁」", async () => {
    server.use(
      taskDataHandler(taskData()),
      itemsPageHandler({
        items: Array.from({ length: 6 }, (_, index) =>
          itemData({ datasetItemId: `d${String(index)}`, sampleId: `S-${String(index)}` }),
        ),
      }),
    );
    openAt(TASK_URL);

    expect(await screen.findByText("共 6 筆 · 第 1 / 1 頁")).toBeVisible();
  });

  it("[04-01-S113] 每頁筆數三個選項: 20, 50 and 100, 20 by default", async () => {
    server.use(taskDataHandler(taskData()), itemsPageHandler({ items: [itemData()] }));
    openAt(TASK_URL);

    const select = await screen.findByRole("combobox", { name: "每頁筆數" });
    expect(
      within(select)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["20 / 頁", "50 / 頁", "100 / 頁"]);
    expect(select).toHaveValue("20");
  });
});
