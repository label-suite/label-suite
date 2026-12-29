/**
 * Acceptance journeys for admin-refetch-on-focus (#1012), against the real
 * backend and the Vite dev server:
 *
 * - The account list, the account history panel and the role history drawer
 *   are not read again when the window regains focus or the connection comes
 *   back, after a failed read either; entering the page, switching back to its
 *   tab and the admin's own actions still read (spec 07-02 §權限或資料失效 第 4
 *   條, Q12; spec deltas user-management, role-settings, frontend-api-client).
 * - The developer health page is the one listed exception and still reads on
 *   both. It runs first as the positive control: the same two triggers do
 *   reach the query library in this browser, so "nothing was read" on the
 *   admin pages is not a trigger that never arrived.
 * - Esc inside either history drawer closes it while an error toast is on top,
 *   whichever came first, and the toast stays (06-01-S91, 06-02-S77).
 * - The three list endpoints still answer each role as
 *   endpoint-authorization.mdx says, and nothing in them is an answer.
 *
 * Window focus is `blur`, `visibilitychange`, `focus` on `window`: TanStack
 * Query listens for `visibilitychange` on `window` only. A lost and restored
 * connection is `offline` then `online` on `window`, the events the library's
 * online manager listens for (design D6). The positive control checks that the
 * page was not reloaded in between, since a reload would be a read of its own.
 *
 * "Not read again" is held for HOLD_MS after the trigger while the request
 * count is polled; a read the trigger caused starts within milliseconds.
 *
 * Titles carry the Scenario name; the component and page tests own the
 * bracketed tags, so the coverage map keeps the owners it has. Every journey
 * that needs an account signs in through the real sign-in page with accounts it
 * created itself; the Seeder admin is only signed in as, never changed. The
 * role matrix is one row set that other files save in parallel, so saves here
 * are answered in the browser, and the role history keeps the real reply's
 * envelope with its records replaced by 25 made-up ones.
 */
import type {
  Browser,
  BrowserContext,
  ConsoleMessage,
  Locator,
  Page,
  Request,
  Response,
  Route,
} from "@playwright/test";
import { randomBytes, randomUUID } from "node:crypto";

import {
  ageSessions,
  createAccount,
  createInvitee,
  setRole,
  type TestAccount,
} from "../shared/accounts.ts";
import { errorEnvelope, gate } from "../shared/api-stubs.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { LANDING_PATH, pathIs, signIn, signedInDevice } from "../shared/fixtures/roles.ts";
import { readSeederAccount } from "../shared/seeder-account.ts";
import { chooseFilter } from "../shared/task-list-page.ts";

test.describe.configure({ timeout: 120_000 });

// route.fetch interceptors must finish before the page closes.
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});

const USERS_PAGE = "/admin/user-management";
const ROLES_PAGE = "/admin/role-settings";
const HEALTH_PAGE = "/dev/health";
const USERS_API = "/api/v1/users";
const CHANGES_API = "/api/v1/role-matrix-changes";
const MATRIX_API = "/api/v1/role-matrix";
const SESSION_API = "/api/v1/current-session";
const HEALTH_API = "/api/v1/health";
const ACCESS_COOKIE = "__Host-ls_at";
const CSRF_COOKIE = "__Host-ls_csrf";
const DESKTOP = { width: 1470, height: 900 };
const PHONE = { width: 390, height: 844 };
/** How long "nothing is read again" is held after a trigger. */
const HOLD_MS = 2_000;
const UNAVAILABLE = "平台暫時沒有回應，請稍後再試。";
const SAVE_FAILED = "無法儲存角色權限設定，你的修改仍保留。請再按一次儲存。";
const MAIL_FAILED = "設定密碼信寄送失敗";
/** The cell toggled on the desktop matrix, and the switch on the phone layout. */
const DESKTOP_CELL = "專案負責人 × 以 reviewer 模式執行審核";
const PHONE_CELL = "編輯個人資料與密碼";
/** The invitee name shared/accounts.ts gives every invitee. */
const INVITEE_NAME = "受邀旅程";
/** Words that would mean an answer or a test-set marker reached the browser. */
const ANSWER_WORDS = /ground_?truth|gold_?answer|test_?set|is_?test_?item|correct_?answer/i;

// ---------------------------------------------------------------------------
// Accounts, failures and requests
// ---------------------------------------------------------------------------

/** A name unique to this run, so a search finds exactly the rows meant. */
function freshName(prefix: string): string {
  return `${prefix}${randomBytes(3).toString("hex")}`;
}

/** A system administrator for one journey. */
function createAdmin(name = freshName("回焦驗收")): TestAccount {
  return createAccount({ name, role: "super_admin" });
}

/** Collects JS errors, failed requests and console errors other than HTTP status lines. */
function watchFailures(page: Page): { failed: string[]; errors: string[] } {
  const failed: string[] = [];
  const errors: string[] = [];
  page.on("requestfailed", (request) => {
    const reason = request.failure()?.errorText ?? "";
    // StrictMode mounts every query twice in the dev server and cancels the
    // first fetch; a cancelled GET is not a failure.
    if (reason === "net::ERR_ABORTED" && request.method() === "GET") return;
    failed.push(`${request.method()} ${request.url()} ${reason}`);
  });
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message: ConsoleMessage) => {
    if (message.type() !== "error") return;
    if (message.text().startsWith("Failed to load resource")) return;
    errors.push(message.text());
  });
  return { failed, errors };
}

/** True for a GET whose path is `path`, or matches it. */
function isGet(path: string | RegExp): (request: Request) => boolean {
  return (request) => {
    if (request.method() !== "GET") return false;
    const pathname = new URL(request.url()).pathname;
    return typeof path === "string" ? pathname === path : path.test(pathname);
  };
}

/** Counts, from now on, the requests `page` starts that `matches`. */
function countRequests(page: Page, matches: (request: Request) => boolean): () => number {
  let started = 0;
  page.on("request", (request) => {
    if (matches(request)) started += 1;
  });
  return () => started;
}

