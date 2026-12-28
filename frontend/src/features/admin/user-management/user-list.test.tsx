/**
 * The account list on the user management page (spec 06-01 §帳號列表,
 * §資料欄位, §重發設定密碼信; user-management ui-design §畫面狀態, §URL 狀態,
 * §無障礙要點). MSW stands in for the backend only to drive the screen; who may
 * read the list is proven by the backend's integration tests.
 */
import { onlineManager } from "@tanstack/react-query";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getGetCurrentSessionQueryKey } from "@/api/generated/label-suite";
import { chooseFilter, filterButton, openOptions } from "@/test/list-filters";
import { server } from "@/test/msw-server";
import {
  CURRENT_SESSION_URL,
  SAMPLE_ADMIN,
  SESSION_REFRESH_URL,
  sessionBody,
  sessionCreatedResponse,
} from "@/test/session-fixtures";
import { changeInterfaceLanguage, i18n } from "@/lib/i18n";
import {
  ADMIN_ROW,
  DELETED_ROW,
  DISABLED_ROW,
  INVITEE_ROW,
  MEMBER_ROW,
  SAMPLE_ROWS,
  USERS_URL,
  managedUser,
  userErrorBody,
  userErrorResponse,
  userPageBody,
  usersHandler,
} from "@/test/user-fixtures";

import { emptyClear, toolbarClear } from "./clear-buttons.test-helper";
import { renderUserManagement } from "./render-user-management.test-helper";
import { SEARCH_DELAY_MS } from "./use-user-list-params";

/** Every listUsers request's query string, in order. */
let listQueries: URLSearchParams[] = [];

beforeEach(() => {
  listQueries = [];
  server.events.on("request:start", ({ request }) => {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/api/v1/users") {
      listQueries.push(url.searchParams);
    }
  });
  server.use(http.get(CURRENT_SESSION_URL, () => HttpResponse.json(sessionBody(SAMPLE_ADMIN))));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  server.events.removeAllListeners();
  vi.restoreAllMocks();
  // onlineManager is a module-level singleton: the next test starts online.
  onlineManager.setOnline(true);
});

/** The table's body rows, once the real table is shown. */
async function rows(label = "使用者列表"): Promise<HTMLElement[]> {
  await screen.findByRole("cell", { name: SAMPLE_ROWS[0]?.name ?? "" });
  const table = screen.getByRole("table", { name: label });
  return within(table).getAllByRole("row").slice(1);
}

/** The row of the account named `name`. */
function rowOf(name: string): HTMLElement {
  const cell = screen.getByRole("cell", { name });
  const row = cell.closest("tr");
  if (row === null) throw new Error(`no row for ${name}`);
  return row;
}

/**
 * Holds the keyword's pause: from here on the timers move only when the test
 * moves them, and the returned user moves them between its own steps. Testing
 * Library drains each async step with a zero-length timer and moves fake
 * timers only through a `jest` global, so one standing in for Vitest's keeps
 * those steps from hanging.
 */
function holdThePause() {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.stubGlobal("jest", { advanceTimersByTime: (ms: number) => vi.advanceTimersByTime(ms) });
  return userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
}

/** Lets the keyword's pause run out. */
async function passThePause(): Promise<void> {
  await act(async () => {
    vi.advanceTimersByTime(SEARCH_DELAY_MS);
    await Promise.resolve();
  });
}

/**
 * Waits for `check` to pass while the pause is held: it yields to the event
 * loop between tries but never moves the fake clock, so the pause cannot run
 * out while the test waits (Testing Library's `waitFor` would move it).
 */
async function whileThePauseHolds(check: () => void): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      check();
      return;
    } catch (error) {
      if (attempt >= 100) throw error;
      await act(async () => {
        await new Promise<void>((resolve) => {
          setImmediate(resolve);
        });
      });
    }
  }
}

/** The search box. */
function searchBox(): HTMLElement {
  return screen.getByRole("searchbox", { name: "搜尋使用者" });
}

/** Lets a macrotask pass, so a read an event started would have begun. */
async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 60));
  });
}

/** The window regaining focus as TanStack Query hears it: `visibilitychange` on `window`. */
function focusWindow(): void {
  act(() => {
    window.dispatchEvent(new Event("visibilitychange"));
  });
}

/** The connection going away and coming back: `offline`, then `online`, on `window`. */
function reconnect(): void {
  act(() => {
    window.dispatchEvent(new Event("offline"));
    window.dispatchEvent(new Event("online"));
  });
}

describe("the list", () => {
  it("[06-01-S09] lists every account with name, Email, system role, status and creation date", async () => {
    server.use(usersHandler());
    renderUserManagement();

    const body = await rows();
    expect(body).toHaveLength(SAMPLE_ROWS.length);
    const headers = within(screen.getByRole("table")).getAllByRole("columnheader");
    expect(headers.map((header) => header.textContent)).toEqual([
      "姓名",
      "電子郵件",
      "系統角色",
      "狀態",
      "建立時間",
      "操作",
    ]);
    const member = within(rowOf("Alex Wang"));
    expect(member.getByText("alex.wang@example.com")).toBeInTheDocument();
    expect(member.getByText("平台成員")).toBeInTheDocument();
    expect(member.getByText("啟用")).toBeInTheDocument();
    expect(member.getByText(/^\d{4}-\d{2}-\d{2}$/)).toBeInTheDocument();
    expect(within(rowOf("Admin Chen")).getByText("系統管理員")).toBeInTheDocument();
    expect(within(rowOf("Jason Huang")).getByText("停用")).toBeInTheDocument();
    expect(screen.queryByText("super_admin")).toBeNull();
    expect(screen.queryByText("inactive")).toBeNull();
    expect(screen.getByText("共 5 筆", { selector: "[role='status']" })).toBeInTheDocument();
  });

  it("[06-01-S16] keeps the backend's newest-first order and asks for no other sort", async () => {
    server.use(usersHandler([INVITEE_ROW, MEMBER_ROW, ADMIN_ROW]));
    renderUserManagement();

    const body = await rows();
    expect(body.map((row) => within(row).getAllByRole("cell")[0]?.textContent)).toEqual([
      "Rachel Su",
      "Alex Wang",
      "Admin Chen",
    ]);
    expect([...(listQueries[0]?.keys() ?? [])].sort()).toEqual(["limit", "offset"]);
  });

  it("[06-01-S17] offers no task role anywhere on the list", async () => {
    server.use(usersHandler());
    renderUserManagement();
    await rows();

    expect(screen.queryByText(/標記員|審核員|專案負責人/)).toBeNull();
    expect(screen.queryByRole("combobox", { name: /任務/ })).toBeNull();
  });

  it("shows the creation date in the device's time zone", async () => {
    const reported = new Intl.DateTimeFormat().resolvedOptions();
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({
      ...reported,
      timeZone: "Asia/Taipei",
    });
    server.use(
      usersHandler([managedUser({ name: "Night Owl", createdAt: "2026-01-17T17:30:00Z" })]),
    );
    renderUserManagement();

    expect(await screen.findByRole("cell", { name: "2026-01-18" })).toBeInTheDocument();
  });
});

