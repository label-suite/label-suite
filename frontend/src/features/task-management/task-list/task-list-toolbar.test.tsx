/**
 * The toolbar: three filters, 「清除篩選」, the search box and 「新增任務」, and the
 * words of the whole page in both languages (task-list ui-design §元件樹
 * TaskListToolbar, §響應式與 a11y; spec 03-01 Q25, Q31). Whether a keyword or
 * filter really matches a task is verified by the backend integration tests;
 * here only what the page sends is checked.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { afterEach, describe, expect, it } from "vitest";

import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";

import { LIST_PATH, renderTaskList } from "./render-task-list.test-helper";
import {
  accessHandler,
  catalogHandler,
  listHandler,
  pageBody,
  requestLanguage,
  taskItem,
} from "./task-list-fixtures.test-helper";

afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

/** Serves a list that answers every request with `rows` rows of `total`. */
function serveList(total = 3) {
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

/** The query of the last list request. */
function lastQuery(list: ReturnType<typeof listHandler>): URLSearchParams {
  const url = list.urls().at(-1);
  if (url === undefined) throw new Error("no list request");
  return url.searchParams;
}

function select(name: string): HTMLSelectElement {
  const element = screen.getByRole("combobox", { name });
  if (!(element instanceof HTMLSelectElement)) throw new Error(`${name} is not a select`);
  return element;
}

function optionTexts(name: string): string[] {
  return Array.from(select(name).options, (option) => option.text);
}

describe("篩選與清除", () => {
  it("[03-01-S11] 套用篩選後回到第一頁: a filter on page three goes back to the first page", async () => {
    const user = userEvent.setup();
    const list = serveList(60);
    const view = renderTaskList({ url: `${LIST_PATH}?page=3` });
    await screen.findByRole("link", { name: "任務 41" });

    await user.selectOptions(select("依狀態篩選"), "draft");

    await waitFor(() => {
      expect(lastQuery(list).get("status")).toBe("draft");
    });
    expect(lastQuery(list).get("offset")).toBe("0");
    expect(view.location()).toBe(`${LIST_PATH}?status=draft`);
  });

  it("[03-01-S21] 清除所有篩選: the keyword and three filters are cleared, back to the first page", async () => {
    const user = userEvent.setup();
    const list = serveList(60);
    const view = renderTaskList({
      url: `${LIST_PATH}?keyword=abc&output_type=single_label&run_stage=dry_run&status=draft&page=2`,
    });
    await screen.findByRole("link", { name: "任務 21" });

    await user.click(screen.getByRole("button", { name: "清除篩選" }));

    await waitFor(() => {
      expect(view.location()).toBe(LIST_PATH);
    });
    expect(
      screen.getByRole("searchbox", { name: "搜尋任務名稱、輸出類型、標記階段與狀態" }),
    ).toHaveValue("");
    await waitFor(() => {
      expect([...lastQuery(list).keys()].sort()).toEqual(["limit", "offset"]);
    });
    expect(lastQuery(list).get("offset")).toBe("0");
  });

  it("[03-01-S22] 沒有條件時不顯示清除: a box of spaces shows no Clear and sends no keyword", async () => {
    const user = userEvent.setup();
    const list = serveList();
    renderTaskList();
    await screen.findByRole("link", { name: "任務 1" });

    await user.type(screen.getByRole("searchbox"), "   ");
    await new Promise((resolve) => setTimeout(resolve, 350));

    expect(screen.queryByRole("button", { name: "清除篩選" })).toBeNull();
    expect(lastQuery(list).has("keyword")).toBe(false);
  });

  it("[03-01-S23] 有條件時才出現清除: typing a keyword shows Clear", async () => {
    const user = userEvent.setup();
    serveList();
    renderTaskList();
    await screen.findByRole("link", { name: "任務 1" });
    expect(screen.queryByRole("button", { name: "清除篩選" })).toBeNull();

    await user.type(screen.getByRole("searchbox"), "情緒");

    expect(screen.getByRole("button", { name: "清除篩選" })).toBeVisible();
  });

  it("[03-01-S29] 從空結果一鍵清除: back to the unfiltered list", async () => {
    const user = userEvent.setup();
    const list = listHandler((request) => {
      const filtered = new URL(request.url).searchParams.has("status");
      return HttpResponse.json(
        pageBody({ items: filtered ? [] : [taskItem({ name: "全部的任務" })] }),
      );
    });
    server.use(catalogHandler(), accessHandler(true), list);
    const view = renderTaskList({ url: `${LIST_PATH}?status=completed` });

    await user.click(await screen.findByRole("button", { name: "清除所有篩選" }));

    expect(await screen.findByRole("link", { name: "全部的任務" })).toBeVisible();
    expect(view.location()).toBe(LIST_PATH);
  });

  it("[03-01-S46] 標記階段篩選只有兩個選項: no 「未建立清單」", async () => {
    serveList();
    renderTaskList();
    await screen.findByRole("link", { name: "任務 1" });

    expect(optionTexts("依標記階段篩選")).toEqual(["全部標記階段", "試標", "正式標記"]);
  });

  it("輸出類型篩選器的選項來自名單: the catalog's names in its order, nothing else", async () => {
    server.use(
      catalogHandler(
        [
          { key: "free_text", name: "自由文字", group: "pairs" },
          { key: "single_label", name: "單一標籤", group: "single" },
        ],
        [],
      ),
      accessHandler(true),
      listHandler(() => HttpResponse.json(pageBody({ items: [taskItem({ name: "任務 1" })] }))),
    );
    renderTaskList();
    await screen.findByRole("link", { name: "任務 1" });

    expect(optionTexts("依輸出類型篩選")).toEqual(["全部輸出類型", "自由文字", "單一標籤"]);
  });

  it("狀態篩選列出五個狀態", async () => {
    serveList();
    renderTaskList();
    await screen.findByRole("link", { name: "任務 1" });

    expect(optionTexts("依狀態篩選")).toEqual([
      "全部狀態",
      "草稿",
      "試標中",
      "等待 IAA 確認",
      "正式標記中",
      "已完成",
    ]);
  });

  it("keeps at most 200 characters in the search box", async () => {
    serveList();
    renderTaskList();

    expect(await screen.findByRole("searchbox")).toHaveAttribute("maxLength", "200");
  });
});

describe("what the page sends for a keyword or a filter (the API halves of S08–S13 are the backend's)", () => {
  it("sends the typed keyword after the pause, in the interface language", async () => {
    const user = userEvent.setup();
    const list = serveList();
    renderTaskList();
    await screen.findByRole("link", { name: "任務 1" });

    await user.type(screen.getByRole("searchbox"), "草稿");

    await waitFor(() => {
      expect(lastQuery(list).get("keyword")).toBe("草稿");
    });
  });

  it("sends an English keyword with Accept-Language en after a switch", async () => {
    const user = userEvent.setup();
    const languages: string[] = [];
    const list = listHandler((request) => {
      languages.push(requestLanguage(request));
      return HttpResponse.json(pageBody({ items: [taskItem({ name: "任務 1" })] }));
    });
    server.use(catalogHandler(), accessHandler(true), list);
    renderTaskList();
    await screen.findByRole("link", { name: "任務 1" });
    await act(async () => {
      await changeInterfaceLanguage("en");
    });

    await user.type(screen.getByRole("searchbox"), "Draft");

    await waitFor(() => {
      expect(lastQuery(list).get("keyword")).toBe("Draft");
    });
    expect(languages.at(-1)).toBe("en");
  });

  it("sends the chosen output type", async () => {
    const user = userEvent.setup();
    const list = serveList();
    renderTaskList();
    await screen.findByRole("link", { name: "任務 1" });

    await user.selectOptions(select("依輸出類型篩選"), "entity_recognition");

    await waitFor(() => {
      expect(lastQuery(list).get("outputType")).toBe("entity_recognition");
    });
  });
});

describe("新增任務", () => {
  it("is a link to New Task at the toolbar's end", async () => {
    serveList();
    renderTaskList();

    const link = await screen.findByRole("link", { name: "新增任務" });
    expect(link).toHaveAttribute("href", "/task-management/task-new");
    expect(
      within(screen.getByRole("search", { name: "任務搜尋與篩選" })).getByRole("link", {
        name: "新增任務",
      }),
    ).toBe(link);
  });

  it("uses the cta variant, the primary action of the page", async () => {
    serveList();
    renderTaskList();

    expect(await screen.findByRole("link", { name: "新增任務" })).toHaveAttribute(
      "data-variant",
      "cta",
    );
  });
});

describe("語言切換", () => {
  it("[03-01-S65] 切換語言整頁即時更新: the headers, names and first options read the English column of Q31", async () => {
    serveList(30);
    renderTaskList();
    await screen.findByRole("link", { name: "任務 1" });

    await act(async () => {
      await changeInterfaceLanguage("en");
    });

    expect(screen.getByRole("heading", { level: 1, name: "Task List" })).toBeVisible();
    expect(screen.getByText("View and manage all annotation tasks")).toBeVisible();
    const table = screen.getByRole("table", { name: "Task list" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((header) => header.textContent),
    ).toEqual(["Task Name", "Output Types", "Annotation Stage", "Status", "Updated", "Actions"]);
    expect(screen.getByRole("search", { name: "Task search and filters" })).toBeInTheDocument();
    expect(
      screen.getByRole("searchbox", {
        name: "Search by task name, output type, annotation stage or status",
      }),
    ).toHaveAttribute("placeholder", "Search");
    expect(optionTexts("Filter by output type")[0]).toBe("All output types");
    expect(optionTexts("Filter by annotation stage")).toEqual([
      "All annotation stages",
      "Dry Run",
      "Official Run",
    ]);
    expect(optionTexts("Filter by status")[0]).toBe("All statuses");
    expect(screen.getByRole("link", { name: "New Task" })).toBeVisible();
    expect(screen.getByText("30 records · Page 1 / 2")).toBeVisible();
    expect(screen.getByText("Rows per page")).toBeVisible();
    expect(screen.getByRole("button", { name: "Previous page" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next page" })).toBeInTheDocument();
    expect(within(table).getAllByRole("link", { name: "Edit" }).length).toBeGreaterThan(0);
    expect(within(table).getAllByRole("button", { name: "Delete" }).length).toBeGreaterThan(0);
  });

  it("[03-01-S66] 切換語言不清掉篩選: the conditions stay and a shorter result stops on its last page", async () => {
    const list = listHandler((request) => {
      const url = new URL(request.url);
      const offset = Number(url.searchParams.get("offset"));
      const total = requestLanguage(request) === "en" ? 30 : 60;
      const items =
        offset < total
          ? Array.from({ length: Math.min(20, total - offset) }, (_, index) =>
              taskItem({ name: `任務 ${String(offset + index + 1)}` }),
            )
          : [];
      return HttpResponse.json(pageBody({ items, total, offset }));
    });
    server.use(catalogHandler(), accessHandler(true), list);
    const view = renderTaskList({ url: `${LIST_PATH}?keyword=task&status=draft&page=3` });
    await screen.findByRole("link", { name: "任務 41" });

    await act(async () => {
      await changeInterfaceLanguage("en");
    });

    await waitFor(() => {
      expect(view.location()).toBe(`${LIST_PATH}?keyword=task&status=draft&page=2`);
    });
    expect(await screen.findByText("30 records · Page 2 / 2")).toBeVisible();
    expect(screen.getByRole("searchbox")).toHaveValue("task");
    expect(lastQuery(list).get("status")).toBe("draft");
  });
});

describe("輸入法選字", () => {
  it("the box tells when a word is being chosen: its letters are no keyword until it is", async () => {
    const user = userEvent.setup();
    const list = serveList();
    renderTaskList();
    await screen.findByRole("link", { name: "任務 1" });
    const box = screen.getByRole("searchbox");

    act(() => {
      box.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    });
    await user.type(box, "台");
    expect(box).toHaveValue("台");
    expect(screen.queryByRole("button", { name: "清除篩選" })).toBeNull();

    act(() => {
      box.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    });
    expect(screen.getByRole("button", { name: "清除篩選" })).toBeVisible();
    await waitFor(() => {
      expect(lastQuery(list).get("keyword")).toBe("台");
    });
  });
});
