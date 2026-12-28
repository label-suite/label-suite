/**
 * The list's states and words on the real page (annotation-list-shell 8.4;
 * spec 04-01 §標記員視圖的清單, §空的與找不到, §分頁): what the three reads
 * become on screen. MSW drives the answers only; which rows a person may see
 * is the backend's, and its integration tests prove it.
 */
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  TASK_ID,
  itemData,
  itemsPageHandler,
  taskData,
  taskDataHandler,
  itemsHandler,
  itemsBody,
  errorResponse,
} from "@/features/annotation/annotation-list/annotation-fixtures.test-helper";
import { server } from "@/test/msw-server";
import { HttpResponse } from "msw";

import { LIST_PATH, currentQuery, currentRouter, openAt } from "./annotation-list-page.test-helper";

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

    expect(
      (await screen.findAllByText("找不到符合條件的資料。")).filter((each) => each.tagName === "P"),
    ).toHaveLength(1);
    // One in the list and one in the filter row above it.
    expect(screen.getAllByRole("button", { name: "清除篩選" })).toHaveLength(2);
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
    // Only the filter row has one, for the status in the address.
    const buttons = screen.getAllByRole("button", { name: "清除篩選" });
    expect(buttons.map((each) => each.closest("[role=search]") !== null)).toEqual([true]);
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

/** An answer the test lets go of when it wants to. */
function held(): { wait: Promise<void>; release: () => void } {
  let release: () => void = () => undefined;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { wait, release };
}

describe("換條件時頁面留著", () => {
  const LONG = "很".repeat(400);
  const FIRST = itemData({ datasetItemId: "d-1", sampleId: "S-甲", summary: LONG });
  const SECOND = itemData({ datasetItemId: "d-2", sampleId: "S-乙", summary: LONG });
  const THIRD = itemData({ datasetItemId: "d-3", sampleId: "S-丙", summary: LONG });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Two rows on the first page and one on the second; a search or a status finds the first alone. */
  function serve(before: (query: URLSearchParams) => Promise<void> | undefined = () => undefined) {
    const items = itemsHandler(async (request) => {
      const query = new URL(request.url).searchParams;
      await before(query);
      if (query.has("search") || query.has("status")) {
        return HttpResponse.json(itemsBody({ items: [FIRST] }));
      }
      const second = query.get("offset") === "20";
      return HttpResponse.json(
        itemsBody({
          items: second ? [THIRD] : [FIRST, SECOND],
          total: 21,
          offset: second ? 20 : 0,
        }),
      );
    });
    server.use(taskDataHandler(taskData({ itemCount: 21 })), items);
    return items;
  }

  it("停頓之後可以接著打: apple, a space, the search applied, then pie", async () => {
    const items = serve();
    const user = userEvent.setup({ delay: 20 });
    openAt(TASK_URL);
    await screen.findByText("S-乙");
    const box = screen.getByRole("searchbox");

    await user.click(box);
    await user.keyboard("apple ");
    await waitFor(() => {
      expect(currentQuery().get("q")).toBe("apple");
      expect(screen.queryByText("S-乙")).toBeNull();
    });
    await user.keyboard("pie");
    expect(screen.getByRole("searchbox")).toBe(box);
    expect(box).toHaveValue("apple pie");
    expect(box).toHaveFocus();
    await waitFor(() => {
      expect(items.urls().at(-1)?.searchParams.get("search")).toBe("apple pie");
    });
    expect(box).toHaveValue("apple pie");
    expect(box).toHaveFocus();
  });

  it("用控制項換條件時舊的列留著: the rows and the page bar stay, marked busy, the focus on the control", async () => {
    const slow = held();
    serve((query) => (query.has("status") ? slow.wait : undefined));
    const user = userEvent.setup();
    openAt(TASK_URL);
    await screen.findByText("S-乙");
    const select = screen.getByRole("combobox", { name: "依完成狀態篩選" });

    await user.selectOptions(select, "saved");

    expect(currentQuery().get("status")).toBe("saved");
    expect(screen.getByText("S-乙")).toBeVisible();
    expect(screen.getByRole("navigation", { name: "分頁" })).toBeVisible();
    expect(screen.getByRole("table", { name: "標記清單" })).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByText("載入中")).toBeNull();
    expect(screen.getByRole("combobox", { name: "依完成狀態篩選" })).toBe(select);
    expect(select).toHaveFocus();
    slow.release();
    await waitFor(() => {
      expect(screen.queryByText("S-乙")).toBeNull();
    });
    expect(select).toHaveFocus();
  });

  it("原來是讀取失敗時換條件顯示載入中: no failure and no earlier rows until the answer is there", async () => {
    const slow = held();
    server.use(
      taskDataHandler(taskData()),
      itemsHandler(async (request) => {
        if (!new URL(request.url).searchParams.has("status")) {
          return errorResponse("INTERNAL_ERROR", 500);
        }
        await slow.wait;
        return HttpResponse.json(itemsBody({ items: [FIRST] }));
      }),
    );
    const user = userEvent.setup();
    openAt(TASK_URL);
    await screen.findByText("標記清單載入失敗");

    await user.selectOptions(screen.getByRole("combobox", { name: "依完成狀態篩選" }), "saved");

    expect(await screen.findByText("載入中")).toBeVisible();
    expect(screen.queryByText("標記清單載入失敗")).toBeNull();
    slow.release();
    expect(await screen.findByText("S-甲")).toBeVisible();
  });

  it("換條件後展開的列: one that is still there stays open, one that left comes back closed", async () => {
    // jsdom has no layout: the cut text is made to overflow.
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(200);
    vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(66);
    serve();
    const user = userEvent.setup();
    openAt(TASK_URL);
    const open = (id: string) => screen.findByRole("button", { name: `展開全文：${id}` });
    await user.click(await open("S-甲"));
    await user.click(await open("S-乙"));
    expect(currentRouter().state.location.pathname).toBe(LIST_PATH);

    await user.type(screen.getByRole("searchbox"), "a");
    await waitFor(() => {
      expect(screen.queryByText("S-乙")).toBeNull();
    });
    expect(screen.getByRole("button", { name: "收合：S-甲" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "清除篩選" }));
    expect(await open("S-乙")).toBeVisible();
    expect(screen.getByRole("button", { name: "收合：S-甲" })).toBeVisible();

    await user.click(screen.getByRole("button", { name: "下一頁" }));
    await open("S-丙");
    await user.click(screen.getByRole("button", { name: "上一頁" }));
    expect(await open("S-甲")).toBeVisible();
    expect(await open("S-乙")).toBeVisible();
  });

  it("選字時不搜尋: nothing is asked before the word is chosen, then once", async () => {
    const items = serve();
    const user = userEvent.setup();
    openAt(TASK_URL);
    await screen.findByText("S-乙");
    const box = screen.getByRole("searchbox");
    const compose = (type: string, data = "") => {
      act(() => {
        box.dispatchEvent(new CompositionEvent(type, { bubbles: true, data }));
      });
    };

    compose("compositionstart");
    compose("compositionupdate", "ㄊㄞ");
    await user.type(box, "ㄊㄞ");
    // A letter that is applied would show 「清除篩選」 at once.
    expect(screen.queryByRole("button", { name: "清除篩選" })).toBeNull();
    await user.clear(box);
    await user.type(box, "台");
    compose("compositionend", "台");
    await waitFor(() => {
      expect(currentQuery().get("q")).toBe("台");
      expect(screen.queryByText("S-乙")).toBeNull();
    });
    expect(items.urls().map((url) => url.searchParams.get("search"))).toEqual([null, "台"]);
  });
});