/** The path of one account's history. */
function historyPath(id: string): string {
  return `${USERS_API}/${id}/account-changes`;
}

/** Holds HOLD_MS from now and fails if `count()` grows past `expected` meanwhile. */
async function expectNoNewReads(
  count: () => number,
  expected: number,
  what: string,
): Promise<void> {
  const since = Date.now();
  await expect
    .poll(
      () => {
        if (count() > expected) return `read again (${String(count())} requests)`;
        return Date.now() - since >= HOLD_MS ? "held" : "waiting";
      },
      { message: `${what} is not read again`, timeout: HOLD_MS + 5_000, intervals: [100] },
    )
    .toBe("held");
}

/** The window losing and regaining focus, as TanStack Query hears it. */
async function refocusWindow(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.dispatchEvent(new Event("blur"));
    window.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
  });
}

/** The connection going away and coming back, as TanStack Query hears it. */
async function dropAndRestoreConnection(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.dispatchEvent(new Event("offline"));
    window.dispatchEvent(new Event("online"));
  });
}

/** The shell's toast carrying `text`. */
function toast(page: Page, text: string): Locator {
  return page.locator("[data-slot=toast]").filter({ hasText: text });
}

/** The box of a laid-out locator. */
async function boxOf(
  locator: Locator,
): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await locator.boundingBox();
  if (box === null) throw new Error(`no box for ${locator.toString()}`);
  return box;
}

/** The box of `locator` once two reads in a row agree (entry animations have ended). */
async function restingBoxOf(
  locator: Locator,
): Promise<{ x: number; y: number; width: number; height: number }> {
  let last = "";
  await expect
    .poll(async () => {
      const box = await boxOf(locator);
      const now = [box.x, box.y, box.width, box.height].map(Math.round).join(",");
      const settled = now === last;
      last = now;
      return settled;
    })
    .toBe(true);
  return boxOf(locator);
}

/**
 * The z-index of the nearest positioned element, from `locator` up, that sets
 * one: the layer it is painted in. Hit testing cannot tell, because a modal
 * drawer turns pointer events off for the layers under it.
 */
async function layerOf(locator: Locator): Promise<number> {
  return locator.evaluate((element) => {
    for (let node: Element | null = element; node !== null; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.zIndex !== "auto" && style.position !== "static") return Number(style.zIndex);
    }
    return 0;
  });
}

/** Expects `notice` to be painted in a layer above `drawer`. */
async function expectAbove(notice: Locator, drawer: Locator): Promise<void> {
  const [top, under] = [await layerOf(notice), await layerOf(drawer)];
  expect(top, `toast layer ${String(top)} over drawer layer ${String(under)}`).toBeGreaterThan(
    under,
  );
}

// ---------------------------------------------------------------------------
// User management
// ---------------------------------------------------------------------------

/** The accounts table. */
function table(page: Page): Locator {
  return page.getByRole("table", { name: "使用者列表" });
}

/** The table row holding `email`. */
function rowOf(page: Page, email: string): Locator {
  return table(page).getByRole("row").filter({ hasText: email });
}

/** The pager under the table, carrying 「共 N 筆 · 第 x / y 頁」. */
function pager(page: Page): Locator {
  return page.getByRole("navigation", { name: "分頁" });
}

/** The account history panel. */
function historyPanel(page: Page): Locator {
  return page.getByRole("dialog", { name: "異動紀錄" });
}

/** Opens user management and waits for its first real rows (not the skeleton). */
async function openUsers(page: Page): Promise<void> {
  await page.goto(USERS_PAGE);
  await expectRealRows(page);
}

/** Waits until the table shows account rows and is no longer busy. */
async function expectRealRows(page: Page): Promise<void> {
  await expect(table(page).getByRole("row").filter({ hasText: "@" }).first()).toBeVisible();
  await expect(table(page)).not.toHaveAttribute("aria-busy", "true");
}

/** Types `keyword` into the search box and waits until the list shows the answer. */
async function search(page: Page, keyword: string): Promise<void> {
  const answered = page.waitForResponse(
    (response) =>
      isGet(USERS_API)(response.request()) &&
      new URL(response.url()).searchParams.get("q") === keyword,
  );
  await page.getByLabel("搜尋使用者").fill(keyword);
  expect((await answered).status()).toBe(200);
}

/** Opens the edit dialog of the row holding `email`, changes it and saves. */
async function editUser(
  page: Page,
  email: string,
  values: { name?: string; role?: "平台成員" | "系統管理員" },
): Promise<Response> {
  await rowOf(page, email).getByRole("button", { name: /^編輯/ }).click();
  const dialog = page.getByRole("dialog", { name: "編輯使用者" });
  if (values.name !== undefined) await dialog.getByLabel("姓名").fill(values.name);
  if (values.role !== undefined) {
    await dialog.getByLabel("系統角色").selectOption({ label: values.role });
  }
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === "PUT" &&
      /^\/api\/v1\/users\/[^/]+$/.test(new URL(response.url()).pathname),
  );
  await dialog.getByRole("button", { name: "儲存" }).click();
  return saved;
}

/** What the list shows, to compare before and after a trigger. */
async function listSnapshot(page: Page): Promise<{ rows: string[]; pager: string }> {
  return {
    rows: await table(page).getByRole("row").allInnerTexts(),
    pager: await pager(page).innerText(),
  };
}

/** A 500 answer with the given trace id, as the backend shapes it. */
function failure(traceId: string): string {
  return errorEnvelope("INTERNAL_ERROR", "Internal error").replace("e2e-stub", traceId);
}

