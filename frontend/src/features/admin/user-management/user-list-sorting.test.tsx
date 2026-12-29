/**
 * Sorting the account list (spec 06-01 §帳號列表; user-list-controls
 * specs/user-management). What is checked here is what the page asks for and
 * shows; the order itself is the backend's, and the stand-in does not sort.
 */
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { changeInterfaceLanguage } from "@/lib/i18n";
import { chooseFilter, filterButton, openOptions } from "@/test/list-filters";
import { server } from "@/test/msw-server";
import { CURRENT_SESSION_URL, SAMPLE_ADMIN, sessionBody } from "@/test/session-fixtures";
import { USERS_URL, managedUser, userErrorResponse, userPageBody } from "@/test/user-fixtures";

import { toolbarClear } from "./clear-buttons.test-helper";
import { renderUserManagement } from "./render-user-management.test-helper";

const PATH = "/admin/user-management";

beforeEach(() => {
  server.use(http.get(CURRENT_SESSION_URL, () => HttpResponse.json(sessionBody(SAMPLE_ADMIN))));
});

afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

/**
 * Serves 45 accounts, the first of a page named by the order asked for;
 * `answer` may take its place. Returns every query, in order.
 */
function serve(
  answer: (n: number) => Response | Promise<Response> | undefined = () => undefined,
): URLSearchParams[] {
  const queries: URLSearchParams[] = [];
  server.use(
    http.get(USERS_URL, ({ request }) => {
      const query = new URL(request.url).searchParams;
      queries.push(query);
      const items = [managedUser({ name: query.get("sort") ?? "default" })];
      return answer(queries.length) ?? HttpResponse.json(userPageBody(items, { total: 45 }));
    }),
  );
  return queries;
}

