/**
 * Sorting the task list (spec 03-01 §表頭排序; task-list-controls specs/task-list).
 * What is checked here is what the page asks for and shows; the order itself is
 * the backend's (integration tests), and the stand-in does not sort.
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
  taskErrorResponse,
  taskItem,
} from "./task-list-fixtures.test-helper";

afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

const HEADS = ["任務名稱", "輸出類型", "標記階段", "狀態", "更新時間", "操作"];

/** Serves `total` tasks, whose names say which order was asked for; `answer` may take its place. */
function serve(
  total = 3,
  answer: (request: Request, n: number) => Response | Promise<Response> | undefined = () =>
    undefined,
) {
  const list = listHandler((request, n) => {
    const { searchParams } = new URL(request.url);
    const limit = Number(searchParams.get("limit"));
    const offset = Number(searchParams.get("offset"));
    const count = Math.max(0, Math.min(limit, total - offset));
    const items = Array.from({ length: count }, (_, index) =>
      taskItem({ name: `${searchParams.get("sort") ?? "default"} ${String(offset + index + 1)}` }),
    );
    return answer(request, n) ?? HttpResponse.json(pageBody({ items, total, limit, offset }));
  });
  server.use(catalogHandler(), accessHandler(true), list);
  return list;
}

/** The query of the last list request, as text. */
function asked(list: ReturnType<typeof listHandler>): Record<string, string> {
  return Object.fromEntries(list.urls().at(-1)?.searchParams ?? []);
}

function head(name: string): HTMLElement {
  return screen.getByRole("button", { name });
}

/** The columns that say a direction, with it. */
function directions(): (string | null)[][] {
  return screen
    .getAllByRole("columnheader")
    .filter((each) => each.hasAttribute("aria-sort"))
    .map((each) => [each.textContent, each.getAttribute("aria-sort")]);
}

/** Every sentence the page has for whoever only hears it. */
function spoken(): string[] {
  return screen.getAllByRole("status").flatMap(({ textContent }) => textContent || []);
}

/** An answer the test lets go of when it wants to. */
function held(): { wait: Promise<void>; release: () => void } {
  let release: () => void = () => undefined;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { wait, release };
}