/** The positive control and the frontend-api-client Scenario on /dev/health. */
test("開發用健康檢查頁照舊在回焦與恢復連線時重讀（正對照：兩種觸發在這個瀏覽器確實送得到）", async ({
  page,
}) => {
  const failures = watchFailures(page);
  const navigations: string[] = [];
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) navigations.push(frame.url());
  });
  const reads = countRequests(page, isGet(HEALTH_API));
  let answered = 0;
  page.on("requestfinished", (request) => {
    if (isGet(HEALTH_API)(request)) answered += 1;
  });

  await page.goto(HEALTH_PAGE);
  await expect(page.getByText("後端與資料庫都可以用")).toBeVisible();
  // StrictMode starts the mount read twice and cancels the first copy.
  await expect.poll(() => answered).toBe(1);
  const afterMount = reads();
  const loads = navigations.length;

  await refocusWindow(page);
  await expect.poll(reads, { message: "focus reads /dev/health again" }).toBe(afterMount + 1);
  await expect(page.getByText("後端與資料庫都可以用")).toBeVisible();
  // A reconnect while that read is still out would join it instead of starting another.
  await expect.poll(() => answered).toBe(2);

  await dropAndRestoreConnection(page);
  await expect.poll(reads, { message: "reconnect reads /dev/health again" }).toBe(afterMount + 2);
  await expect(page.getByText("後端與資料庫都可以用")).toBeVisible();

  // The two reads came from the triggers, not from a reload of the page.
  expect(navigations).toHaveLength(loads);
  expect(failures.failed).toEqual([]);
  expect(failures.errors).toEqual([]);
});