/** An answer the test lets go of when it wants to. */
function held(): { wait: Promise<void>; release: () => void } {
  let release: () => void = () => undefined;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { wait, release };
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

/** The rows for the order `name` are there. */
async function listed(name: string): Promise<void> {
  expect(await screen.findByRole("cell", { name })).toBeVisible();
}

describe("the order that is sent", () => {
  it.each([
    ["", null],
    ["?sort=name.desc", "name.desc"],
    ["?sort=email.asc", "email.asc"],
    ["?sort=created_at.asc", "created_at.asc"],
    ["?sort=role.asc", null],
  ])("for the URL %j: only a valid one that is not the default", async (query, sent) => {
    const queries = serve();
    renderUserManagement({ url: `${PATH}${query}` });

    expect(await screen.findByRole("cell", { name: sent ?? "default" })).toBeVisible();
    expect(queries.map((each) => each.get("sort"))).toEqual([sent]);
  });
});

describe("the heads", () => {
  it.each([
    ["姓名", "name.asc"],
    ["電子郵件", "email.asc"],
    ["建立時間", "created_at.asc"],
  ])(
    "[06-01-S104] 點表頭改變帳號順序: %s; the old rows stay until the new ones are there",
    async (column, sort) => {
      const slow = held();
      const queries = serve((n) =>
        n === 1
          ? undefined
          : slow.wait.then(() =>
              HttpResponse.json(userPageBody([managedUser({ name: "新的順序" })], { total: 45 })),
            ),
      );
      const user = userEvent.setup();
      const view = renderUserManagement({ url: `${PATH}?role=user&limit=50&page=2` });
      await listed("default");

      await user.click(head(column));

      expect(view.location()).toBe(`${PATH}?role=user&limit=50&sort=${sort}`);
      expect(directions()).toEqual([[column, "ascending"]]);
      expect(screen.getByRole("cell", { name: "default" })).toBeVisible();
      expect(screen.getByRole("table")).toHaveAttribute("aria-busy", "true");
      await waitFor(() => {
        expect(Object.fromEntries(queries.at(-1) ?? [])).toEqual({
          role: "user",
          sort,
          limit: "50",
          offset: "0",
        });
      });
      slow.release();

      await listed("新的順序");
      expect(screen.queryByRole("cell", { name: "default" })).toBeNull();
      expect(head(column)).toHaveFocus();
    },
  );

  it("only three of them sort; the others have neither an arrow nor a button", async () => {
    serve();
    renderUserManagement();
    await listed("default");

    const heads = screen.getAllByRole("columnheader");
    expect(
      heads.map((each) => [each.textContent, each.querySelector("button svg") !== null]),
    ).toEqual([
      ["姓名", true],
      ["電子郵件", true],
      ["系統角色", false],
      ["狀態", false],
      ["建立時間", true],
      ["操作", false],
    ]);
    expect(heads.filter((each) => each.querySelector("button, svg"))).toHaveLength(3);
    expect(directions()).toEqual([["建立時間", "descending"]]);
  });

  it("[06-01-S102] 有條件時才出現清除篩選 (1): the order alone does not bring it", async () => {
    serve();
    renderUserManagement({ url: `${PATH}?sort=name.asc` });
    await listed("name.asc");

    expect(toolbarClear()).toBeNull();
  });

  it("[06-01-S103] 使用者管理清除篩選不改變排序", async () => {
    const queries = serve();
    const user = userEvent.setup();
    const view = renderUserManagement({ url: `${PATH}?q=lin&status=inactive&sort=name.asc` });
    await listed("name.asc");

    await user.click(toolbarClear() ?? document.body);

    expect(view.location()).toBe(`${PATH}?sort=name.asc`);
    expect(screen.getByRole("searchbox")).toHaveFocus();
    expect(directions()).toEqual([["姓名", "ascending"]]);
    await waitFor(() => {
      expect(Object.fromEntries(queries.at(-1) ?? [])).toEqual({
        sort: "name.asc",
        limit: "20",
        offset: "0",
      });
    });
  });

  it("骨架換成列時表頭的焦點還在", async () => {
    const first = held();
    serve((n) =>
      n === 1 ? first.wait.then(() => HttpResponse.json(userPageBody([]))) : undefined,
    );
    const user = userEvent.setup();
    renderUserManagement();
    expect(screen.getByText("載入中")).toBeInTheDocument();
    act(() => {
      head("姓名").focus();
    });

    await user.keyboard("{Enter}");

    expect(head("姓名")).toHaveFocus();
    await listed("name.asc");
    expect(head("姓名")).toHaveFocus();
    first.release();
  });
});

describe("換排序時讀取失敗", () => {
  const failed = () => userErrorResponse("DATABASE_UNAVAILABLE", 503);
  const retry = () => screen.findByRole("button", { name: "重試" });

  it("moves the focus from the head that is gone to 「重試」, which reads the new order", async () => {
    serve((n) => (n === 2 ? failed() : undefined));
    const user = userEvent.setup();
    const view = renderUserManagement();
    await listed("default");
    act(() => {
      head("姓名").focus();
    });

    await user.keyboard("{Enter}");

    expect(await retry()).toHaveFocus();
    expect(view.location()).toBe(`${PATH}?sort=name.asc`);
    await user.keyboard("{Enter}");
    await listed("name.asc");
  });

  it("leaves the focus where the person went meanwhile", async () => {
    const slow = held();
    serve((n) => (n === 2 ? slow.wait.then(failed) : undefined));
    const user = userEvent.setup();
    const view = renderUserManagement();
    await listed("default");

    await user.click(head("姓名"));
    await user.click(screen.getByRole("searchbox"));
    slow.release();

    expect(await retry()).toBeVisible();
    expect(screen.getByRole("searchbox")).toHaveFocus();
    expect(view.location()).toBe(`${PATH}?sort=name.asc`);
  });

  it("moves nothing when another read fails: a filter, or the rows read again after a sort", async () => {
    let down = false;
    serve(() => (down ? failed() : undefined));
    const user = userEvent.setup();
    const view = renderUserManagement();
    await listed("default");
    await user.click(head("姓名"));
    await listed("name.asc");

    down = true;
    await act(() => view.client.invalidateQueries());

    expect(await retry()).toBeVisible();
    expect(document.body).toHaveFocus();
    await chooseFilter("狀態", "停用", user);
    expect(await retry()).toBeVisible();
    expect(filterButton("狀態")).toHaveFocus();
  });
});

const OPTIONS = {
  "zh-TW": [
    "姓名：筆劃少到多",
    "姓名：筆劃多到少",
    "電子郵件：A 到 Z",
    "電子郵件：Z 到 A",
    "建立時間：新到舊",
    "建立時間：舊到新",
  ],
  en: [
    "Name: fewest strokes first",
    "Name: most strokes first",
    "Email: A to Z",
    "Email: Z to A",
    "Created At: newest first",
    "Created At: oldest first",
  ],
} as const;

describe("手機的排序按鈕", () => {
  const sortButton = () => screen.getByRole("button", { name: /^(排序，|Sort, )/ });

  it.each([
    ["zh-TW", "建立時間：新到舊", "排序，建立時間：新到舊"],
    ["en", "Created At: newest first", "Sort, Created At: newest first"],
  ] as const)("[06-01-S110] 手機上帳號列表的排序按鈕: %s", async (language, words, name) => {
    await changeInterfaceLanguage(language);
    serve();
    const user = userEvent.setup();
    renderUserManagement();
    await listed("default");
    expect(sortButton()).toHaveTextContent(words);
    expect(sortButton()).toHaveAccessibleName(name);
    // From 768px the heads take its place; jsdom has no width.
    expect(sortButton().closest('[data-slot="filter"]')).toHaveClass("md:hidden");

    await user.click(sortButton());

    expect(openOptions().map((each) => each.textContent)).toEqual(OPTIONS[language]);
    expect(openOptions().map((each) => each.getAttribute("aria-selected"))).toEqual([
      "false",
      "false",
      "false",
      "false",
      "true",
      "false",
    ]);
  });

  const HEARD = {
    "zh-TW": [
      "已依姓名排序：筆劃少到多",
      "已依姓名排序：筆劃多到少",
      "已依電子郵件排序：A 到 Z",
      "已依電子郵件排序：Z 到 A",
      "已依建立時間排序：新到舊",
      "已依建立時間排序：舊到新",
    ],
    en: [
      "Sorted by Name: fewest strokes first",
      "Sorted by Name: most strokes first",
      "Sorted by Email: A to Z",
      "Sorted by Email: Z to A",
      "Sorted by Created At: newest first",
      "Sorted by Created At: oldest first",
    ],
  } as const;
  const NAMES = {
    "zh-TW": ["姓名", "電子郵件", "建立時間"],
    en: ["Name", "Email", "Created At"],
  } as const;
  const DIRECTIONS = [
    "ascending",
    "descending",
    "ascending",
    "descending",
    "descending",
    "ascending",
  ];

  /** What is heard about the order; the count of the list is another sentence. */
  function spoken(): string[] {
    return screen
      .getAllByRole("status")
      .flatMap(({ textContent }) => (/^(已依|Sorted)/.test(textContent) ? textContent : []));
  }

  it.each(
    (["zh-TW", "en"] as const).flatMap((language) =>
      HEARD[language].map((heard, index) => ({ language, index, heard })),
    ),
  )("[06-01-S111] 帳號列表聽得到排序: $heard", async ({ language, index, heard }) => {
    await changeInterfaceLanguage(language);
    serve();
    const user = userEvent.setup();
    // Sorted by another column before.
    const before = index < 4 ? "created_at.asc" : "name.asc";
    renderUserManagement({ url: `${PATH}?sort=${before}` });
    await listed(before);
    expect(spoken()).toEqual([]);

    await user.click(sortButton());
    await user.click(screen.getByRole("option", { name: OPTIONS[language][index] }));

    await waitFor(() => {
      expect(spoken()).toEqual([heard]);
    });
    expect(sortButton()).toHaveFocus();
    expect(directions()).toEqual([[NAMES[language][Math.floor(index / 2)], DIRECTIONS[index]]]);
  });

  it("says nothing of the order when the language changes", async () => {
    serve();
    renderUserManagement({ url: `${PATH}?sort=name.asc` });
    await listed("name.asc");

    await act(() => changeInterfaceLanguage("en"));

    expect(await screen.findByRole("columnheader", { name: "Name" })).toBeInTheDocument();
    expect(spoken()).toEqual([]);
  });

  it("keeps the focus when the read of the new order fails", async () => {
    serve((n) => (n === 2 ? userErrorResponse("DATABASE_UNAVAILABLE", 503) : undefined));
    const user = userEvent.setup();
    renderUserManagement();
    await listed("default");

    await user.click(sortButton());
    await user.click(screen.getByRole("option", { name: "姓名：筆劃少到多" }));

    expect(await screen.findByRole("button", { name: "重試" })).toBeVisible();
    expect(sortButton()).toHaveFocus();
  });
});