describe("表頭", () => {
  it.each([
    ["the default", "", "任務名稱", "task_name.asc", ["任務名稱", "ascending"]],
    ["the default", "", "更新時間", "updated_at.asc", ["更新時間", "ascending"]],
    [
      "任務名稱 up",
      "&sort=task_name.asc",
      "任務名稱",
      "task_name.desc",
      ["任務名稱", "descending"],
    ],
    ["任務名稱 up", "&sort=task_name.asc", "更新時間", null, ["更新時間", "descending"]],
  ])(
    "[03-01-S87] 點表頭換排序: from %s%s on %s; the old rows stay until the new ones are there",
    async (_, before, column, sort, direction) => {
      const slow = held();
      const list = serve(150, (_request, n) => (n === 1 ? undefined : slow.wait.then(late)));
      const late = () =>
        HttpResponse.json(
          pageBody({ items: [taskItem({ name: "新的順序" })], total: 150, limit: 50 }),
        );
      const kept = "?keyword=task&status=draft&limit=50";
      const view = renderTaskList({ url: `${LIST_PATH}${kept}${before}&page=3` });
      const old = `${before === "" ? "default" : "task_name.asc"} 101`;
      await screen.findByRole("link", { name: old });

      await userEvent.click(head(column));

      expect(view.location()).toBe(`${LIST_PATH}${kept}${sort === null ? "" : `&sort=${sort}`}`);
      expect(view.navigation()).toBe("REPLACE");
      expect(directions()).toEqual([direction]);
      expect(screen.getByRole("link", { name: old })).toBeVisible();
      expect(screen.getByRole("table")).toHaveAttribute("aria-busy", "true");
      await waitFor(() => {
        expect(asked(list)).toEqual({
          keyword: "task",
          status: "draft",
          limit: "50",
          offset: "0",
          ...(sort === null ? {} : { sort }),
        });
      });
      slow.release();

      expect(await screen.findByRole("link", { name: "新的順序" })).toBeVisible();
      expect(screen.queryByRole("link", { name: old })).toBeNull();
      expect(head(column)).toHaveFocus();
    },
  );

  it("[03-01-S88] 不能排序的欄位沒有箭頭", async () => {
    serve();
    renderTaskList();
    await screen.findByRole("link", { name: "default 1" });

    const heads = screen.getAllByRole("columnheader");
    expect(heads.map((each) => each.textContent)).toEqual(HEADS);
    expect(
      heads.filter((each) => each.querySelector("button, svg")).map((each) => each.textContent),
    ).toEqual(["任務名稱", "更新時間"]);
  });

  it("[03-01-S91] 清除篩選不改變排序, and the focus is on the search box", async () => {
    const list = serve();
    const view = renderTaskList({ url: `${LIST_PATH}?status=draft&sort=task_name.desc` });
    await screen.findByRole("link", { name: "task_name.desc 1" });

    await userEvent.click(screen.getByRole("button", { name: "清除篩選" }));

    expect(view.location()).toBe(`${LIST_PATH}?sort=task_name.desc`);
    expect(screen.getByRole("searchbox")).toHaveFocus();
    expect(directions()).toEqual([["任務名稱", "descending"]]);
    await waitFor(() => {
      expect(asked(list)).toEqual({ sort: "task_name.desc", limit: "20", offset: "0" });
    });
  });

  it("[03-01-S92] 只換排序不算有條件 (1): no 「清除篩選」", async () => {
    serve();
    renderTaskList({ url: `${LIST_PATH}?sort=task_name.asc` });

    expect(await screen.findByRole("link", { name: "task_name.asc 1" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "清除篩選" })).toBeNull();
  });

  it("[03-01-S92] 只換排序不算有條件 (2): 「尚無任務」 without any task", async () => {
    serve(0);
    renderTaskList({ url: `${LIST_PATH}?sort=task_name.asc` });

    expect(await screen.findByText("尚無任務")).toBeVisible();
    expect(screen.queryByText("找不到符合條件的任務")).toBeNull();
  });

  it.each(["{Enter}", " "])(
    "用鍵盤換排序後的焦點: %j, also once the new rows are there",
    async (key) => {
      serve();
      renderTaskList();
      await screen.findByRole("link", { name: "default 1" });
      act(() => {
        head("任務名稱").focus();
      });

      await userEvent.keyboard(key);

      expect(head("任務名稱")).toHaveFocus();
      expect(await screen.findByRole("link", { name: "task_name.asc 1" })).toBeVisible();
      expect(head("任務名稱")).toHaveFocus();
    },
  );

  it.each([
    ["the skeleton", "載入中", () => new Promise<Response>(() => undefined)],
    ["no task", "尚無任務", () => HttpResponse.json(pageBody({ items: [] }))],
    ["a failure", "任務列表載入失敗", () => taskErrorResponse("DATABASE_UNAVAILABLE", 503)],
  ])("stands above %s as well, and can be pressed there", async (_, words, answer) => {
    const list = serve(3, (_request, n) => (n === 1 ? answer() : undefined));
    const view = renderTaskList();
    await screen.findByText(words);
    await waitFor(() => {
      expect(list.urls()).toHaveLength(1);
    });
    expect(screen.getAllByRole("columnheader").map((each) => each.textContent)).toEqual(HEADS);

    await userEvent.click(head("任務名稱"));

    expect(view.location()).toBe(`${LIST_PATH}?sort=task_name.asc`);
    expect(await screen.findByRole("link", { name: "task_name.asc 1" })).toBeVisible();
    expect(head("任務名稱")).toHaveFocus();
  });
});

const OPTIONS = {
  "zh-TW": ["任務名稱：筆劃少到多", "任務名稱：筆劃多到少", "更新時間：新到舊", "更新時間：舊到新"],
  en: [
    "Task Name: fewest strokes first",
    "Task Name: most strokes first",
    "Updated: newest first",
    "Updated: oldest first",
  ],
} as const;

