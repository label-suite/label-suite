/**
 * The toolbar: three filters, 「清除篩選」, the search box and 「新增任務」, and the
 * words of the whole page in both languages (task-list ui-design §元件樹
 * TaskListToolbar, §響應式與 a11y; spec 03-01 Q25, Q31). Whether a keyword or
 * filter really matches a task is verified by the backend integration tests;
 * here only what the page sends is checked.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it } from "vitest";

import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";

import { chooseFilter, filterButton, filterOptions } from "./filters.test-helper";
import { LIST_PATH, renderTaskList } from "./render-task-list.test-helper";
import {
  CATALOG_URL,
  CATALOG_ZH,
  accessHandler,
  catalogBody,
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

/** The three filter buttons and their ×, as [words on it, name], left to right. */
function filterRow(): (string | null)[][] {
  return Array.from(
    document.querySelectorAll('[data-slot="filter"] button:not([data-slot="sort-menu-trigger"])'),
    (each) => [each.textContent, each.getAttribute("aria-label")],
  );
}

describe("篩選與清除", () => {
  it("[03-01-S11] 套用篩選後回到第一頁: a filter on page three goes back to the first page", async () => {
    const list = serveList(60);
    const view = renderTaskList({ url: `${LIST_PATH}?page=3` });
    await screen.findByRole("link", { name: "任務 41" });

    await chooseFilter("狀態", "草稿");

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

    expect(await filterOptions("標記階段")).toEqual(["試標", "正式標記"]);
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

    expect(await filterOptions("輸出類型")).toEqual(["自由文字", "單一標籤"]);
  });

  it("狀態篩選列出五個狀態", async () => {
    serveList();
    renderTaskList();
    await screen.findByRole("link", { name: "任務 1" });

    expect(await filterOptions("狀態")).toEqual([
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

describe("三顆篩選按鈕", () => {
  /** The list with every condition set, on page three. */
  const ALL_SET = `${LIST_PATH}?keyword=task&output_type=single_label&run_stage=dry_run&status=draft&page=3`;

  it.each([
    ["zh-TW", ["輸出類型", "標記階段", "狀態"], /全部(輸出類型|標記階段|狀態)/],
    [
      "en",
      ["Output Types", "Annotation Stage", "Status"],
      /All (output types|annotation stages|statuses)/,
    ],
  ] as const)("[03-01-S82] 篩選按鈕沒選時顯示欄位名稱: %s", async (language, names, all) => {
    await changeInterfaceLanguage(language);
    serveList();
    renderTaskList();
    await screen.findByRole("link", { name: "任務 1" });

    expect(filterRow()).toEqual(names.map((name) => [name, name]));
    expect(document.body.textContent).not.toMatch(all);
  });

  it("[03-01-S83] 選了就套用並顯示值", async () => {
    const list = serveList(60);
    const view = renderTaskList({ url: `${LIST_PATH}?page=3` });
    await screen.findByRole("link", { name: "任務 41" });

    await chooseFilter("狀態", "試標中");

    expect(screen.queryByRole("listbox")).toBeNull();
    expect(filterButton("狀態")).toHaveTextContent(/^試標中$/);
    expect(filterButton("狀態")).toHaveFocus();
    expect(screen.getByRole("button", { name: "清除狀態篩選" })).toBeVisible();
    expect(view.location()).toBe(`${LIST_PATH}?status=dry_run_in_progress`);
    await waitFor(() => {
      expect(lastQuery(list).get("status")).toBe("dry_run_in_progress");
    });
    expect(lastQuery(list).get("offset")).toBe("0");
  });

  it("[03-01-S84] 只清掉一個條件", async () => {
    const user = userEvent.setup();
    serveList(60);
    const view = renderTaskList({ url: ALL_SET });
    await screen.findByRole("link", { name: "任務 41" });

    await user.click(screen.getByRole("button", { name: "清除狀態篩選" }));

    expect(filterButton("狀態")).toHaveTextContent(/^狀態$/);
    expect(filterButton("狀態")).toHaveFocus();
    expect(screen.queryByRole("button", { name: "清除狀態篩選" })).toBeNull();
    expect(view.location()).toBe(
      `${LIST_PATH}?keyword=task&output_type=single_label&run_stage=dry_run`,
    );
  });

  it.each([
    ["{ArrowDown}", { open: true, query: "", focus: "試標中" }],
    ["{Enter}", { open: false, query: "?status=draft", focus: "button" }],
    ["{Escape}", { open: false, query: "", focus: "button" }],
    ["{Tab}", { open: false, query: "", focus: "away" }],
  ] as const)("[03-01-S85] 只用鍵盤操作篩選選單: %s", async (key, { open, query, focus }) => {
    const user = userEvent.setup();
    serveList();
    const view = renderTaskList();
    await screen.findByRole("link", { name: "任務 1" });
    act(() => {
      filterButton("狀態").focus();
    });
    await user.keyboard("{Enter}");
    expect(screen.getByRole("option", { name: "草稿" })).toHaveFocus();

    await user.keyboard(key);

    expect(screen.queryByRole("listbox") !== null).toBe(open);
    expect(view.location()).toBe(`${LIST_PATH}${query}`);
    if (focus === "button") expect(filterButton("狀態")).toHaveFocus();
    else if (focus === "away") {
      expect(filterButton("狀態")).not.toHaveFocus();
      expect(document.body).not.toHaveFocus();
    } else expect(screen.getByRole("option", { name: focus })).toHaveFocus();
  });

  it.each([
    ["zh-TW", ["標記階段", "狀態：試標中", "清除狀態篩選"]],
    ["en", ["Annotation Stage", "Status: Dry Run in Progress", "Clear Status filter"]],
  ] as const)("[03-01-S86] 聽得到篩選按鈕的欄位與值: %s", async (language, heard) => {
    await changeInterfaceLanguage(language);
    serveList();
    renderTaskList({ url: `${LIST_PATH}?status=dry_run_in_progress` });
    await screen.findByRole("link", { name: "任務 1" });

    expect(
      filterRow()
        .slice(1)
        .map(([, name]) => name),
    ).toEqual(heard);
  });

  it("輸出類型的名單還沒回來: the column's name and an ×, never the key, and nothing opens", async () => {
    const user = userEvent.setup();
    let answer: () => void = () => undefined;
    const slow = new Promise<void>((resolve) => {
      answer = resolve;
    });
    serveList();
    server.use(
      http.get(CATALOG_URL, async () => {
        await slow;
        return HttpResponse.json(catalogBody(CATALOG_ZH));
      }),
    );
    renderTaskList({ url: `${LIST_PATH}?output_type=single_label` });

    expect(filterButton("輸出類型")).toHaveTextContent(/^輸出類型$/);
    expect(filterButton("輸出類型")).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("button", { name: "清除輸出類型篩選" })).toBeVisible();
    await user.click(filterButton("輸出類型"));
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(document.body.textContent).not.toContain("single_label");
    answer();

    await waitFor(() => {
      expect(filterButton("輸出類型")).toHaveTextContent(/^單一標籤$/);
    });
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
    const list = serveList();
    renderTaskList();
    await screen.findByRole("link", { name: "任務 1" });

    await chooseFilter("輸出類型", "實體辨識");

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
  it("[03-01-S65] 切換語言整頁即時更新: the headers, buttons and sorting read the English column of Q31", async () => {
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
    expect(filterRow().map(([words]) => words)).toEqual([
      "Output Types",
      "Annotation Stage",
      "Status",
    ]);
    expect(within(table).getByRole("button", { name: "Task Name" })).toHaveAttribute(
      "title",
      "Click to sort",
    );
    expect(within(table).getByRole("button", { name: "Updated" })).toHaveAttribute(
      "title",
      "newest first",
    );
    expect(screen.getByRole("button", { name: "Sort, Updated: newest first" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "New Task" })).toBeVisible();
    expect(screen.getByText("30 records · Page 1 / 2")).toBeVisible();
    expect(screen.getByText("Rows per page")).toBeVisible();
    expect(screen.getByRole("button", { name: "Previous page" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next page" })).toBeInTheDocument();
    expect(within(table).getAllByRole("link", { name: "Edit" }).length).toBeGreaterThan(0);
    expect(within(table).getAllByRole("button", { name: "Delete" }).length).toBeGreaterThan(0);
  });

  it("[03-01-S66] 切換語言不清掉篩選: the conditions and the order stay and a shorter result stops on its last page", async () => {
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
    const view = renderTaskList({
      url: `${LIST_PATH}?keyword=task&output_type=single_label&status=draft&sort=task_name.asc&page=3`,
    });
    await screen.findByRole("link", { name: "任務 41" });

    await act(async () => {
      await changeInterfaceLanguage("en");
    });

    await waitFor(() => {
      expect(view.location()).toBe(
        `${LIST_PATH}?keyword=task&output_type=single_label&status=draft&sort=task_name.asc&page=2`,
      );
    });
    expect(await screen.findByText("30 records · Page 2 / 2")).toBeVisible();
    expect(screen.getByRole("searchbox")).toHaveValue("task");
    expect(filterButton("Output Types")).toHaveTextContent(/^Single Label$/);
    expect(filterButton("Status")).toHaveTextContent(/^Draft$/);
    expect(lastQuery(list).get("outputType")).toBe("single_label");
    expect(lastQuery(list).get("status")).toBe("draft");
    expect(lastQuery(list).get("sort")).toBe("task_name.asc");
    expect(screen.getByRole("columnheader", { name: "Task Name" })).toHaveAttribute(
      "aria-sort",
      "ascending",
    );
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
