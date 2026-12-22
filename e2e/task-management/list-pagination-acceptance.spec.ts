/**
 * One write per change of a paged list's URL (spec page-url-params
 * 「頁次、每頁筆數與列表自己的參數在同一次更新寫進網址」; shared-list-pagination
 * acceptance), in a real browser against the real backend and Vite dev server.
 * Titles are the delta spec's Scenario names; none carries a spec-page ID,
 * because this change delivers no acceptance row of a spec page.
 *
 * Component tests see the router's state only. What they cannot see is what the
 * browser is handed: how many times the address is written, whether a
 * half-tidied one ever appears, and whether the history grows. `watchAddress`
 * records every write that changes the address. The accounts of user management
 * are made up by page.route, since no endpoint creates enough of them at once;
 * the tasks and the member list are real rows.
 */
import type { Page } from "@playwright/test";

import { createAccount } from "../shared/accounts.ts";
import { okEnvelope } from "../shared/api-stubs.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { LANDING_PATH, pathIs, signIn } from "../shared/fixtures/roles.ts";
import { LIST_PATH, member, openList } from "../shared/task-list-page.ts";
import { memberPagination, membersHref } from "../shared/task-members.ts";
import { createTask, createTasks, journeyTag, type TaskStatus } from "../shared/tasks.ts";

const USERS_PATH = "/admin/user-management";
const USERS_API = "/api/v1/users";
const TASKS_API = "/api/v1/tasks";

test.describe.configure({ timeout: 120_000 });

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});

/** One write that changed the address. */
interface AddressWrite {
  /** The history method that made it. */
  method: "replaceState" | "pushState";
  /** The query string it left behind. */
  search: string;
  /** How many entries the history held afterwards. */
  entries: number;
}

/**
 * Records every history write on `page` that changes the address, in order.
 * Call it before the page under test is opened.
 */
async function watchAddress(page: Page): Promise<AddressWrite[]> {
  const writes: AddressWrite[] = [];
  await page.exposeFunction("recordAddressWrite", (write: AddressWrite) => {
    writes.push(write);
  });
  await page.addInitScript(() => {
    const report = (window as unknown as { recordAddressWrite: (write: unknown) => void })
      .recordAddressWrite;
    for (const method of ["replaceState", "pushState"] as const) {
      const original = window.history[method].bind(window.history);
      window.history[method] = (...args: Parameters<History["replaceState"]>) => {
        const before = window.location.href;
        original(...args);
        if (window.location.href === before) return;
        report({ method, search: window.location.search, entries: window.history.length });
      };
    }
  });
  return writes;
}

/** Records the query of every GET of `api`, in order. */
function watchReads(page: Page, api: string): URLSearchParams[] {
  const reads: URLSearchParams[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (request.method() === "GET" && url.pathname === api) reads.push(url.searchParams);
  });
  return reads;
}

/** How many entries the page's history holds. */
function historyLength(page: Page): Promise<number> {
  return page.evaluate(() => window.history.length);
}

/** Signs in a system administrator and answers the account list with `total` made-up accounts. */
async function usersPage(page: Page, total: number): Promise<void> {
  await signIn(page, createAccount({ name: "列表網址管理員", role: "super_admin" }));
  await page.route(
    (url) => url.pathname === USERS_API,
    async (route) => {
      const query = new URL(route.request().url()).searchParams;
      const limit = Number(query.get("limit") ?? "20");
      const offset = Number(query.get("offset") ?? "0");
      const count = Math.max(0, Math.min(limit, total - offset));
      const hasMore = offset + limit < total;
      const items = Array.from({ length: count }, (_, index) => ({
        id: `00000000-0000-4000-8000-${String(offset + index).padStart(12, "0")}`,
        name: `Made Up ${String(offset + index)}`,
        email: `made-up-${String(offset + index)}@example.com`,
        role: "user",
        status: "active",
        isSeeder: false,
        passwordSetupPending: false,
        setupMailUnsent: false,
        createdAt: "2026-01-01T00:00:00Z",
      }));
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: okEnvelope({
          items,
          total,
          limit,
          offset,
          totalPages: Math.ceil(total / limit),
          hasMore,
          nextOffset: hasMore ? offset + limit : null,
        }),
      });
    },
  );
}

/** Signs in a member who annotates `count` tasks named after `name`. */
async function tasksPage(page: Page, name: string, count: number, status?: TaskStatus) {
  const account = member();
  createTasks({
    creator: account,
    name,
    count,
    status,
    members: [{ account, role: "annotator" }],
  });
  await signIn(page, account);
}

/** The pagination bar of the account list and of the task list. */
function bar(page: Page) {
  return page.getByRole("navigation", { name: "分頁", exact: true });
}

/**
 * Types `keyword` and goes to page 2 while the page's clock stands still, so
 * the search box's pause cannot end in between however slow the machine is.
 */
async function typeThenPageTwo(page: Page, label: string, keyword: string): Promise<void> {
  await page.clock.pauseAt(new Date(Date.now() + 60_000));
  await page.getByRole("searchbox", { name: label }).fill(keyword);
  await bar(page).getByRole("button", { name: "2", exact: true }).click();
  await page.clock.resume();
}