test.describe("使用者管理：帳號列表與異動紀錄不在回焦或恢復連線時重讀", () => {
  test("被降級的系統管理員視窗回焦時不被帶離頁面；下一次操作才被擋下並導向儀表板", async ({
    page,
    browser,
  }) => {
    await page.setViewportSize(DESKTOP);
    const failures = watchFailures(page);
    const demoted = createAdmin();
    const other = createAdmin();
    await signIn(page, demoted);
    await openUsers(page);
    const lists = countRequests(page, isGet(USERS_API));
    const sessions = countRequests(page, isGet(SESSION_API));

    // Another administrator demotes A through the page.
    const device = await signedInDevice(browser, other);
    await device.page.setViewportSize(DESKTOP);
    await openUsers(device.page);
    await search(device.page, demoted.email);
    expect((await editUser(device.page, demoted.email, { role: "平台成員" })).status()).toBe(200);
    await device.context.close();

    await refocusWindow(page);
    await expectNoNewReads(lists, 0, "GET /api/v1/users");
    expect(sessions(), "the session is not asked again").toBe(0);
    await expect(page).toHaveURL(pathIs(USERS_PAGE));
    await expect(table(page).getByRole("row").nth(1)).toBeVisible();
    await expect(page.locator("[data-slot=toast]")).toHaveCount(0);

    // The next operation is refused, the data goes, the session is asked again
    // and the guard takes A to the dashboard.
    const refused = page.waitForResponse(
      (response) =>
        isGet(USERS_API)(response.request()) &&
        new URL(response.url()).searchParams.get("role") === "user",
    );
    await chooseFilter(page, "系統角色", "平台成員");
    const answer = await refused;
    expect(answer.status()).toBe(403);
    expect(await answer.json()).toMatchObject({ code: "PERMISSION_DENIED", data: null });
    await expect(page).toHaveURL(pathIs(LANDING_PATH));
    await expect(table(page)).toHaveCount(0);
    await expect(page.locator("[data-slot=toast]")).toHaveCount(0);
    await expect.poll(sessions).toBeGreaterThanOrEqual(1);
    expect(failures.failed).toEqual([]);
    expect(failures.errors).toEqual([]);
  });

  for (const viewport of [DESKTOP, PHONE]) {
    test(`恢復連線時不重讀帳號列表；回焦也不重讀（${String(viewport.width)}）`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      const failures = watchFailures(page);
      await signIn(page, createAdmin());
      await openUsers(page);
      const lists = countRequests(page, isGet(USERS_API));
      const before = await listSnapshot(page);
      // A new account exists now, so a read would change the total.
      createAccount({ name: freshName("新帳號") });

      await dropAndRestoreConnection(page);
      await expectNoNewReads(lists, 0, "GET /api/v1/users after reconnect");
      await refocusWindow(page);
      await expectNoNewReads(lists, 0, "GET /api/v1/users after focus");

      expect(await listSnapshot(page)).toEqual(before);
      await expect(table(page)).not.toHaveAttribute("aria-busy", "true");
      await expect(page.getByLabel("搜尋使用者")).toBeEnabled();
      expect(failures.failed).toEqual([]);
      expect(failures.errors).toEqual([]);
    });
  }

  test("重新掛載時照常重讀：切到儀表板頁籤再切回，先畫上次的列、只讀一次", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page, createAdmin());
    await openUsers(page);
    const before = await listSnapshot(page);

    await page
      .getByRole("navigation", { name: "主導覽" })
      .getByRole("link", { name: "儀表板", exact: true })
      .click();
    await expect(page).toHaveURL(pathIs(LANDING_PATH));
    const held = gate();
    await page.route(`**${USERS_API}?*`, async (route) => {
      await held.opened;
      await route.continue();
    });
    const lists = countRequests(page, isGet(USERS_API));

    await page
      .getByTestId("workspace-tab-bar")
      .getByRole("tab", { name: "使用者管理", exact: true })
      .click();

    // The last rows show at once, marked busy while the one read is out.
    await expect(table(page)).toHaveAttribute("aria-busy", "true");
    expect((await listSnapshot(page)).rows).toEqual(before.rows);
    await expect.poll(lists).toBeGreaterThanOrEqual(1);
    held.open();
    await expect(table(page)).not.toHaveAttribute("aria-busy", "true");
    // StrictMode mounts twice in the dev server; at most one read survives.
    expect(lists()).toBeLessThanOrEqual(2);
  });

  for (const viewport of [DESKTOP, PHONE]) {
    test(`異動紀錄面板回焦與恢復連線時不重讀（${String(viewport.width)}）`, async ({ page }) => {
      await page.setViewportSize(viewport);
      const failures = watchFailures(page);
      const prefix = freshName("面板");
      const admin = createAdmin(`${prefix}管理員`);
      const target = createAccount({ name: `${prefix}目標` });
      await signIn(page, admin);
      await openUsers(page);
      await search(page, prefix);
      const renamed = `${prefix}目標改`;
      expect((await editUser(page, target.email, { name: renamed })).status()).toBe(200);
      await expect(toast(page, "帳號資訊已更新")).toBeVisible();

      await rowOf(page, target.email)
        .getByRole("button", { name: `查看 ${renamed} 的異動紀錄` })
        .click();
      const panel = historyPanel(page);
      await expect(panel.getByRole("listitem").first()).toContainText("編輯");
      const reads = countRequests(page, isGet(historyPath(target.id)));
      const records = await panel.getByRole("listitem").allInnerTexts();
      const where = await restingBoxOf(panel);
      const close = panel.getByRole("button", { name: "關閉" });
      await close.focus();

      await refocusWindow(page);
      await expectNoNewReads(reads, 0, "the history after focus");
      await dropAndRestoreConnection(page);
      await expectNoNewReads(reads, 0, "the history after reconnect");

      await expect(panel).toBeVisible();
      expect(await panel.getByRole("listitem").allInnerTexts()).toEqual(records);
      await expect(close).toBeFocused();
      // Same place and size: on a phone still the bottom sheet at its height.
      expect(await boxOf(panel)).toEqual(where);
      // The session stays in httpOnly cookies; nothing token-like in web storage.
      const stored = await page.evaluate(() => ({
        cookie: document.cookie,
        storage: JSON.stringify({ ...window.localStorage, ...window.sessionStorage }),
      }));
      expect(stored.cookie).not.toContain(ACCESS_COOKIE);
      expect(stored.storage).not.toMatch(/ls_at|ls_rt|token|jwt|bearer|eyJ/i);
      expect(failures.failed).toEqual([]);
      expect(failures.errors).toEqual([]);
    });
  }

  test("離線時發起的讀取在恢復連線時送出一次：離線時開的面板停在載入中，恢復連線才讀", async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    const admin = createAdmin();
    await signIn(page, admin);
    await openUsers(page);
    await search(page, admin.email);
    const reads = countRequests(page, isGet(historyPath(admin.id)));

    await page.evaluate(() => {
      window.dispatchEvent(new Event("offline"));
    });
    await rowOf(page, admin.email)
      .getByRole("button", { name: `查看 ${admin.name} 的異動紀錄` })
      .click();
    const panel = historyPanel(page);
    await expect(panel.getByRole("status")).toHaveText("載入中");
    await expectNoNewReads(reads, 0, "the history while offline");

    await page.evaluate(() => {
      window.dispatchEvent(new Event("online"));
    });
    await expect(panel.getByText("尚無異動紀錄")).toBeVisible();
    // The paused read goes out once, and nothing follows it.
    expect(reads()).toBe(1);
    await expectNoNewReads(reads, 1, "the history after the paused read");
  });

  for (const viewport of [DESKTOP, PHONE]) {
    test(`列表讀取失敗後恢復連線停在錯誤與重試；按重試才讀（${String(viewport.width)}）`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await signIn(page, createAdmin());
      // 500 until 重試 is pressed; StrictMode's cancelled first copy gets one too.
      let failing = true;
      await page.route(`**${USERS_API}?*`, async (route) => {
        if (failing) {
          await route.fulfill({
            status: 500,
            contentType: "application/json",
            body: failure("trace-acc1012-list"),
          });
          return;
        }
        await route.continue();
      });

      await page.goto(USERS_PAGE);
      const alert = page.getByRole("alert").filter({ hasText: UNAVAILABLE });
      await expect(alert).toBeVisible();
      await expect(alert).toContainText("trace-acc1012-list");
      const lists = countRequests(page, isGet(USERS_API));

      await dropAndRestoreConnection(page);
      await expectNoNewReads(lists, 0, "the failed list after reconnect");
      await refocusWindow(page);
      await expectNoNewReads(lists, 0, "the failed list after focus");
      await expect(alert).toBeVisible();
      await expect(alert.getByRole("button", { name: "重試" })).toBeEnabled();
      await expect(table(page)).toHaveCount(0);
      await expect(page.getByLabel("搜尋使用者")).toBeEnabled();

      failing = false;
      await alert.getByRole("button", { name: "重試" }).click();
      await expectRealRows(page);
      expect(lists()).toBe(1);
    });
  }

  test("異動紀錄讀取失敗後恢復連線停在錯誤與重試；按重試才讀", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    const admin = createAdmin();
    await signIn(page, admin);
    await openUsers(page);
    await search(page, admin.email);
    // 500 until 重試 is pressed; StrictMode's cancelled first copy gets one too.
    let failing = true;
    await page.route(`**${historyPath(admin.id)}?*`, async (route) => {
      if (failing) {
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: failure("trace-acc1012-history"),
        });
        return;
      }
      await route.continue();
    });

    await rowOf(page, admin.email)
      .getByRole("button", { name: `查看 ${admin.name} 的異動紀錄` })
      .click();
    const panel = historyPanel(page);
    const alert = panel.getByRole("alert");
    await expect(alert).toContainText(UNAVAILABLE);
    await expect(alert).toContainText("trace-acc1012-history");
    const reads = countRequests(page, isGet(historyPath(admin.id)));

    await dropAndRestoreConnection(page);
    await expectNoNewReads(reads, 0, "the failed history after reconnect");
    await refocusWindow(page);
    await expectNoNewReads(reads, 0, "the failed history after focus");
    await expect(panel).toBeVisible();
    await expect(alert).toContainText(UNAVAILABLE);
    await expect(alert.getByRole("button", { name: "重試" })).toBeEnabled();

    failing = false;
    await alert.getByRole("button", { name: "重試" }).click();
    await expect(panel.getByText("尚無異動紀錄")).toBeVisible();
    expect(reads()).toBe(1);
  });
});