describe("searching and filtering", () => {
  it("[06-01-S10] sends the keyword after a pause, from the first page, and keeps it in the URL", async () => {
    const user = userEvent.setup();
    server.use(usersHandler());
    const view = renderUserManagement({ url: "/admin/user-management?page=2" });
    await screen.findByRole("cell", { name: "Rachel Su" });

    await user.type(screen.getByRole("searchbox", { name: "搜尋使用者" }), "lin");

    await waitFor(() => {
      expect(view.location()).toBe("/admin/user-management?q=lin");
    });
    await waitFor(() => {
      expect(listQueries.at(-1)?.get("q")).toBe("lin");
    });
    expect(listQueries.at(-1)?.get("offset")).toBe("0");
    expect(screen.getByRole("searchbox")).toHaveAttribute("placeholder", "搜尋姓名或 Email…");
  });

  it("[06-01-S12] filters by system role, named in screen words, and writes it to the URL", async () => {
    const user = userEvent.setup();
    server.use(usersHandler());
    const view = renderUserManagement();
    await rows();

    await user.click(filterButton("系統角色"));
    expect(openOptions().map((option) => option.textContent)).toEqual(["平台成員", "系統管理員"]);
    await user.click(screen.getByRole("option", { name: "系統管理員" }));

    expect(view.location()).toBe("/admin/user-management?role=super_admin");
    await waitFor(() => {
      expect(listQueries.at(-1)?.get("role")).toBe("super_admin");
    });
  });

  it("[06-01-S13] filters by status with the API's value in the URL, kept when the page changes", async () => {
    const user = userEvent.setup();
    server.use(
      http.get(USERS_URL, () =>
        HttpResponse.json(userPageBody([DISABLED_ROW], { total: 30, limit: 20 })),
      ),
    );
    const view = renderUserManagement();
    await screen.findByRole("cell", { name: "Jason Huang" });

    await chooseFilter("狀態", "停用", user);
    expect(view.location()).toBe("/admin/user-management?status=inactive");
    await user.click(await screen.findByRole("button", { name: "下一頁" }));

    expect(view.location()).toBe("/admin/user-management?status=inactive&page=2");
    await waitFor(() => {
      expect(listQueries.at(-1)?.get("status")).toBe("inactive");
    });
    expect(listQueries.at(-1)?.get("offset")).toBe("20");
  });

  it("[06-01-S11] shows the filtered empty state, not an error, and clears every filter", async () => {
    const user = userEvent.setup();
    server.use(
      http.get(USERS_URL, ({ request }) => {
        const q = new URL(request.url).searchParams.get("q");
        return HttpResponse.json(userPageBody(q === null ? SAMPLE_ROWS : []));
      }),
    );
    const view = renderUserManagement({
      url: "/admin/user-management?q=nobody&role=user&status=active&limit=50",
    });

    expect(await screen.findByText("找不到符合條件的使用者")).toBeInTheDocument();
    expect(screen.getByText("請嘗試清除篩選條件或使用不同的關鍵字")).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("navigation", { name: "分頁" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();

    await user.click(emptyClear());

    expect(view.location()).toBe("/admin/user-management?limit=50");
    expect(screen.getByRole("searchbox")).toHaveValue("");
    expect(filterButton("系統角色")).toHaveTextContent(/^系統角色$/);
    expect(filterButton("狀態")).toHaveTextContent(/^狀態$/);
    expect(await screen.findByRole("cell", { name: "Rachel Su" })).toBeInTheDocument();
  });
});

describe("the filter buttons", () => {
  /** What stands in the toolbar, left to right, as [words on it, name]. */
  function toolbar(): (string | null)[][] {
    return Array.from(document.querySelectorAll('[data-slot="list-toolbar"] :is(button, input)'))
      .filter((each) => each.getAttribute("data-slot") !== "sort-menu-trigger")
      .map((each) => [each.textContent, each.getAttribute("aria-label")]);
  }

  afterEach(async () => {
    await changeInterfaceLanguage("zh-TW");
  });

  it.each([
    ["zh-TW", ["系統角色", "狀態"], "搜尋使用者", "新增使用者", /全部(角色|狀態)/],
    ["en", ["System Role", "Status"], "Search users", "Add User", /All (roles|statuses)/i],
  ] as const)(
    "[06-01-S100] 使用者管理的篩選按鈕與位置: %s",
    async (language, filters, search, add, all) => {
      await changeInterfaceLanguage(language);
      server.use(usersHandler());
      renderUserManagement();
      await rows(language === "en" ? "Users" : undefined);

      expect(toolbar()).toEqual([
        ...filters.map((name) => [name, name]),
        ["", search],
        [add, null],
      ]);
      expect(document.body.textContent).not.toMatch(all);
    },
  );

  it("[06-01-S101] 單獨清掉狀態", async () => {
    const user = userEvent.setup();
    server.use(usersHandler());
    const view = renderUserManagement({ url: "/admin/user-management?role=user&status=deleted" });
    await rows();

    await user.click(screen.getByRole("button", { name: "清除狀態篩選" }));

    expect(filterButton("狀態")).toHaveTextContent(/^狀態$/);
    expect(filterButton("狀態")).toHaveFocus();
    expect(filterButton("系統角色")).toHaveTextContent(/^平台成員$/);
    expect(view.location()).toBe("/admin/user-management?role=user");
    await waitFor(() => {
      expect(listQueries.at(-1)?.has("status")).toBe(false);
    });
    expect(listQueries.at(-1)?.get("role")).toBe("user");
  });

  it("[06-01-S102] 有條件時才出現清除篩選 (2): a status brings it", async () => {
    const user = userEvent.setup();
    server.use(usersHandler());
    renderUserManagement();
    await rows();
    expect(toolbarClear()).toBeNull();

    await chooseFilter("狀態", "停用", user);

    expect(toolbarClear()).toBeVisible();
  });

  it("brings 「清除篩選」 with the first letter, before the keyword is applied", async () => {
    server.use(usersHandler());
    const view = renderUserManagement();
    await rows();
    const user = holdThePause();

    await user.type(searchBox(), "l");

    expect(view.location()).toBe("/admin/user-management");
    expect(toolbarClear()).toBeVisible();
  });
});

describe("searching and filtering while the keyword waits (issue #952)", () => {
  it("[06-01-S13] 待套用期間清空關鍵字後切換狀態: lists 已刪除 without the cleared keyword, once", async () => {
    server.use(usersHandler());
    const view = renderUserManagement({ url: "/admin/user-management?q=old&page=2" });
    await screen.findByRole("cell", { name: "Rachel Su" });
    const user = holdThePause();
    const before = listQueries.length;

    await user.clear(searchBox());
    await chooseFilter("狀態", "已刪除", user);

    expect(view.location()).toBe("/admin/user-management?status=deleted");
    expect(searchBox()).toHaveValue("");
    await whileThePauseHolds(() => {
      expect(listQueries.length).toBe(before + 1);
    });
    expect(listQueries.at(-1)?.has("q")).toBe(false);
    expect(listQueries.at(-1)?.get("status")).toBe("deleted");
    expect(listQueries.at(-1)?.get("offset")).toBe("0");

    await passThePause();

    expect(view.location()).toBe("/admin/user-management?status=deleted");
    expect(searchBox()).toHaveValue("");
    expect(listQueries.length).toBe(before + 1);
    expect(listQueries.at(-1)?.has("q")).toBe(false);
  });

  it("[06-01-S12] 待套用期間清空關鍵字後切換角色: lists 系統管理員 without the cleared keyword, once", async () => {
    server.use(usersHandler());
    const view = renderUserManagement({ url: "/admin/user-management?q=old&page=2" });
    await screen.findByRole("cell", { name: "Rachel Su" });
    const user = holdThePause();
    const before = listQueries.length;

    await user.clear(searchBox());
    await chooseFilter("系統角色", "系統管理員", user);

    expect(view.location()).toBe("/admin/user-management?role=super_admin");
    expect(searchBox()).toHaveValue("");
    await whileThePauseHolds(() => {
      expect(listQueries.length).toBe(before + 1);
    });
    expect(listQueries.at(-1)?.has("q")).toBe(false);
    expect(listQueries.at(-1)?.get("role")).toBe("super_admin");
    expect(listQueries.at(-1)?.get("offset")).toBe("0");

    await passThePause();

    expect(view.location()).toBe("/admin/user-management?role=super_admin");
    expect(searchBox()).toHaveValue("");
    expect(listQueries.length).toBe(before + 1);
    expect(listQueries.at(-1)?.has("q")).toBe(false);
  });

  it("[06-01-S10] 待套用期間輸入新關鍵字後切換篩選: sends the new keyword and the status together, once", async () => {
    server.use(usersHandler());
    const view = renderUserManagement();
    await screen.findByRole("cell", { name: "Rachel Su" });
    const user = holdThePause();
    const before = listQueries.length;

    await user.type(searchBox(), "new");
    await chooseFilter("狀態", "停用", user);

    expect(view.location()).toBe("/admin/user-management?q=new&status=inactive");
    expect(searchBox()).toHaveValue("new");
    await whileThePauseHolds(() => {
      expect(listQueries.length).toBe(before + 1);
    });
    expect(listQueries.at(-1)?.get("q")).toBe("new");
    expect(listQueries.at(-1)?.get("status")).toBe("inactive");

    await passThePause();

    expect(view.location()).toBe("/admin/user-management?q=new&status=inactive");
    expect(searchBox()).toHaveValue("new");
    expect(listQueries.length).toBe(before + 1);
  });

  it("[06-01-S11] 待套用期間按清除篩選: drops the waiting keyword with the filters and keeps the page size", async () => {
    server.use(
      http.get(USERS_URL, ({ request }) => {
        const search = new URL(request.url).searchParams;
        return HttpResponse.json(userPageBody(search.has("role") ? [] : SAMPLE_ROWS));
      }),
    );
    const view = renderUserManagement({
      url: "/admin/user-management?role=user&status=active&limit=50&page=2",
    });
    await screen.findByText("找不到符合條件的使用者");
    const user = holdThePause();

    await user.type(searchBox(), "new");
    await user.click(emptyClear());

    expect(view.location()).toBe("/admin/user-management?limit=50");
    expect(searchBox()).toHaveValue("");
    await whileThePauseHolds(() => {
      expect(listQueries.at(-1)?.has("role")).toBe(false);
    });
    expect(listQueries.at(-1)?.get("limit")).toBe("50");
    expect(listQueries.at(-1)?.get("offset")).toBe("0");

    await passThePause();

    expect(view.location()).toBe("/admin/user-management?limit=50");
    expect(searchBox()).toHaveValue("");
    expect(listQueries.filter((query) => query.has("q"))).toEqual([]);
  });

  it("[06-01-S10] 外部改變關鍵字時搜尋框跟著網址: going elsewhere replaces the waiting text", async () => {
    server.use(usersHandler());
    const view = renderUserManagement({ url: "/admin/user-management?q=old" });
    await screen.findByRole("cell", { name: "Rachel Su" });
    const user = holdThePause();

    await user.clear(searchBox());
    await user.type(searchBox(), "new");
    act(() => {
      view.navigate("/admin/user-management?q=other");
    });

    expect(searchBox()).toHaveValue("other");

    await passThePause();

    expect(view.location()).toBe("/admin/user-management?q=other");
    expect(searchBox()).toHaveValue("other");
    expect(listQueries.filter((query) => query.get("q") === "new")).toEqual([]);
  });

  it("searches an English word that the keyboard keeps open past the pause", async () => {
    server.use(usersHandler());
    renderUserManagement();
    await screen.findByRole("cell", { name: "Rachel Su" });
    const user = holdThePause();
    const box = searchBox();

    act(() => {
      box.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
      box.dispatchEvent(
        new CompositionEvent("compositionupdate", { bubbles: true, data: "apple" }),
      );
    });
    await user.type(box, "apple");
    await passThePause();
    await whileThePauseHolds(() => {
      expect(listQueries.map((query) => query.get("q"))).toEqual([null, "apple"]);
    });
    expect(box).toHaveValue("apple");
  });

  it("選字途中不搜尋: the box waits for the chosen word and sends only that, once", async () => {
    server.use(usersHandler());
    renderUserManagement();
    await screen.findByRole("cell", { name: "Rachel Su" });
    const user = holdThePause();
    const box = searchBox();

    act(() => {
      box.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    });
    await user.type(box, "ㄊㄞ");
    await passThePause();
    expect(box).toHaveValue("ㄊㄞ");
    expect(listQueries.filter((query) => query.has("q"))).toEqual([]);

    await user.clear(box);
    await user.type(box, "台");
    act(() => {
      box.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    });
    await passThePause();
    await whileThePauseHolds(() => {
      expect(listQueries.map((query) => query.get("q"))).toEqual([null, "台"]);
    });
  });
});

describe("pagination", () => {
  it("[06-01-S14] moves to page 2 and keeps the keyword and filters", async () => {
    const user = userEvent.setup();
    server.use(
      http.get(USERS_URL, ({ request }) => {
        const offset = Number(new URL(request.url).searchParams.get("offset"));
        const row = managedUser({
          id: `row-${String(offset)}`,
          name: `Row from ${String(offset)}`,
        });
        return HttpResponse.json(userPageBody([row], { total: 45, offset }));
      }),
    );
    const view = renderUserManagement({ url: "/admin/user-management?q=lin&role=user" });
    expect(await screen.findByText("共 45 筆 · 第 1 / 3 頁")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "上一頁" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "2" }));

    expect(view.location()).toBe("/admin/user-management?q=lin&role=user&page=2");
    expect(await screen.findByRole("cell", { name: "Row from 20" })).toBeInTheDocument();
    expect(screen.getByText("共 45 筆 · 第 2 / 3 頁")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "2" })).toHaveAttribute("aria-current", "page");
    expect(listQueries.at(-1)?.get("q")).toBe("lin");
    expect(listQueries.at(-1)?.get("role")).toBe("user");
  });

  it("[06-01-S15] switches to 50 per page, back to page 1, filters kept", async () => {
    const user = userEvent.setup();
    server.use(usersHandler());
    const view = renderUserManagement({ url: "/admin/user-management?status=active&page=2" });
    await screen.findByRole("cell", { name: "Rachel Su" });

    const size = screen.getByRole("combobox", { name: "每頁顯示" });
    expect(
      within(size)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["20 筆/頁", "50 筆/頁", "100 筆/頁"]);
    await user.selectOptions(size, "50 筆/頁");

    expect(view.location()).toBe("/admin/user-management?status=active&limit=50");
    await waitFor(() => {
      expect(listQueries.at(-1)?.get("limit")).toBe("50");
    });
    expect(listQueries.at(-1)?.get("status")).toBe("active");
  });

  it("[06-01-S15] 待套用期間清空關鍵字後改每頁筆數: 50 per page, page 1, without the cleared keyword", async () => {
    server.use(usersHandler());
    const view = renderUserManagement({ url: "/admin/user-management?q=old&page=2" });
    await screen.findByRole("cell", { name: "Rachel Su" });
    const user = holdThePause();
    const before = listQueries.length;

    await user.clear(searchBox());
    await user.selectOptions(screen.getByRole("combobox", { name: "每頁顯示" }), "50 筆/頁");

    expect(view.location()).toBe("/admin/user-management?limit=50");
    expect(searchBox()).toHaveValue("");
    await whileThePauseHolds(() => {
      expect(listQueries.length).toBe(before + 1);
    });
    expect(listQueries.at(-1)?.has("q")).toBe(false);
    expect(listQueries.at(-1)?.get("limit")).toBe("50");
    expect(listQueries.at(-1)?.get("offset")).toBe("0");

    await passThePause();

    expect(view.location()).toBe("/admin/user-management?limit=50");
    expect(searchBox()).toHaveValue("");
    expect(listQueries.length).toBe(before + 1);
    expect(listQueries.at(-1)?.has("q")).toBe(false);
  });

  it("[06-01-S14] 待套用期間輸入新關鍵字後換頁: page 2 with the new keyword, once", async () => {
    server.use(
      http.get(USERS_URL, ({ request }) => {
        const offset = Number(new URL(request.url).searchParams.get("offset"));
        const row = managedUser({
          id: `row-${String(offset)}`,
          name: `Row from ${String(offset)}`,
        });
        return HttpResponse.json(userPageBody([row], { total: 45, offset }));
      }),
    );
    const view = renderUserManagement({ url: "/admin/user-management?q=old" });
    await screen.findByText("共 45 筆 · 第 1 / 3 頁");
    const user = holdThePause();
    const before = listQueries.length;

    await user.clear(searchBox());
    await user.type(searchBox(), "new");
    await user.click(screen.getByRole("button", { name: "2" }));

    expect(view.location()).toBe("/admin/user-management?q=new&page=2");
    expect(searchBox()).toHaveValue("new");
    await whileThePauseHolds(() => {
      expect(listQueries.length).toBe(before + 1);
    });
    expect(listQueries.at(-1)?.get("q")).toBe("new");
    expect(listQueries.at(-1)?.get("offset")).toBe("20");

    await passThePause();

    expect(view.location()).toBe("/admin/user-management?q=new&page=2");
    expect(searchBox()).toHaveValue("new");
    expect(listQueries.length).toBe(before + 1);
  });

  it("keeps the old rows, marked busy, while the next page is read", async () => {
    const user = userEvent.setup();
    let release: () => void = () => undefined;
    server.use(
      http.get(USERS_URL, async ({ request }) => {
        const offset = Number(new URL(request.url).searchParams.get("offset"));
        if (offset > 0) {
          await new Promise<void>((resolve) => {
            release = resolve;
          });
        }
        return HttpResponse.json(
          userPageBody([offset > 0 ? MEMBER_ROW : INVITEE_ROW], { total: 30, offset }),
        );
      }),
    );
    renderUserManagement();
    await screen.findByRole("cell", { name: "Rachel Su" });

    await user.click(screen.getByRole("button", { name: "下一頁" }));

    await waitFor(() => {
      expect(screen.getByRole("table", { name: "使用者列表" })).toHaveAttribute(
        "aria-busy",
        "true",
      );
    });
    expect(screen.getByRole("cell", { name: "Rachel Su" })).toBeInTheDocument();
    release();
    expect(await screen.findByRole("cell", { name: "Alex Wang" })).toBeInTheDocument();
  });

  it("[06-01-S95] moves a page past the last page back to the first page and tidies the URL", async () => {
    server.use(
      http.get(USERS_URL, ({ request }) => {
        const offset = Number(new URL(request.url).searchParams.get("offset"));
        return HttpResponse.json(
          userPageBody(offset >= 40 ? [] : [MEMBER_ROW], { total: 25, offset }),
        );
      }),
    );
    const view = renderUserManagement({ url: "/admin/user-management?page=9" });

    expect(await screen.findByRole("cell", { name: "Alex Wang" })).toBeInTheDocument();
    expect(view.location()).toBe("/admin/user-management");
    expect(screen.getByText("共 25 筆 · 第 1 / 2 頁")).toBeInTheDocument();
    expect(screen.queryByText("找不到符合條件的使用者")).toBeNull();
  });
});