test("無效的篩選與頁次一次整理完", async ({ page }) => {
  const writes = await watchAddress(page);
  await usersPage(page, 45);
  await expect(page).toHaveURL(pathIs(LANDING_PATH));
  const before = await historyLength(page);
  const reads = watchReads(page, USERS_API);
  writes.length = 0;

  await page.goto(`${USERS_PATH}?from=mail&role=nobody&page=abc&limit=30`);

  await expect(bar(page)).toContainText("共 45 筆 · 第 1 / 3 頁");
  expect(writes).toEqual([{ method: "replaceState", search: "?from=mail", entries: before + 1 }]);
  await expect(page).toHaveURL(new RegExp(`${USERS_PATH}\\?from=mail$`));
  // Never asked with the role, the page or the page size that were tidied away.
  expect([...new Set(reads.map(String))]).toEqual(["limit=20&offset=0"]);
  await page.goBack();
  await expect(page).toHaveURL(pathIs(LANDING_PATH));
});

test("頁面自己退役的參數跟著同一次整理拿掉：使用者管理拿掉 offset", async ({ page }) => {
  const writes = await watchAddress(page);
  await usersPage(page, 45);
  writes.length = 0;

  await page.goto(`${USERS_PATH}?q=lin&offset=20&page=abc`);

  await expect(bar(page)).toContainText("共 45 筆 · 第 1 / 3 頁");
  expect(writes.map(({ method, search }) => [method, search])).toEqual([
    ["replaceState", "?q=lin"],
  ]);
});

test("頁面自己退役的參數跟著同一次整理拿掉：任務列表原樣保留 offset", async ({ page }) => {
  const writes = await watchAddress(page);
  await tasksPage(page, `退役參數 ${journeyTag()}`, 1);
  const reads = watchReads(page, TASKS_API);
  writes.length = 0;

  await openList(page, "?status=draft&offset=20&page=abc");

  await expect(bar(page)).toContainText("共 1 筆 · 第 1 / 1 頁");
  expect(writes.map(({ method, search }) => [method, search])).toEqual([
    ["replaceState", "?status=draft&offset=20"],
  ]);
  expect([...new Set(reads.map(String))]).toEqual(["status=draft&limit=20&offset=0"]);
});

test("換頁時一併寫入還沒套用的關鍵字：使用者管理", async ({ page }) => {
  const writes = await watchAddress(page);
  await usersPage(page, 45);
  await page.clock.install();
  await page.goto(`${USERS_PATH}?q=old`);
  await expect(bar(page)).toContainText("共 45 筆 · 第 1 / 3 頁");
  const before = await historyLength(page);
  writes.length = 0;

  await typeThenPageTwo(page, "搜尋使用者", "new");

  await expect(bar(page)).toContainText("共 45 筆 · 第 2 / 3 頁");
  expect(writes).toEqual([{ method: "replaceState", search: "?q=new&page=2", entries: before }]);
});

test("換頁時一併寫入還沒套用的關鍵字：任務列表", async ({ page }) => {
  const writes = await watchAddress(page);
  await tasksPage(page, "old new", 21);
  await page.clock.install();
  await openList(page, "?keyword=old");
  await expect(bar(page)).toContainText("共 21 筆 · 第 1 / 2 頁");
  const before = await historyLength(page);
  writes.length = 0;

  await typeThenPageTwo(page, "搜尋任務名稱、輸出類型、標記階段與狀態", "new");

  await expect(bar(page)).toContainText("共 21 筆 · 第 2 / 2 頁");
  expect(writes).toEqual([
    { method: "replaceState", search: "?keyword=new&page=2", entries: before },
  ]);
});

test("改每頁筆數時篩選與頁次一起更新", async ({ page }) => {
  const writes = await watchAddress(page);
  await tasksPage(page, `每頁筆數 ${journeyTag()}`, 41);
  await openList(page, "?status=draft&page=3");
  await expect(bar(page)).toContainText("共 41 筆 · 第 3 / 3 頁");
  const before = await historyLength(page);
  writes.length = 0;

  await bar(page).getByRole("combobox", { name: "每頁顯示" }).selectOption("50");

  await expect(bar(page)).toContainText("共 41 筆 · 第 1 / 1 頁");
  expect(writes).toEqual([
    { method: "replaceState", search: "?status=draft&limit=50", entries: before },
  ]);
});

test("接連兩次更新都保留", async ({ page }) => {
  const writes = await watchAddress(page);
  await tasksPage(page, `接連更新 ${journeyTag()}`, 21);
  await openList(page);
  await expect(bar(page)).toContainText("共 21 筆 · 第 1 / 2 頁");
  const before = await historyLength(page);
  writes.length = 0;

  await page.getByRole("combobox", { name: "依狀態篩選" }).selectOption({ label: "草稿" });
  await expect(page).toHaveURL(new RegExp(`${LIST_PATH}\\?status=draft$`));
  await bar(page).getByRole("button", { name: "2", exact: true }).click();

  await expect(bar(page)).toContainText("共 21 筆 · 第 2 / 2 頁");
  expect(writes).toEqual([
    { method: "replaceState", search: "?status=draft", entries: before },
    { method: "replaceState", search: "?status=draft&page=2", entries: before },
  ]);
});

test("沒有自己參數的列表只改頁次與每頁筆數", async ({ page }) => {
  const writes = await watchAddress(page);
  const account = member();
  const task = createTask({
    creator: account,
    name: `成員網址 ${journeyTag()}`,
    members: [{ account, role: "project_leader" }],
  });
  await signIn(page, account);
  writes.length = 0;

  await page.goto(membersHref(task.id, "&offset=20&mm_page=abc&mm_limit=30"));

  await expect(memberPagination(page)).toContainText("共 1 筆 · 第 1 / 1 頁");
  expect(writes.map(({ method, search }) => [method, search])).toEqual([
    ["replaceState", `?task_id=${task.id}&tab=member-management&offset=20`],
  ]);
});