/** Answers every resend with 503 ACCOUNT_SETUP_MAIL_FAILED, each after `held` opens. */
async function failResends(page: Page, held: Promise<void>): Promise<void> {
  await page.route("**/api/v1/users/*/password-setup-mails", async (route: Route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    await held;
    await route.fulfill({
      status: 503,
      contentType: "application/json",
      body: errorEnvelope("ACCOUNT_SETUP_MAIL_FAILED", MAIL_FAILED).replace(
        "e2e-stub",
        "trace-acc1012-mail",
      ),
    });
  });
}

/** Signs in an admin and shows only the invitee's row. */
async function inviteeRow(page: Page): Promise<{ row: Locator; history: Locator }> {
  const invitee = createInvitee();
  await signIn(page, createAdmin());
  await openUsers(page);
  await search(page, invitee.email);
  const row = rowOf(page, invitee.email);
  return {
    row,
    history: row.getByRole("button", { name: `查看 ${INVITEE_NAME} 的異動紀錄` }),
  };
}

/** Expects the panel closed, focus on its row button and the failure toast still shown. */
async function expectPanelClosedToastKept(
  page: Page,
  history: Locator,
  where: { x: number; y: number },
): Promise<void> {
  await expect(historyPanel(page)).toHaveCount(0);
  await expect(history).toBeFocused();
  const notice = toast(page, MAIL_FAILED);
  await expect(notice).toBeVisible();
  const box = await boxOf(notice);
  expect(Math.round(box.x)).toBe(Math.round(where.x));
  expect(Math.round(box.y)).toBe(Math.round(where.y));
  await expect(notice.getByRole("button", { name: "關閉通知" })).toBeEnabled();
}

test.describe("06-01-S91 錯誤通知蓋在異動紀錄面板上時按 Esc", () => {
  for (const viewport of [DESKTOP, PHONE]) {
    test(`錯誤通知在面板開啟之後才出現：Esc 關面板、回到列表，通知留著（${String(viewport.width)}）`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      const failures = watchFailures(page);
      const { row, history } = await inviteeRow(page);
      const held = gate();
      await failResends(page, held.opened);

      const sent = page.waitForRequest(
        (request) => request.method() === "POST" && request.url().endsWith("/password-setup-mails"),
      );
      await row.getByRole("button", { name: /^重發設定密碼信/ }).click();
      await sent;
      await history.click();
      const panel = historyPanel(page);
      await expect(panel).toBeVisible();
      held.open();
      const notice = toast(page, MAIL_FAILED);
      await expect(notice).toBeVisible();
      // The toast is painted in a layer over the open panel.
      await expectAbove(notice, panel);
      const where = await restingBoxOf(notice);
      await panel.getByRole("button", { name: "關閉" }).focus();

      await page.keyboard.press("Escape");

      await expectPanelClosedToastKept(page, history, where);
      await expect(table(page)).toBeVisible();
      // A second Esc closes nothing: the toast does not take Esc.
      await page.keyboard.press("Escape");
      await expect(toast(page, MAIL_FAILED)).toBeVisible();
      expect(failures.errors).toEqual([]);
    });
  }

  test("錯誤通知先出現、再開啟面板：Esc 關面板、回到列表，通知留著（1470）", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    const { row, history } = await inviteeRow(page);
    await failResends(page, Promise.resolve());

    await row.getByRole("button", { name: /^重發設定密碼信/ }).click();
    const notice = toast(page, MAIL_FAILED);
    await expect(notice).toBeVisible();
    await history.click();
    const panel = historyPanel(page);
    await expect(panel).toBeVisible();
    await expectAbove(notice, panel);
    const where = await restingBoxOf(notice);
    await panel.getByRole("button", { name: "關閉" }).focus();

    await page.keyboard.press("Escape");

    await expectPanelClosedToastKept(page, history, where);
    await expect(table(page)).toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// Role settings
// ---------------------------------------------------------------------------

/** The role history drawer. */
function roleDrawer(page: Page): Locator {
  return page.getByRole("dialog", { name: "操作紀錄" });
}

/** 25 saves, newest first, shaped like listRoleMatrixChanges items. */
const MADE_UP_CHANGES = Array.from({ length: 25 }, (_, index) => {
  const id = 25 - index;
  return {
    id: `acc1012-${String(id)}`,
    occurredAt: `2026-12-01T01:${String(id).padStart(2, "0")}:00Z`,
    action: "permissionUpdated",
    actor: { name: `驗收管理員 ${String(id)}`, deletedCode: null },
    versionBefore: id,
    versionAfter: id + 1,
    cells: [
      { roleKey: "project_leader", permissionKey: "annotation.review", before: false, after: true },
    ],
  };
});

/** How a history read of an offset is answered: the made-up page, or a 500 with `traceId`. */
type ChangesAnswer = "page" | { failWith: string };

/** The offsets of the role history reads the page started, and of those answered. */
interface ChangesLog {
  started: number[];
  finished: number[];
}

/** The `offset` query value of a role history read. */
function offsetOf(request: Request): number {
  return Number(new URL(request.url()).searchParams.get("offset") ?? "0");
}

/**
 * Answers the role history from the real backend's reply with its records
 * replaced; `plan(offset)` decides each read when it arrives. StrictMode's
 * cancelled first copy of a mount read is started but never answered, so it
 * is in `started` only.
 */
async function answerChanges(
  page: Page,
  plan: (offset: number) => ChangesAnswer = () => "page",
): Promise<ChangesLog> {
  const log: ChangesLog = { started: [], finished: [] };
  const isRead = isGet(CHANGES_API);
  page.on("request", (request) => {
    if (isRead(request)) log.started.push(offsetOf(request));
  });
  page.on("requestfinished", (request) => {
    if (isRead(request)) log.finished.push(offsetOf(request));
  });
  await page.route(`**${CHANGES_API}?*`, async (route) => {
    const offset = offsetOf(route.request());
    const limit = Number(new URL(route.request().url()).searchParams.get("limit") ?? "20");
    const decision = plan(offset);
    if (decision !== "page") {
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: failure(decision.failWith),
      });
      return;
    }
    const real = await route.fetch();
    const body = (await real.json()) as { data: Record<string, unknown> };
    const items = MADE_UP_CHANGES.slice(offset, offset + limit);
    const hasMore = offset + limit < MADE_UP_CHANGES.length;
    await route.fulfill({
      response: real,
      json: {
        ...body,
        data: {
          ...body.data,
          items,
          total: MADE_UP_CHANGES.length,
          limit,
          offset,
          hasMore,
          nextOffset: hasMore ? offset + limit : null,
          totalPages: Math.ceil(MADE_UP_CHANGES.length / limit),
        },
      },
    });
  });
  return log;
}