describe("the URL's page", () => {
  it("[06-01-S93] writes the conditions, limit and page to the URL and restores them on reload", async () => {
    const user = userEvent.setup();
    server.use(
      http.get(USERS_URL, ({ request }) => {
        const offset = Number(new URL(request.url).searchParams.get("offset"));
        return HttpResponse.json(userPageBody([MEMBER_ROW], { total: 120, limit: 50, offset }));
      }),
    );
    const first = renderUserManagement();
    await screen.findByRole("cell", { name: "Alex Wang" });
    await user.type(searchBox(), "lin");
    await chooseFilter("系統角色", "平台成員", user);
    await chooseFilter("狀態", "啟用", user);
    await user.selectOptions(screen.getByRole("combobox", { name: "每頁顯示" }), "50 筆/頁");
    await user.click(await screen.findByRole("button", { name: "2" }));
    const url = first.location();
    expect(url).toBe("/admin/user-management?q=lin&role=user&status=active&limit=50&page=2");
    first.unmount();
    listQueries = [];

    const reload = renderUserManagement({ url });

    expect(await screen.findByRole("cell", { name: "Alex Wang" })).toBeInTheDocument();
    expect(searchBox()).toHaveValue("lin");
    expect(filterButton("系統角色")).toHaveTextContent(/^平台成員$/);
    expect(filterButton("狀態")).toHaveTextContent(/^啟用$/);
    expect(screen.getByRole("combobox", { name: "每頁顯示" })).toHaveValue("50");
    expect(screen.getByRole("button", { name: "2" })).toHaveAttribute("aria-current", "page");
    expect(reload.location()).toBe(url);
    expect(Object.fromEntries(listQueries.at(-1) ?? [])).toEqual({
      q: "lin",
      role: "user",
      status: "active",
      limit: "50",
      offset: "50",
    });
  });

  it.each(["0", "-1", "1.5", "abc"])(
    "[06-01-S94] loads the first page and tidies the URL when page is %s",
    async (page) => {
      server.use(usersHandler());
      const view = renderUserManagement({ url: `/admin/user-management?page=${page}` });

      await rows();

      expect(view.location()).toBe("/admin/user-management");
      expect(listQueries.every((query) => query.get("offset") === "0")).toBe(true);
      expect(screen.queryByRole("alert")).toBeNull();
    },
  );

  it("[06-01-S96] reads page=007 as page 7 and tidies it to page=7", async () => {
    server.use(
      http.get(USERS_URL, ({ request }) => {
        const offset = Number(new URL(request.url).searchParams.get("offset"));
        return HttpResponse.json(userPageBody([MEMBER_ROW], { total: 200, offset }));
      }),
    );
    const view = renderUserManagement({ url: "/admin/user-management?page=007" });

    expect(await screen.findByText("共 200 筆 · 第 7 / 10 頁")).toBeInTheDocument();
    expect(view.location()).toBe("/admin/user-management?page=7");
    expect(listQueries.at(-1)?.get("offset")).toBe("120");
  });

  it("[06-01-S98] keeps parameters it does not know when it tidies the page", async () => {
    server.use(usersHandler());
    const view = renderUserManagement({ url: "/admin/user-management?from=mail&page=abc" });

    await rows();

    expect(view.location()).toBe("/admin/user-management?from=mail");
  });

  it("[06-01-S99] reads an old offset link as the first page and drops the offset", async () => {
    server.use(usersHandler());
    const view = renderUserManagement({ url: "/admin/user-management?q=lin&offset=20" });

    await rows();

    expect(view.location()).toBe("/admin/user-management?q=lin");
    expect(listQueries.every((query) => query.get("limit") === "20")).toBe(true);
    expect(listQueries.every((query) => query.get("offset") === "0")).toBe(true);
  });
});