describe("手機的排序按鈕", () => {
  /** The sort button, which has no ×. */
  const sortButton = () => screen.getByRole("button", { name: /^(排序，|Sort, )/ });
  const options = () => within(screen.getByRole("listbox")).getAllByRole("option");

  it.each([
    ["zh-TW", "更新時間：新到舊", "排序，更新時間：新到舊"],
    ["en", "Updated: newest first", "Sort, Updated: newest first"],
  ] as const)("[03-01-S95] 手機用排序按鈕: %s", async (language, words, name) => {
    await changeInterfaceLanguage(language);
    serve();
    renderTaskList();
    await screen.findByRole("link", { name: "default 1" });

    expect(sortButton()).toHaveTextContent(words);
    expect(sortButton()).toHaveAccessibleName(name);
    // From 768px the heads take its place; jsdom has no width.
    expect(sortButton().closest('[data-slot="filter"]')).toHaveClass("md:hidden");
    await userEvent.click(sortButton());

    expect(options().map((each) => each.textContent)).toEqual(OPTIONS[language]);
    expect(options().map((each) => each.getAttribute("aria-selected"))).toEqual([
      "false",
      "false",
      "true",
      "false",
    ]);
  });

  it("[03-01-S96] 手機選了排序就套用", async () => {
    const list = serve(60);
    const view = renderTaskList({ url: `${LIST_PATH}?page=2` });
    await screen.findByRole("link", { name: "default 21" });
    await userEvent.click(sortButton());

    await userEvent.click(screen.getByRole("option", { name: "任務名稱：筆劃少到多" }));

    expect(screen.queryByRole("listbox")).toBeNull();
    expect(sortButton()).toHaveTextContent("任務名稱：筆劃少到多");
    expect(sortButton()).toHaveFocus();
    expect(view.location()).toBe(`${LIST_PATH}?sort=task_name.asc`);
    expect(await screen.findByRole("link", { name: "task_name.asc 1" })).toBeVisible();
    expect(asked(list)).toEqual({ sort: "task_name.asc", limit: "20", offset: "0" });
  });

  const HEARD = {
    "zh-TW": [
      "已依任務名稱排序：筆劃少到多",
      "已依任務名稱排序：筆劃多到少",
      "已依更新時間排序：新到舊",
      "已依更新時間排序：舊到新",
    ],
    en: [
      "Sorted by Task Name: fewest strokes first",
      "Sorted by Task Name: most strokes first",
      "Sorted by Updated: newest first",
      "Sorted by Updated: oldest first",
    ],
  } as const;
  const NAMES = { "zh-TW": ["任務名稱", "更新時間"], en: ["Task Name", "Updated"] } as const;

  it.each(
    (["zh-TW", "en"] as const).flatMap((language) =>
      [0, 1, 2, 3].map((index) => ({
        language,
        index,
        option: OPTIONS[language][index] ?? "",
        heard: HEARD[language][index] ?? "",
        head: [NAMES[language][index < 2 ? 0 : 1], index % 3 === 0 ? "ascending" : "descending"],
      })),
    ),
  )("[03-01-S97] 聽得到目前的排序: $heard", async ({ language, index, option, heard, head }) => {
    await changeInterfaceLanguage(language);
    serve();
    // Sorted by the other column before.
    renderTaskList({ url: index < 2 ? LIST_PATH : `${LIST_PATH}?sort=task_name.asc` });
    await screen.findByRole("link", { name: / 1$/ });
    expect(spoken()).toEqual([]);
    await userEvent.click(sortButton());

    await userEvent.click(screen.getByRole("option", { name: option }));

    await waitFor(() => {
      expect(spoken()).toEqual([heard]);
    });
    expect(directions()).toEqual([head]);
  });

  it("says nothing of the order when the language changes", async () => {
    serve();
    renderTaskList({ url: `${LIST_PATH}?sort=task_name.asc` });
    await screen.findByRole("link", { name: "task_name.asc 1" });

    await act(() => changeInterfaceLanguage("en"));

    await screen.findByRole("columnheader", { name: "Task Name" });
    expect(spoken()).toEqual([]);
  });
});