/** Opens role settings and waits for the matrix in the layout of `viewport`. */
async function openRoles(page: Page, viewport: { width: number }): Promise<void> {
  await page.goto(ROLES_PAGE);
  if (viewport.width >= 768) {
    await expect(page.getByRole("table", { name: "角色權限矩陣" })).toBeVisible();
  } else {
    await expect(page.getByRole("group", { name: "角色類型" })).toBeVisible();
  }
}

/** How far the drawer's scrolling body has scrolled. */
async function scrolledOf(drawer: Locator): Promise<number> {
  return drawer.getByRole("list").evaluate((list) => {
    for (let node: Element | null = list; node !== null; node = node.parentElement) {
      const overflow = getComputedStyle(node).overflowY;
      if (overflow === "auto" || overflow === "scroll") return Math.round(node.scrollTop);
    }
    return Math.round(document.scrollingElement?.scrollTop ?? 0);
  });
}

test.describe("角色設定：操作紀錄不在回焦或恢復連線時重讀", () => {
  for (const viewport of [DESKTOP, PHONE]) {
    test(`操作紀錄抽屜回焦與恢復連線時不重讀（25 筆、兩批，${String(viewport.width)}）`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      const failures = watchFailures(page);
      await signIn(page, createAdmin());
      const log = await answerChanges(page);
      await openRoles(page, viewport);
      const reads = (): number => log.started.length;

      // The first 20: neither trigger reads, the list and its scroll stay.
      await page.getByRole("button", { name: "操作紀錄" }).click();
      const drawer = roleDrawer(page);
      await expect(drawer.getByRole("listitem")).toHaveCount(20);
      const close = drawer.getByRole("button", { name: "關閉" });
      await close.focus();
      let sent = reads();
      let scrolled = await scrolledOf(drawer);
      await refocusWindow(page);
      await expectNoNewReads(reads, sent, "the first batch after focus");
      await dropAndRestoreConnection(page);
      await expectNoNewReads(reads, sent, "the first batch after reconnect");
      await expect(drawer.getByRole("listitem")).toHaveCount(20);
      expect(await scrolledOf(drawer)).toBe(scrolled);
      expect(log.finished).toEqual([0]);

      // Reaching the list's end (the admin's own action) reads offset 20, once.
      await drawer.getByRole("listitem").last().scrollIntoViewIfNeeded();
      await expect(drawer.getByRole("listitem")).toHaveCount(25);
      expect(log.started.slice(sent)).toEqual([20]);
      expect(log.finished).toEqual([0, 20]);

      // All 25: neither trigger reads either batch again.
      sent = reads();
      scrolled = await scrolledOf(drawer);
      const records = await drawer.getByRole("listitem").allInnerTexts();
      await close.focus();
      await refocusWindow(page);
      await expectNoNewReads(reads, sent, "the role history after focus");
      await dropAndRestoreConnection(page);
      await expectNoNewReads(reads, sent, "the role history after reconnect");

      expect(log.finished).toEqual([0, 20]);
      await expect(drawer).toBeVisible();
      expect(await drawer.getByRole("listitem").allInnerTexts()).toEqual(records);
      expect(await scrolledOf(drawer)).toBe(scrolled);
      if (viewport.width < 768) {
        // Still the bottom sheet, resting on the bottom edge.
        const box = await boxOf(drawer);
        expect(Math.round(box.width)).toBe(PHONE.width);
        expect(Math.round(box.y + box.height)).toBe(PHONE.height);
      }
      expect(failures.failed).toEqual([]);
      expect(failures.errors).toEqual([]);
    });
  }

  for (const viewport of [DESKTOP, PHONE]) {
    test(`操作紀錄讀取失敗後恢復連線停在錯誤與重試；按重試才讀第一批（${String(viewport.width)}）`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await signIn(page, createAdmin());
      // The first batch fails until 重試 is pressed.
      let failing = true;
      const log = await answerChanges(page, (offset) =>
        offset === 0 && failing ? { failWith: "trace-acc1012-first" } : "page",
      );
      await openRoles(page, viewport);

      await page.getByRole("button", { name: "操作紀錄" }).click();
      const drawer = roleDrawer(page);
      const alert = drawer.getByRole("alert");
      await expect(alert).toContainText(UNAVAILABLE);
      await expect(alert).toContainText("trace-acc1012-first");
      const sent = log.started.length;
      const reads = (): number => log.started.length;

      await dropAndRestoreConnection(page);
      await expectNoNewReads(reads, sent, "the failed first batch after reconnect");
      await refocusWindow(page);
      await expectNoNewReads(reads, sent, "the failed first batch after focus");
      await expect(drawer).toBeVisible();
      await expect(alert).toContainText("trace-acc1012-first");
      await expect(drawer.getByRole("listitem")).toHaveCount(0);

      failing = false;
      await alert.getByRole("button", { name: "重試" }).click();
      await expect(drawer.getByRole("listitem")).toHaveCount(20);
      expect(log.started.slice(sent)).toEqual([0]);
    });
  }

  test("下一批讀取失敗後恢復連線停在錯誤與重試；按重試只讀那一批", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page, createAdmin());
    // The second batch fails until 重試 is pressed.
    let failing = true;
    const log = await answerChanges(page, (offset) =>
      offset === 20 && failing ? { failWith: "trace-acc1012-next" } : "page",
    );
    await openRoles(page, DESKTOP);

    await page.getByRole("button", { name: "操作紀錄" }).click();
    const drawer = roleDrawer(page);
    await expect(drawer.getByRole("listitem")).toHaveCount(20);
    await drawer.getByRole("listitem").last().scrollIntoViewIfNeeded();
    const alert = drawer.getByRole("alert");
    await expect(alert).toContainText(UNAVAILABLE);
    await expect(alert).toContainText("trace-acc1012-next");
    expect(log.finished).toEqual([0, 20]);
    const sent = log.started.length;
    const reads = (): number => log.started.length;

    await dropAndRestoreConnection(page);
    await expectNoNewReads(reads, sent, "the failed next batch after reconnect");
    await refocusWindow(page);
    await expectNoNewReads(reads, sent, "the failed next batch after focus");
    await expect(drawer.getByRole("listitem")).toHaveCount(20);
    await expect(alert).toContainText(UNAVAILABLE);
    // The error sits at the list's end, under the 20 records.
    const [last, banner] = [await boxOf(drawer.getByRole("listitem").last()), await boxOf(alert)];
    expect(banner.y).toBeGreaterThan(last.y);

    failing = false;
    await alert.getByRole("button", { name: "重試" }).click();
    await expect(drawer.getByRole("listitem")).toHaveCount(25);
    expect(log.started.slice(sent)).toEqual([20]);
  });
});