describe("row marks and actions", () => {
  it("[06-01-S44] shows 重發設定密碼信 only on the active account still waiting for a link", async () => {
    server.use(usersHandler());
    renderUserManagement();
    await rows();

    expect(
      within(rowOf("Rachel Su")).getByRole("button", { name: "重發設定密碼信 Rachel Su" }),
    ).toBeInTheDocument();
    for (const name of ["Alex Wang", "Admin Chen", "Iris Tsai", "Jason Huang"]) {
      expect(within(rowOf(name)).queryByRole("button", { name: /重發設定密碼信/ })).toBeNull();
    }
  });

  it("[06-01-S50] marks 信未寄出 with its explanation only where the backend says the mail was not sent", async () => {
    server.use(
      usersHandler([
        managedUser({
          id: "a",
          name: "Pending A",
          passwordSetupPending: true,
          setupMailUnsent: true,
        }),
        managedUser({ id: "b", name: "Ready B" }),
      ]),
    );
    renderUserManagement();
    await screen.findByRole("cell", { name: "Pending A" });

    const mark = within(rowOf("Pending A")).getByText("信未寄出");
    expect(mark).toHaveAttribute("title", "這個部署沒有設定寄信服務，設定密碼連結在伺服器紀錄裡");
    expect(within(rowOf("Ready B")).queryByText("信未寄出")).toBeNull();
  });

  it("has neither resend nor 信未寄出 on a disabled invitee or a Google-only account", async () => {
    server.use(
      usersHandler([
        managedUser({
          id: "a",
          name: "Disabled Invitee",
          status: "inactive",
          passwordSetupPending: true,
          setupMailUnsent: false,
        }),
        managedUser({
          id: "g",
          name: "Google Only",
          passwordSetupPending: false,
          setupMailUnsent: false,
        }),
      ]),
    );
    renderUserManagement();
    await screen.findByRole("cell", { name: "Disabled Invitee" });

    for (const name of ["Disabled Invitee", "Google Only"]) {
      expect(within(rowOf(name)).queryByRole("button", { name: /重發設定密碼信/ })).toBeNull();
      expect(within(rowOf(name)).queryByText("信未寄出")).toBeNull();
    }
    expect(
      within(rowOf("Disabled Invitee")).getByRole("button", { name: "啟用 Disabled Invitee" }),
    ).toBeInTheDocument();
  });

  it("[06-01-S38] gives the Seeder admin a reachable but inert 停用 named by DS-08, which opens nothing", async () => {
    const user = userEvent.setup();
    server.use(usersHandler());
    renderUserManagement();
    await rows();

    const seederDisable = within(rowOf("Iris Tsai")).getByRole("button", {
      name: "Seeder 管理員不可停用",
    });
    expect(seederDisable).toHaveAttribute("aria-disabled", "true");
    expect(seederDisable).toHaveAttribute("title", "Seeder 管理員不可停用");
    expect(seederDisable).not.toBeDisabled();
    await user.click(seederDisable);

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(
      within(rowOf("Iris Tsai")).getByRole("button", { name: "編輯 Iris Tsai" }),
    ).toBeEnabled();
  });

  it("names every row button after its row, with 停用 or 啟用 always last", async () => {
    server.use(usersHandler());
    renderUserManagement();
    await rows();

    const buttons = within(rowOf("Rachel Su")).getAllByRole("button");
    expect(
      buttons.map((button) =>
        button.textContent === "" ? button.getAttribute("aria-label") : button.textContent,
      ),
    ).toEqual(["編輯", "查看 Rachel Su 的異動紀錄", "重發設定密碼信", "停用"]);
    expect(buttons[0]).toHaveAccessibleName("編輯 Rachel Su");
    expect(buttons[3]).toHaveAccessibleName("停用 Rachel Su");
  });
});