/** The matrix control toggled in `viewport`'s layout. */
function editedCell(page: Page, viewport: { width: number }): Locator {
  return viewport.width >= 768
    ? page.getByRole("checkbox", { name: DESKTOP_CELL })
    : page.getByRole("switch", { name: PHONE_CELL });
}

/** Answers every save with 500 INTERNAL_ERROR, each after `held` opens; reads pass through. */
async function failSaves(page: Page, held: Promise<void>): Promise<void> {
  await page.route(`**${MATRIX_API}`, async (route) => {
    if (route.request().method() !== "PUT") {
      await route.continue();
      return;
    }
    await held;
    await route.fulfill({
      status: 500,
      contentType: "application/json",
      body: failure("trace-acc1012-save"),
    });
  });
}

/** Enters edit mode, toggles one cell and returns its new checked state. */
async function editOneCell(page: Page, viewport: { width: number }): Promise<boolean> {
  await page.getByRole("button", { name: "編輯" }).click();
  const cell = editedCell(page, viewport);
  const was = await cell.isChecked();
  await cell.click();
  await expect(cell).toBeChecked({ checked: !was });
  return !was;
}

/** Expects the drawer closed with focus on 操作紀錄, the toast kept, still editing the draft. */
async function expectDrawerClosedDraftKept(
  page: Page,
  viewport: { width: number },
  checked: boolean,
  where: { x: number; y: number },
): Promise<void> {
  await expect(roleDrawer(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "操作紀錄" })).toBeFocused();
  const notice = toast(page, SAVE_FAILED);
  await expect(notice).toBeVisible();
  const box = await boxOf(notice);
  expect(Math.round(box.x)).toBe(Math.round(where.x));
  expect(Math.round(box.y)).toBe(Math.round(where.y));
  await expect(page.getByText("有未儲存的變更")).toBeVisible();
  await expect(page.getByRole("button", { name: "儲存" })).toBeVisible();
  await expect(page.getByRole("button", { name: "取消" })).toBeVisible();
  await expect(editedCell(page, viewport)).toBeChecked({ checked });
}

test.describe("06-02-S77 錯誤通知蓋在操作紀錄抽屜上時按 Esc", () => {
  for (const viewport of [DESKTOP, PHONE]) {
    test(`錯誤通知在抽屜開啟之後才出現：Esc 關抽屜、回到矩陣頁，通知與編輯內容留著（${String(viewport.width)}）`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      const failures = watchFailures(page);
      await signIn(page, createAdmin());
      await answerChanges(page);
      const held = gate();
      await failSaves(page, held.opened);
      await openRoles(page, viewport);
      const checked = await editOneCell(page, viewport);

      const sent = page.waitForRequest(
        (request) => request.method() === "PUT" && new URL(request.url()).pathname === MATRIX_API,
      );
      await page.getByRole("button", { name: "儲存" }).click();
      await sent;
      await page.getByRole("button", { name: "操作紀錄" }).click();
      const drawer = roleDrawer(page);
      await expect(drawer.getByRole("listitem")).toHaveCount(20);
      held.open();
      const notice = toast(page, SAVE_FAILED);
      await expect(notice).toBeVisible();
      await expectAbove(notice, drawer);
      const where = await restingBoxOf(notice);
      await drawer.getByRole("button", { name: "關閉" }).focus();

      await page.keyboard.press("Escape");

      await expectDrawerClosedDraftKept(page, viewport, checked, where);
      // A second Esc changes nothing: the toast does not take Esc.
      await page.keyboard.press("Escape");
      await expectDrawerClosedDraftKept(page, viewport, checked, where);
      expect(failures.errors).toEqual([]);
    });
  }

  test("錯誤通知先出現、再開啟抽屜：Esc 關抽屜、回到矩陣頁，通知與編輯內容留著（1470）", async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page, createAdmin());
    await answerChanges(page);
    await failSaves(page, Promise.resolve());
    await openRoles(page, DESKTOP);
    const checked = await editOneCell(page, DESKTOP);

    await page.getByRole("button", { name: "儲存" }).click();
    const notice = toast(page, SAVE_FAILED);
    await expect(notice).toBeVisible();
    await page.getByRole("button", { name: "操作紀錄" }).click();
    const drawer = roleDrawer(page);
    await expect(drawer.getByRole("listitem")).toHaveCount(20);
    await expectAbove(notice, drawer);
    const where = await restingBoxOf(notice);
    await drawer.getByRole("button", { name: "關閉" }).focus();

    await page.keyboard.press("Escape");

    await expectDrawerClosedDraftKept(page, DESKTOP, checked, where);
  });
});

// ---------------------------------------------------------------------------
// The three endpoints, per role
// ---------------------------------------------------------------------------

/** The keys each item of the three lists may carry (endpoint-authorization.mdx). */
const ALLOWED_KEYS = {
  users: [
    "createdAt",
    "deletedCode",
    "email",
    "id",
    "isSeeder",
    "name",
    "passwordSetupPending",
    "role",
    "setupMailUnsent",
    "status",
  ],
  history: ["action", "actor", "changes", "id", "occurredAt"],
  roles: ["action", "actor", "cells", "id", "occurredAt", "versionAfter", "versionBefore"],
} as const;

/** One answer as the table compares it. */
interface Answer {
  status: number;
  code: string;
  body: string;
  itemKeys: string[][];
}

/** Sends GET `path` with the cookies of `context` (none when signed out). */
async function readAs(context: BrowserContext, origin: string, path: string): Promise<Answer> {
  const response = await context.request.get(`${origin}${path}`);
  const body = await response.text();
  const parsed = JSON.parse(body) as { code?: string; data?: { items?: object[] } | null };
  const items = parsed.data?.items ?? [];
  return {
    status: response.status(),
    code: parsed.code ?? "",
    body,
    itemKeys: items.map((item) => Object.keys(item).sort()),
  };
}

/** Learns the API origin from the first API request `page` sends. */
async function apiOriginOf(page: Page): Promise<string> {
  const request = page.waitForRequest((each) =>
    new URL(each.url()).pathname.startsWith("/api/v1/"),
  );
  await page.goto("/account/login");
  return new URL((await request).url()).origin;
}

/** A signed-in device for `who`. */
async function deviceOf(
  browser: Browser,
  who: { email: string; passphrase: string },
): Promise<BrowserContext> {
  return (await signedInDevice(browser, who)).context;
}

test("三個端點對每個角色的回應不變：系統管理員與 Seeder 200 且只有允許的欄位，平台成員與降級者 403，未登入與登入已失效 401，不存在的帳號 404，都沒有答案", async ({
  page,
  browser,
}) => {
  const origin = await apiOriginOf(page);
  const admin = createAdmin();
  const seeder = readSeederAccount();
  const member = createAccount({ name: freshName("成員") });
  const demoted = createAdmin();
  const expired = createAdmin();
  const target = createAccount({ name: freshName("目標") });
  const paths = {
    users: `${USERS_API}?limit=20&offset=0`,
    history: `${historyPath(target.id)}?limit=100&offset=0`,
    roles: `${CHANGES_API}?limit=20&offset=0`,
  } as const;
  const adminDevice = await deviceOf(browser, admin);
  // One edit, so the target's history has a record whose fields can be checked.
  const csrf = (await adminDevice.cookies()).find((cookie) => cookie.name === CSRF_COOKIE);
  const edited = await adminDevice.request.put(`${origin}${USERS_API}/${target.id}`, {
    headers: { "X-CSRF-Token": csrf?.value ?? "" },
    data: { name: `${target.name}改`, email: target.email, role: "user" },
  });
  expect(edited.status()).toBe(200);

  const contexts = {
    admin: adminDevice,
    seeder: await deviceOf(browser, seeder),
    member: await deviceOf(browser, member),
    demoted: await deviceOf(browser, demoted),
    expired: await deviceOf(browser, expired),
    signedOut: await browser.newContext({ locale: "zh-TW" }),
  };
  setRole(demoted.email, "user");
  ageSessions(expired.email, 91, 0);

  const expected: Record<keyof typeof contexts, { status: number; code: string }> = {
    admin: { status: 200, code: "OK" },
    seeder: { status: 200, code: "OK" },
    member: { status: 403, code: "PERMISSION_DENIED" },
    demoted: { status: 403, code: "PERMISSION_DENIED" },
    expired: { status: 401, code: "AUTH_REQUIRED" },
    signedOut: { status: 401, code: "AUTH_REQUIRED" },
  };
  for (const [role, context] of Object.entries(contexts) as [
    keyof typeof contexts,
    BrowserContext,
  ][]) {
    for (const [name, path] of Object.entries(paths) as [keyof typeof paths, string][]) {
      const answer = await readAs(context, origin, path);
      expect(answer.body, `${role} ${name}`).not.toMatch(ANSWER_WORDS);
      expect({ status: answer.status, code: answer.code }, `${role} ${name}`).toEqual(
        expected[role],
      );
      if (answer.status !== 200) {
        expect(JSON.parse(answer.body), `${role} ${name}`).toMatchObject({ data: null });
        continue;
      }
      // The role history may be empty in a fresh run; the other two never are here.
      if (name !== "roles") expect(answer.itemKeys.length, `${role} ${name}`).toBeGreaterThan(0);
      for (const keys of answer.itemKeys) {
        expect(keys, `${role} ${name} item keys`).toEqual([...ALLOWED_KEYS[name]]);
      }
    }
  }
  // An account that does not exist is 404 to an admin, not an empty list.
  const missing = await readAs(
    contexts.admin,
    origin,
    `${historyPath(randomUUID())}?limit=100&offset=0`,
  );
  const missingBody = JSON.parse(missing.body) as { data: unknown };
  expect({ status: missing.status, data: missingBody.data }).toEqual({ status: 404, data: null });
  // The session cookie is httpOnly: a page script cannot read it.
  const access = (await contexts.admin.cookies()).find((cookie) => cookie.name === ACCESS_COOKIE);
  expect(access?.httpOnly).toBe(true);

  for (const context of Object.values(contexts)) await context.close();
});