describe("deleted accounts (account-deletion ui-design §元件樹 UserTable, §URL 狀態)", () => {
  /** Answers listUsers by the status asked for: deleted rows only under 已刪除. */
  function byStatusHandler(deleted: readonly (typeof DELETED_ROW)[] = [DELETED_ROW]) {
    return http.get(USERS_URL, ({ request }) => {
      const search = new URL(request.url).searchParams;
      if (search.get("status") !== "deleted")
        return HttpResponse.json(userPageBody([DISABLED_ROW]));
      return HttpResponse.json(userPageBody(search.get("q") === null ? deleted : []));
    });
  }

  it("[06-01-S71] shows a deleted row as DL-10 and 「—」, with only the history button", async () => {
    server.use(byStatusHandler());
    renderUserManagement({ url: "/admin/user-management?status=deleted" });

    const nameCell = await screen.findByRole("cell", { name: "已刪除的使用者 #7KQ2MX" });
    expect(nameCell).not.toHaveClass("font-semibold");
    expect(nameCell).toHaveClass("text-muted-foreground");
    const row = within(rowOf("已刪除的使用者 #7KQ2MX"));
    const emailCell = row.getByRole("cell", { name: "—" });
    expect(emailCell).toHaveClass("text-muted-foreground");
    expect(row.getByText("已刪除")).toBeInTheDocument();
    expect(row.getByText("平台成員")).toBeInTheDocument();
    expect(row.getByText(/^\d{4}-\d{2}-\d{2}$/)).toBeInTheDocument();
    const buttons = row.getAllByRole("button");
    expect(buttons).toHaveLength(1);
    expect(buttons[0]).toHaveAccessibleName("查看 已刪除的使用者 #7KQ2MX 的異動紀錄");
    expect(screen.queryByText(/null|invalid|deleted/)).toBeNull();
  });

  it("[06-01-S71] says Deleted user #code and Deleted in the English interface", async () => {
    await i18n.changeLanguage("en");
    server.use(byStatusHandler());
    renderUserManagement({ url: "/admin/user-management?status=deleted" });

    await screen.findByRole("cell", { name: "Deleted user #7KQ2MX" });
    const row = within(rowOf("Deleted user #7KQ2MX"));
    expect(row.getByText("Deleted")).toBeInTheDocument();
    expect(row.getByRole("button")).toHaveAccessibleName(
      expect.stringContaining("Deleted user #7KQ2MX") as string,
    );
  });

  it("[06-01-S73] asks for no status while none is chosen and lists the disabled account, not the deleted one", async () => {
    server.use(byStatusHandler());
    renderUserManagement();

    await screen.findByRole("cell", { name: "Jason Huang" });
    expect(listQueries[0]?.has("status")).toBe(false);
    expect(screen.queryByText(/已刪除的使用者/)).toBeNull();
  });

  it("[06-01-S82] offers three statuses in order and lists only deleted accounts under 已刪除", async () => {
    const user = userEvent.setup();
    server.use(byStatusHandler());
    const view = renderUserManagement();
    await screen.findByRole("cell", { name: "Jason Huang" });

    await user.click(filterButton("狀態"));
    expect(openOptions().map((option) => option.textContent)).toEqual(["啟用", "停用", "已刪除"]);
    await user.click(screen.getByRole("option", { name: "已刪除" }));

    expect(view.location()).toBe("/admin/user-management?status=deleted");
    expect(await screen.findByRole("cell", { name: "已刪除的使用者 #7KQ2MX" })).toBeInTheDocument();
    expect(listQueries.at(-1)?.get("status")).toBe("deleted");
    expect(screen.queryByRole("cell", { name: "Jason Huang" })).toBeNull();
  });

  it("[06-01-S83] shows the filtered empty state, not an error, when no account is deleted", async () => {
    const user = userEvent.setup();
    server.use(byStatusHandler([]));
    const view = renderUserManagement({ url: "/admin/user-management?status=deleted" });

    expect(await screen.findByText("找不到符合條件的使用者")).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();

    await user.click(emptyClear());

    expect(view.location()).toBe("/admin/user-management");
    expect(await screen.findByRole("cell", { name: "Jason Huang" })).toBeInTheDocument();
  });

  it("[06-01-S84] finds no deleted account by a keyword under 已刪除 and shows the filtered empty state", async () => {
    const user = userEvent.setup();
    server.use(byStatusHandler());
    renderUserManagement({ url: "/admin/user-management?status=deleted" });
    await screen.findByRole("cell", { name: "已刪除的使用者 #7KQ2MX" });

    await user.type(screen.getByRole("searchbox", { name: "搜尋使用者" }), "lin");

    expect(await screen.findByText("找不到符合條件的使用者")).toBeInTheDocument();
    expect(listQueries.at(-1)?.get("q")).toBe("lin");
    expect(listQueries.at(-1)?.get("status")).toBe("deleted");
    expect(screen.queryByText(/已刪除的使用者/)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("loading and failure", () => {
  it("draws the skeleton in the same table: its head is still there once the rows are", async () => {
    let answer: () => void = () => undefined;
    const slow = new Promise<void>((resolve) => {
      answer = resolve;
    });
    server.use(
      http.get(USERS_URL, async () => {
        await slow;
        return HttpResponse.json(userPageBody(SAMPLE_ROWS));
      }),
    );
    renderUserManagement();
    expect(await screen.findByText("載入中")).toBeInTheDocument();
    const table = screen.getByRole("table", { name: "使用者列表" });
    const heads = screen.getAllByRole("columnheader");
    expect(table).toHaveAttribute("aria-busy", "true");
    expect(table.closest("div[aria-busy='true']")).not.toBeNull();
    expect(within(table).getAllByRole("row")).toHaveLength(6);

    answer();

    await rows();
    expect(screen.getAllByRole("columnheader")).toEqual(heads);
    expect(heads.every((head) => head.isConnected)).toBe(true);
    expect(table).not.toHaveAttribute("aria-busy");
    expect(table.closest("[aria-busy]")).toBeNull();
    expect(screen.queryByText("載入中")).toBeNull();
  });

  it("draws the toolbar at once and a table skeleton until the first answer, with a status line", async () => {
    server.use(
      http.get(USERS_URL, async () => {
        await delay("infinite");
        return HttpResponse.error();
      }),
    );
    renderUserManagement();

    expect(screen.getByRole("searchbox", { name: "搜尋使用者" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "新增使用者" })).toBeEnabled();
    expect(await screen.findByText("載入中", { selector: "[role='status']" })).toBeInTheDocument();
    expect(document.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(5);
    expect(screen.getAllByRole("columnheader")).toHaveLength(6);
  });

  it("shows ST-02 with 重試 when the list cannot be read, keeps the toolbar, and reads again", async () => {
    const user = userEvent.setup();
    let calls = 0;
    server.use(
      http.get(USERS_URL, () => {
        calls += 1;
        return calls === 1
          ? userErrorResponse("INTERNAL_ERROR", 500)
          : HttpResponse.json(userPageBody(SAMPLE_ROWS));
      }),
    );
    renderUserManagement();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("平台暫時沒有回應，請稍後再試。");
    expect(screen.getByRole("searchbox")).toBeEnabled();
    await user.click(within(alert).getByRole("button", { name: "重試" }));

    expect(await screen.findByRole("cell", { name: "Rachel Su" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a 401 while the sign-in is good shows the same error with 重試, and hands nothing over", async () => {
    server.use(
      http.post(SESSION_REFRESH_URL, () => sessionCreatedResponse(SAMPLE_ADMIN)),
      http.get(USERS_URL, () => userErrorResponse("AUTH_REQUIRED", 401)),
    );
    const view = renderUserManagement();
    const sessionKey = getGetCurrentSessionQueryKey();
    view.client.setQueryData(sessionKey, { kind: "signedIn", user: SAMPLE_ADMIN });

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("平台暫時沒有回應，請稍後再試。");
    expect(within(alert).getByRole("button", { name: "重試" })).toBeEnabled();
    expect(screen.getByRole("searchbox")).toBeEnabled();
    expect(view.client.getQueryState(sessionKey)?.isInvalidated).toBe(false);
  });

  it("[06-01-S06] shows no account and no error after a 403, drops the cached lists and rechecks the session", async () => {
    const user = userEvent.setup();
    let calls = 0;
    server.use(
      http.get(USERS_URL, () => {
        calls += 1;
        return calls === 1
          ? HttpResponse.json(userPageBody(SAMPLE_ROWS))
          : userErrorResponse("PERMISSION_DENIED", 403);
      }),
    );
    const view = renderUserManagement();
    const sessionKey = getGetCurrentSessionQueryKey();
    view.client.setQueryData(sessionKey, { kind: "signedIn", user: SAMPLE_ADMIN });
    await screen.findByRole("cell", { name: "Rachel Su" });

    // Demoted elsewhere: the next read (here, a filter change) is refused.
    await chooseFilter("系統角色", "平台成員", user);

    // The guard observes the session query in the app; here its invalidation is the handover.
    await waitFor(() => {
      expect(view.client.getQueryState(sessionKey)?.isInvalidated).toBe(true);
    });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: "重試" })).toBeNull();
    expect(screen.queryByText(/@example\.com/)).toBeNull();
    const cached = view.client.getQueryCache().findAll({ queryKey: ["/api/v1/users"] });
    expect(cached.map((query) => query.state.data)).toEqual(cached.map(() => undefined));
    expect(view.notices).toEqual([]);
    const requests = listQueries.length;
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(listQueries.length).toBe(requests);
  });
});

describe("no read when the window regains focus or the connection comes back (spec 07-02 §權限或資料失效 第 4 條)", () => {
  it("被降級的系統管理員視窗回焦時不被帶離頁面: focus reads nothing; the next filter change is refused and hands over", async () => {
    const user = userEvent.setup();
    let calls = 0;
    server.use(
      http.get(USERS_URL, () => {
        calls += 1;
        return calls === 1
          ? HttpResponse.json(userPageBody(SAMPLE_ROWS))
          : userErrorResponse("PERMISSION_DENIED", 403);
      }),
    );
    const view = renderUserManagement();
    const sessionKey = getGetCurrentSessionQueryKey();
    view.client.setQueryData(sessionKey, { kind: "signedIn", user: SAMPLE_ADMIN });
    await screen.findByRole("cell", { name: "Rachel Su" });

    // Demoted elsewhere; the window only regains focus, which is not an operation.
    focusWindow();
    await settle();

    expect(listQueries).toHaveLength(1);
    expect(view.location()).toBe("/admin/user-management");
    expect(screen.getByRole("cell", { name: "Rachel Su" })).toBeInTheDocument();
    expect(view.client.getQueryState(sessionKey)?.isInvalidated).toBe(false);
    expect(view.notices).toEqual([]);

    // The next operation is the one refused.
    await chooseFilter("系統角色", "平台成員", user);

    await waitFor(() => {
      expect(view.client.getQueryState(sessionKey)?.isInvalidated).toBe(true);
    });
    expect(screen.queryByText(/@example\.com/)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(view.notices).toEqual([]);
  });

  it("恢復連線時不重讀帳號列表: no read when the connection comes back", async () => {
    let calls = 0;
    const newcomer = managedUser({ id: "6e7f8a9b-0c1d-4e2f-8a3b-5c6d7e8f9a0b", name: "New Comer" });
    server.use(
      http.get(USERS_URL, () => {
        calls += 1;
        // Another administrator adds an account after the first read.
        const items = calls === 1 ? SAMPLE_ROWS : [newcomer, ...SAMPLE_ROWS];
        return HttpResponse.json(userPageBody(items));
      }),
    );
    renderUserManagement();
    expect(await rows()).toHaveLength(SAMPLE_ROWS.length);

    reconnect();
    await settle();

    expect(listQueries).toHaveLength(1);
    expect(await rows()).toHaveLength(SAMPLE_ROWS.length);
    expect(screen.queryByRole("cell", { name: "New Comer" })).toBeNull();
    expect(screen.getByRole("navigation", { name: "分頁" })).toHaveTextContent(
      "共 5 筆 · 第 1 / 1 頁",
    );
    expect(searchBox()).toBeEnabled();
  });

  it("列表讀取失敗後恢復連線停在錯誤與重試: the error and 重試 stay and nothing is read", async () => {
    let calls = 0;
    server.use(
      http.get(USERS_URL, () => {
        calls += 1;
        return calls === 1
          ? userErrorResponse("INTERNAL_ERROR", 500)
          : HttpResponse.json(userPageBody(SAMPLE_ROWS));
      }),
    );
    renderUserManagement();
    expect(await screen.findByRole("alert")).toHaveTextContent("平台暫時沒有回應，請稍後再試。");

    reconnect();
    await settle();

    expect(listQueries).toHaveLength(1);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("平台暫時沒有回應，請稍後再試。");
    expect(within(alert).getByRole("button", { name: "重試" })).toBeEnabled();
    expect(screen.queryByRole("cell", { name: "Rachel Su" })).toBeNull();
  });
});

describe("the list's trace id (error-trace-id)", () => {
  it("[07-01-S79] 區塊載入失敗附上追蹤碼: a 503 shows the trace id, and 重試 reads the list again", async () => {
    const user = userEvent.setup();
    let calls = 0;
    server.use(
      http.get(USERS_URL, () => {
        calls += 1;
        return calls === 1
          ? HttpResponse.json(
              { ...userErrorBody("DATABASE_UNAVAILABLE", "x"), traceId: "9c1d7e2a" },
              { status: 503 },
            )
          : HttpResponse.json(userPageBody(SAMPLE_ROWS));
      }),
    );
    renderUserManagement();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/^平台暫時沒有回應，請稍後再試。追蹤碼：9c1d7e2a複製重試$/);
    const retry = within(alert).getByRole("button", { name: "重試" });
    expect(retry).toBeEnabled();
    await user.click(retry);

    expect(await screen.findByRole("cell", { name: "Rachel Su" })).toBeInTheDocument();
    expect(calls).toBe(2);
  });

  it("[07-01-S75] shows no trace id line when the list read loses its connection", async () => {
    server.use(http.get(USERS_URL, () => HttpResponse.error()));
    renderUserManagement();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/^平台暫時沒有回應，請稍後再試。重試$/);
    expect(screen.queryByRole("button", { name: "複製追蹤碼" })).toBeNull();
  });
});
