/**
 * Acceptance journeys for deleting accounts on the user-management page
 * (account-deletion acceptance, #942), against the real backend and Vite dev
 * server. account-deletion.spec.ts owns the tagged journeys S64, S86 and S87;
 * this file adds what acceptance has to see in a browser and the other layers
 * cannot: the row's controls and their order, the confirmation's copy, focus
 * and layout at 1470, 768 and 390, the races with a second administrator, the
 * deleted row and its change history, the four screen states, the requests the
 * page sends and where the session lives. Titles carry the Scenario number
 * without the bracketed tag, so the coverage map keeps the owners it has.
 *
 * Every journey signs in with a system administrator it creates itself; the
 * second administrator acts through its own signed-in browser context, as
 * another person on another device would.
 */
import { randomBytes } from "node:crypto";

import type {
  APIResponse,
  Browser,
  BrowserContext,
  ConsoleMessage,
  Locator,
  Page,
  Response,
} from "@playwright/test";

import { createAccount, setActive, type TestAccount } from "../shared/accounts.ts";
import { errorEnvelope, okEnvelope, recordApiRequests } from "../shared/api-stubs.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { pathIs, signIn, signedInDevice, SIGN_IN_PATH } from "../shared/fixtures/roles.ts";
import { readSeederAccount } from "../shared/seeder-account.ts";
import { chooseFilter, clearFilter, filterButton } from "../shared/task-list-page.ts";

test.describe.configure({ timeout: 150_000 });

const PAGE_PATH = "/admin/user-management";
const USERS_API = "/api/v1/users";
const DESKTOP = { width: 1470, height: 900 };
const TABLET = { width: 768, height: 900 };
const PHONE = { width: 390, height: 844 };
const CODE = "[2-9A-HJKMNP-Z]{6}";
const DELETED_LABEL = new RegExp(`^已刪除的使用者 #${CODE}$`);
const DESCRIPTION = "刪除後無法復原：姓名與 Email 會被清除，對方再也無法登入。他留下的紀錄會保留。";
const NOT_SAVED = "這次的變更沒有儲存";
const CONFLICT = "同一時間有其他變更正在進行。列表已重新整理，請確認後再試一次。";
const UNAVAILABLE = "平台暫時沒有回應，帳號維持原狀。請稍後再試。";
const CSRF_COOKIE = "__Host-ls_csrf";
const ACCESS_COOKIE = "__Host-ls_at";

function tag(): string {
  return randomBytes(3).toString("hex");
}

function createAdmin(): TestAccount {
  return createAccount({ name: `驗收管理員${tag()}`, role: "super_admin" });
}

/** An inactive account with a unique name. */
function createInactive(prefix: string): TestAccount {
  const account = createAccount({ name: `${prefix}${tag()}` });
  setActive(account.email, false);
  return account;
}

function table(page: Page): Locator {
  return page.getByRole("table", { name: "使用者列表" });
}

function rowOf(page: Page, text: string): Locator {
  return table(page).getByRole("row").filter({ hasText: text });
}

function rowById(page: Page, id: string): Locator {
  return table(page).locator(`tr[data-user-id="${id}"]`);
}

function toast(page: Page, title: string): Locator {
  return page.locator("[data-slot=toast]").filter({ hasText: title });
}

/** Collects JS errors, failed requests and console errors other than HTTP status lines. */
function watchFailures(page: Page): { failed: string[]; errors: string[] } {
  const failed: string[] = [];
  const errors: string[] = [];
  page.on("requestfailed", (request) => {
    const reason = request.failure()?.errorText ?? "";
    // The dev server runs React in StrictMode: every query mounts twice and the
    // first fetch is cancelled. A cancelled request is not a failure.
    if (reason === "net::ERR_ABORTED" && request.method() === "GET") return;
    failed.push(`${request.method()} ${request.url()} ${reason}`);
  });
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message: ConsoleMessage) => {
    if (message.type() !== "error") return;
    // Chrome logs every 4xx/5xx answer as "Failed to load resource"; the journeys
    // assert those answers themselves.
    if (message.text().startsWith("Failed to load resource")) return;
    errors.push(message.text());
  });
  return { failed, errors };
}

async function openPage(page: Page, query = ""): Promise<void> {
  await page.goto(`${PAGE_PATH}${query}`);
  await expect(table(page).getByRole("row").nth(1)).toBeVisible();
}

async function search(page: Page, keyword: string): Promise<void> {
  const answered = page.waitForResponse(
    (response) =>
      response.request().method() === "GET" &&
      new URL(response.url()).pathname === USERS_API &&
      (new URL(response.url()).searchParams.get("q") ?? "") === keyword,
  );
  await page.getByLabel("搜尋使用者").fill(keyword);
  expect((await answered).status()).toBe(200);
}

/** The 「清除篩選」 where the table goes when nothing matches; the toolbar has one as well. */
function emptyClear(page: Page): Locator {
  return page.locator("[data-slot='empty']").getByRole("button", { name: "清除篩選" });
}

/** The status filter has the three statuses; it is left closed. */
async function expectStatusOptions(
  page: Page,
  label = "狀態",
  words = ["啟用", "停用", "已刪除"],
): Promise<void> {
  await filterButton(page, label).click();
  await expect(page.getByRole("listbox").getByRole("option")).toHaveText(words);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox")).toHaveCount(0);
}

async function chooseStatus(page: Page, label: string, value: string | null): Promise<void> {
  const answered = page.waitForResponse(
    (response) =>
      response.request().method() === "GET" &&
      new URL(response.url()).pathname === USERS_API &&
      new URL(response.url()).searchParams.get("status") === value,
  );
  await chooseFilter(page, "狀態", label);
  expect((await answered).status()).toBe(200);
}

function deleteButton(row: Locator): Locator {
  return row.getByRole("button", { name: /^刪除/ });
}

async function openDelete(page: Page, row: Locator): Promise<Locator> {
  await deleteButton(row).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toBeVisible();
  return confirm;
}

function waitDelete(page: Page, id: string): Promise<Response> {
  return page.waitForResponse(
    (response) =>
      response.request().method() === "DELETE" &&
      new URL(response.url()).pathname === `${USERS_API}/${id}`,
  );
}

/** Sends a request as the context's signed-in user, with the CSRF header a page would send. */
async function asUser(
  context: BrowserContext,
  method: "GET" | "PUT" | "DELETE" | "POST",
  path: string,
  data?: unknown,
): Promise<APIResponse> {
  const cookies = await context.cookies();
  const csrf = cookies.find((cookie) => cookie.name === CSRF_COOKIE)?.value ?? "";
  const headers: Record<string, string> = method === "GET" ? {} : { "X-CSRF-Token": csrf };
  const options = data === undefined ? { headers } : { headers, data };
  return context.request.fetch(`${apiOrigin()}${path}`, { method, ...options });
}

/** The API origin the page talks to, learned from its first API request. */
let apiBase = "";

function apiOrigin(): string {
  if (apiBase === "") throw new Error("no API request seen yet");
  return apiBase;
}

/** Learns the API origin from the requests `page` sends. */
function learnApiOrigin(page: Page): void {
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/api/v1/")) apiBase = url.origin;
  });
}

/** Signs in a second administrator on its own device. */
async function secondAdmin(browser: Browser): Promise<{ context: BrowserContext; page: Page }> {
  return signedInDevice(browser, createAdmin());
}

async function box(
  locator: Locator,
): Promise<{ x: number; y: number; width: number; height: number }> {
  const value = await locator.boundingBox();
  if (value === null) throw new Error("not laid out");
  return value;
}

async function styleOf(locator: Locator, ...names: string[]): Promise<Record<string, string>> {
  return locator.evaluate((element, keys) => {
    const style = getComputedStyle(element);
    return Object.fromEntries(keys.map((key) => [key, style.getPropertyValue(key)]));
  }, names);
}

test("S65 S67 確認視窗：列上操作、文字、焦點、遮罩與取消（1470）", async ({ page }) => {
  learnApiOrigin(page);
  await page.setViewportSize(DESKTOP);
  const failures = watchFailures(page);
  const seen = recordApiRequests(page);
  const prefix = `列操作${tag()}`;
  const inactive = createAccount({ name: `${prefix}停` });
  setActive(inactive.email, false);
  const active = createAccount({ name: `${prefix}啟` });
  await signIn(page, createAdmin());
  await openPage(page);
  await search(page, prefix);

  const inactiveRow = rowOf(page, inactive.email);
  const activeRow = rowOf(page, active.email);
  await expect(deleteButton(activeRow)).toHaveCount(0);
  const names = await inactiveRow.getByRole("button").evaluateAll((buttons) =>
    buttons.map((button) => {
      const labelled = button.getAttribute("aria-labelledby");
      if (labelled !== null) {
        return labelled
          .split(" ")
          .map((id) => document.getElementById(id)?.textContent ?? "")
          .join(" ");
      }
      return button.getAttribute("aria-label") ?? button.textContent ?? "";
    }),
  );
  expect(names).toEqual([
    `編輯 ${inactive.name}`,
    `查看 ${inactive.name} 的異動紀錄`,
    `啟用 ${inactive.name}`,
    `刪除 ${inactive.name}`,
  ]);
  const enableBox = await box(inactiveRow.getByRole("button", { name: /^啟用/ }));
  const deleteBox = await box(deleteButton(inactiveRow));
  expect(deleteBox.x, "刪除 sits right of 啟用").toBeGreaterThanOrEqual(
    enableBox.x + enableBox.width,
  );
  // 刪除 looks like the row's 停用 (ui-design §design token 對應).
  const look = ["color", "background-color", "border-color", "font-size", "border-radius"];
  expect(await styleOf(deleteButton(inactiveRow), ...look)).toEqual(
    await styleOf(activeRow.getByRole("button", { name: /^停用/ }), ...look),
  );

  const seeder = readSeederAccount();
  await search(page, seeder.email);
  await expect(rowOf(page, seeder.email)).toHaveCount(1);
  await expect(deleteButton(rowOf(page, seeder.email))).toHaveCount(0);
  await search(page, prefix);

  const confirm = await openDelete(page, inactiveRow);
  const title = `確定要刪除 ${inactive.name} 的帳號嗎？`;
  await expect(confirm).toHaveAccessibleName(title);
  await expect(confirm).toHaveAccessibleDescription(DESCRIPTION);
  await expect(confirm.getByRole("heading", { name: title })).toBeVisible();
  const submit = confirm.getByRole("button", { name: "刪除", exact: true });
  const cancel = confirm.getByRole("button", { name: "取消", exact: true });
  await expect(submit).toBeFocused();
  await expect(confirm.getByRole("button", { name: "關閉" })).toBeVisible();
  await expect(confirm.locator("input, textarea, select")).toHaveCount(0);
  const dialogBox = await box(confirm);
  expect(Math.round(dialogBox.width)).toBe(400);
  expect(Math.abs(dialogBox.x + dialogBox.width / 2 - DESKTOP.width / 2)).toBeLessThanOrEqual(1);
  const submitBox = await box(submit);
  const cancelBox = await box(cancel);
  expect(cancelBox.x + cancelBox.width).toBeLessThanOrEqual(submitBox.x);
  expect(Math.abs(cancelBox.y - submitBox.y)).toBeLessThanOrEqual(1);
  const closeBox = await box(confirm.getByRole("button", { name: "關閉" }));
  expect(closeBox.x).toBeGreaterThan(dialogBox.x + dialogBox.width / 2);
  expect(closeBox.y).toBeLessThan(dialogBox.y + 40);
  const titleColor = (await styleOf(confirm.getByRole("heading", { name: title }), "color")).color;
  expect(titleColor).toBe((await styleOf(submit, "background-color"))["background-color"]);

  // A click on the overlay keeps it; Esc closes it and gives focus back.
  await page.mouse.click(5, 5);
  await expect(confirm).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(confirm).toHaveCount(0);
  await expect(deleteButton(inactiveRow)).toBeFocused();

  // 取消: nothing is sent, the account stays inactive, focus returns to 刪除.
  const again = await openDelete(page, inactiveRow);
  await again.getByRole("button", { name: "取消", exact: true }).click();
  await expect(again).toHaveCount(0);
  await expect(deleteButton(inactiveRow)).toBeFocused();
  await expect(inactiveRow.getByRole("button", { name: /^啟用/ })).toBeVisible();
  expect(seen.filter((request) => request.method === "DELETE")).toHaveLength(0);

  expect(failures.failed).toEqual([]);
  expect(failures.errors).toEqual([]);
});

test("S64 S71 S74 刪除後的焦點、已刪除那一列與異動紀錄面板；cookie 與儲存空間", async ({
  page,
  context,
}) => {
  learnApiOrigin(page);
  await page.setViewportSize(DESKTOP);
  const failures = watchFailures(page);
  const seen = recordApiRequests(page);
  const cookieHeaders: string[] = [];
  page.on("requestfinished", (request) => {
    if (!new URL(request.url()).pathname.startsWith("/api/v1/")) return;
    void request.allHeaders().then((headers) => {
      cookieHeaders.push(
        `${request.method()} ${new URL(request.url()).pathname} ${headers.cookie ?? ""}`,
      );
    });
  });
  const admin = createAdmin();
  const name = `Ann Lin ${tag()}`;
  const email = `ann-${tag()}${tag()}@example.com`;
  await signIn(page, admin);
  await openPage(page);

  // Created through the page, so the account has a 新增 record with its name and Email.
  await page.getByRole("button", { name: "新增使用者" }).click();
  const form = page.getByRole("dialog", { name: "新增使用者" });
  await form.getByLabel("姓名").fill(name);
  await form.getByLabel("電子郵件").fill(email);
  await form.getByLabel("系統角色").selectOption({ label: "平台成員" });
  await form.getByRole("button", { name: "儲存" }).click();
  await expect(toast(page, "使用者已建立")).toBeVisible();
  await search(page, email);
  const row = rowOf(page, email);
  await row.getByRole("button", { name: /^停用/ }).click();
  const disable = page.getByRole("alertdialog", { name: "停用帳號" });
  await disable.getByRole("button", { name: "停用", exact: true }).click();
  await expect(row.getByRole("button", { name: /^啟用/ })).toBeVisible();
  const id = await row.getAttribute("data-user-id");
  if (id === null) throw new Error("no id");

  const confirm = await openDelete(page, row);
  const answered = waitDelete(page, id);
  await confirm.getByRole("button", { name: "刪除", exact: true }).click();
  expect((await answered).status()).toBe(204);
  await expect(toast(page, "帳號已刪除")).toBeVisible();
  await expect(toast(page, "帳號已刪除")).toHaveText(/^帳號已刪除/);
  await expect(row).toHaveCount(0);
  // The search now finds nothing, so focus goes to 清除篩選 (ui-design 刪除後的焦點 (3)).
  await expect(page.getByText("找不到符合條件的使用者")).toBeVisible();
  await expect(emptyClear(page)).toBeFocused();
  expect(seen.filter((request) => request.method === "DELETE")).toHaveLength(1);

  await emptyClear(page).click();
  await expect(page).not.toHaveURL(/[?&](q|role|status)=/);
  await chooseStatus(page, "已刪除", "deleted");
  await expect(page).toHaveURL(/status=deleted/);
  await expectStatusOptions(page);
  const deletedRow = rowById(page, id);
  const cells = deletedRow.getByRole("cell");
  await expect(cells.nth(0)).toHaveText(DELETED_LABEL);
  const label = (await cells.nth(0).textContent()) ?? "";
  await expect(cells.nth(1)).toHaveText("—");
  await expect(cells.nth(2)).toHaveText("平台成員");
  await expect(cells.nth(3)).toHaveText("已刪除");
  await expect(cells.nth(4)).toHaveText(/^\d{4}-\d{2}-\d{2}$/);
  const nameLook = await styleOf(
    cells.nth(0).locator("*").first().or(cells.nth(0)).first(),
    "font-weight",
    "color",
  );
  expect(Number(nameLook["font-weight"])).toBeLessThanOrEqual(400);
  expect(nameLook.color).toBe(
    (await styleOf(cells.nth(1).locator("*").first().or(cells.nth(1)).first(), "color")).color,
  );
  await expect(deletedRow.getByRole("button")).toHaveCount(1);
  const history = deletedRow.getByRole("button", { name: `查看 ${label} 的異動紀錄` });
  await expect(history).toBeVisible();

  await history.click();
  const sheet = page.getByRole("dialog", { name: "異動紀錄" });
  await expect(sheet).toBeVisible();
  await expect(sheet).toHaveAccessibleDescription(`目標帳號：${label}`);
  const items = sheet.getByRole("listitem");
  await expect(items.first()).toContainText("刪除");
  await expect(items.first()).toContainText(`操作者：${admin.name}`);
  await expect(items.first()).not.toContainText("→");
  await expect(items.first()).not.toContainText("：已清除");
  const created = items.filter({ hasText: "新增" });
  await expect(created).toContainText("姓名：已清除");
  await expect(created).toContainText("電子郵件：已清除");
  const deactivated = items.filter({ hasText: "停用" }).first();
  await expect(deactivated).toContainText("啟用");
  // The 刪除 badge uses the same error colours as the 停用 badge.
  const deletedBadge = items.first().getByText("刪除", { exact: true });
  const disabledBadge = deactivated.getByText("停用", { exact: true });
  const badge = ["color", "background-color", "border-color"];
  expect(await styleOf(deletedBadge, ...badge)).toEqual(await styleOf(disabledBadge, ...badge));
  await expect(page.getByText(name)).toHaveCount(0);
  await expect(page.getByText(email)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(history).toBeFocused();

  // Every API request carried the session cookie; no token sits in web storage.
  const afterSignIn = cookieHeaders.filter(
    (line) => !line.startsWith("POST /api/v1/sessions ") && !line.includes("/auth-options"),
  );
  expect(afterSignIn.length).toBeGreaterThan(0);
  const userCalls = afterSignIn.filter((line) => line.includes(" /api/v1/users"));
  expect(userCalls.length).toBeGreaterThan(3);
  for (const line of userCalls) {
    expect(line).toContain(ACCESS_COOKIE);
  }
  const cookies = await context.cookies();
  const access = cookies.find((cookie) => cookie.name === ACCESS_COOKIE);
  expect(access?.httpOnly).toBe(true);
  const stored = await page.evaluate(() => ({
    cookie: document.cookie,
    local: JSON.stringify({ ...window.localStorage }),
    session: JSON.stringify({ ...window.sessionStorage }),
  }));
  expect(stored.cookie).not.toContain(ACCESS_COOKIE);
  if (access !== undefined) {
    expect(stored.local).not.toContain(access.value);
    expect(stored.session).not.toContain(access.value);
  }
  expect(`${stored.local}${stored.session}`).not.toMatch(/token|jwt|bearer/i);

  expect(failures.failed).toEqual([]);
  expect(failures.errors).toEqual([]);
});

test("S76 已刪除的操作者在面板上顯示短碼，與已刪除篩選下那一列相同", async ({ page, browser }) => {
  learnApiOrigin(page);
  await page.setViewportSize(DESKTOP);
  const failures = watchFailures(page);
  const admin = createAdmin();
  const operator = createAdmin();
  const target = createAccount({ name: `被停用${tag()}` });
  await signIn(page, admin);
  const device = await signedInDevice(browser, operator);
  const disabled = await asUser(device.context, "PUT", `${USERS_API}/${target.id}/account-status`, {
    status: "inactive",
  });
  expect(disabled.status()).toBe(200);
  await device.context.close();
  const mine = page.context();
  expect(
    (
      await asUser(mine, "PUT", `${USERS_API}/${operator.id}/account-status`, {
        status: "inactive",
      })
    ).status(),
  ).toBe(200);
  expect((await asUser(mine, "DELETE", `${USERS_API}/${operator.id}`)).status()).toBe(204);

  await openPage(page, "?status=deleted");
  const operatorRow = rowById(page, operator.id);
  await expect(operatorRow.getByRole("cell").first()).toHaveText(DELETED_LABEL);
  const label = (await operatorRow.getByRole("cell").first().textContent()) ?? "";

  await clearFilter(page, "狀態");
  await search(page, target.email);
  await rowOf(page, target.email)
    .getByRole("button", { name: /的異動紀錄$/ })
    .click();
  const sheet = page.getByRole("dialog", { name: "異動紀錄" });
  const entry = sheet.getByRole("listitem").filter({ hasText: "停用" }).first();
  await expect(entry).toContainText(`操作者：${label}`);
  await expect(sheet).not.toContainText(operator.name);
  expect(failures.failed).toEqual([]);
  expect(failures.errors).toEqual([]);
});

test("S68 確認前帳號被另一位重新啟用：關閉、錯誤提示、那一列變回啟用", async ({
  page,
  browser,
}) => {
  learnApiOrigin(page);
  await page.setViewportSize(DESKTOP);
  const failures = watchFailures(page);
  const target = createInactive("重新啟用");
  await signIn(page, createAdmin());
  await openPage(page);
  await search(page, target.email);
  const row = rowOf(page, target.email);
  const confirm = await openDelete(page, row);

  const other = await secondAdmin(browser);
  expect(
    (
      await asUser(other.context, "PUT", `${USERS_API}/${target.id}/account-status`, {
        status: "active",
      })
    ).status(),
  ).toBe(200);
  await other.context.close();

  const answered = waitDelete(page, target.id);
  await confirm.getByRole("button", { name: "刪除", exact: true }).click();
  const response = await answered;
  expect(response.status()).toBe(409);
  expect((await response.json()).code).toBe("ACCOUNT_USER_NOT_DEACTIVATED");
  await expect(confirm).toHaveCount(0);
  const notice = toast(page, "帳號未停用，無法刪除");
  await expect(notice).toBeVisible();
  await expect(notice).not.toContainText(NOT_SAVED);
  await expect(notice).not.toContainText(UNAVAILABLE);
  const disable = row.getByRole("button", { name: /^停用/ });
  await expect(disable).toBeVisible();
  await expect(deleteButton(row)).toHaveCount(0);
  await expect(row).toContainText("啟用");
  await expect(disable).toBeFocused();
  expect(failures.failed).toEqual([]);
  expect(failures.errors).toEqual([]);
});

test("S69 另一位已先刪除，再按刪除仍顯示帳號已刪除、只有一筆刪除紀錄", async ({
  page,
  browser,
}) => {
  learnApiOrigin(page);
  await page.setViewportSize(DESKTOP);
  const target = createInactive("同時刪");
  await signIn(page, createAdmin());
  await openPage(page);
  await search(page, target.email);
  const confirm = await openDelete(page, rowOf(page, target.email));

  const other = await secondAdmin(browser);
  expect((await asUser(other.context, "DELETE", `${USERS_API}/${target.id}`)).status()).toBe(204);
  await other.context.close();

  const answered = waitDelete(page, target.id);
  await confirm.getByRole("button", { name: "刪除", exact: true }).click();
  expect((await answered).status()).toBe(204);
  await expect(toast(page, "帳號已刪除")).toBeVisible();
  await expect(rowOf(page, target.email)).toHaveCount(0);
  const changes = await asUser(page.context(), "GET", `${USERS_API}/${target.id}/account-changes`);
  const items = (await changes.json()).data.items as { action: string }[];
  expect(items.filter((item) => item.action === "deleted")).toHaveLength(1);
});

test("S72 列表過時：對已被刪除的帳號按啟用", async ({ page, browser }) => {
  learnApiOrigin(page);
  await page.setViewportSize(DESKTOP);
  const failures = watchFailures(page);
  const target = createInactive("過時");
  await signIn(page, createAdmin());
  await openPage(page);
  await search(page, target.email);
  const row = rowOf(page, target.email);
  await expect(row.getByRole("button", { name: /^啟用/ })).toBeVisible();

  const other = await secondAdmin(browser);
  expect((await asUser(other.context, "DELETE", `${USERS_API}/${target.id}`)).status()).toBe(204);
  await other.context.close();

  const answered = page.waitForResponse(
    (response) =>
      response.request().method() === "PUT" &&
      new URL(response.url()).pathname === `${USERS_API}/${target.id}/account-status`,
  );
  await row.getByRole("button", { name: /^啟用/ }).click();
  const response = await answered;
  expect(response.status()).toBe(409);
  expect((await response.json()).code).toBe("ACCOUNT_USER_DELETED");
  const notice = toast(page, NOT_SAVED);
  await expect(notice).toBeVisible();
  await expect(notice).toContainText(CONFLICT);
  await expect(row).toHaveCount(0);
  expect(failures.failed).toEqual([]);
  expect(failures.errors).toEqual([]);
});

test("刪除失敗（500）時確認視窗不關、顯示沒有儲存", async ({ page }) => {
  learnApiOrigin(page);
  await page.setViewportSize(DESKTOP);
  const target = createInactive("失敗");
  await signIn(page, createAdmin());
  await openPage(page);
  await search(page, target.email);
  await page.route(`**${USERS_API}/${target.id}`, async (route) => {
    if (route.request().method() !== "DELETE") return route.fallback();
    return route.fulfill({
      status: 500,
      contentType: "application/json",
      body: errorEnvelope("INTERNAL_ERROR", "系統發生錯誤，請稍後再試"),
    });
  });
  const confirm = await openDelete(page, rowOf(page, target.email));
  await confirm.getByRole("button", { name: "刪除", exact: true }).click();
  const notice = toast(page, NOT_SAVED);
  await expect(notice).toBeVisible();
  await expect(notice).toContainText(UNAVAILABLE);
  await expect(confirm).toBeVisible();
  await expect(confirm.getByRole("button", { name: "刪除", exact: true })).toBeFocused();
  await page.unroute(`**${USERS_API}/${target.id}`);
  await confirm.getByRole("button", { name: "取消", exact: true }).click();
  await expect(rowOf(page, target.email).getByRole("button", { name: /^啟用/ })).toBeVisible();
});

test("S83 S84 已刪除篩選的四種狀態與搜尋比對不到已刪除的帳號", async ({ page, browser }) => {
  learnApiOrigin(page);
  await page.setViewportSize(DESKTOP);
  const failures = watchFailures(page);
  const victim = createInactive("Lin");
  await signIn(page, createAdmin());
  expect((await asUser(page.context(), "DELETE", `${USERS_API}/${victim.id}`)).status()).toBe(204);
  await openPage(page, "?status=deleted");
  await expect(rowById(page, victim.id)).toHaveCount(1);

  // S84: no keyword ever finds a deleted account, its stand-in name or Email.
  for (const keyword of ["lin", "已刪除", "invalid"]) {
    await search(page, keyword);
    await expect(page.getByText("找不到符合條件的使用者")).toBeVisible();
    await expect(emptyClear(page)).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
  }
  await emptyClear(page).click();
  await expect(page).not.toHaveURL(/[?&](q|role|status)=/);
  await expect(page.getByLabel("搜尋使用者")).toHaveValue("");

  // S83 empty: the platform has deleted accounts here, so the empty page is stubbed.
  const deletedQuery = (url: URL): boolean =>
    url.pathname === USERS_API && url.searchParams.get("status") === "deleted";
  await page.route(deletedQuery, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: okEnvelope({ items: [], total: 0, limit: 20, offset: 0 }),
    }),
  );
  await chooseFilter(page, "狀態", "已刪除");
  await expect(page.getByText("找不到符合條件的使用者")).toBeVisible();
  await expect(page.getByText("請嘗試清除篩選條件或使用不同的關鍵字")).toBeVisible();
  await expect(emptyClear(page)).toBeVisible();
  await expect(table(page)).toHaveCount(0);
  await page.unroute(deletedQuery);

  // loading: the first load of the deleted list shows the skeleton, marked busy.
  let release = (): void => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(deletedQuery, async (route) => {
    await held;
    await route.fallback();
  });
  await page.goto(`${PAGE_PATH}?status=deleted`);
  await expect(page.locator("[aria-busy=true]").first()).toBeVisible();
  release();
  await expect(rowById(page, victim.id)).toHaveCount(1);
  await page.unroute(deletedQuery);

  // error: a 500 on the deleted list shows the load error with 重試.
  await page.route(deletedQuery, (route) =>
    route.fulfill({
      status: 500,
      contentType: "application/json",
      body: errorEnvelope("INTERNAL_ERROR", "系統發生錯誤，請稍後再試"),
    }),
  );
  await page.goto(`${PAGE_PATH}?status=deleted`);
  await expect(page.getByRole("button", { name: "重試" })).toBeVisible();
  await page.unroute(deletedQuery);
  await page.getByRole("button", { name: "重試" }).click();
  await expect(rowById(page, victim.id)).toHaveCount(1);

  // no permission: another administrator demotes this one; the next read of the
  // deleted list is a real 403 and the page goes to the dashboard.
  const other = await secondAdmin(browser);
  const me = await asUser(page.context(), "GET", "/api/v1/current-session");
  const self = (await me.json()).data.user as { id: string; name: string; email: string };
  expect(
    (
      await asUser(other.context, "PUT", `${USERS_API}/${self.id}`, {
        name: self.name,
        email: self.email,
        role: "user",
      })
    ).status(),
  ).toBe(200);
  await other.context.close();
  const refused = page.waitForResponse(
    (response) =>
      deletedQuery(new URL(response.url())) &&
      new URL(response.url()).searchParams.get("q") === "zz" &&
      response.status() === 403,
  );
  await page.getByLabel("搜尋使用者").fill("zz");
  expect((await (await refused).json()).code).toBe("PERMISSION_DENIED");
  await expect(page).toHaveURL(pathIs("/dashboard/dashboard"));
  await expect(page.getByRole("table", { name: "使用者列表" })).toHaveCount(0);
  expect(failures.errors).toEqual([]);
});

test("S70 S85 已刪除的帳號：留著的登入狀態回登入頁，原密碼登入失敗與打錯密碼同一句", async ({
  page,
  browser,
}) => {
  learnApiOrigin(page);
  const victim = createAccount({ name: `留登入${tag()}` });
  await signIn(page, createAdmin());
  const device = await signedInDevice(browser, victim);
  const mine = page.context();
  expect(
    (
      await asUser(mine, "PUT", `${USERS_API}/${victim.id}/account-status`, { status: "inactive" })
    ).status(),
  ).toBe(200);
  expect((await asUser(mine, "DELETE", `${USERS_API}/${victim.id}`)).status()).toBe(204);

  await device.page.goto("/dashboard/dashboard");
  await expect(device.page).toHaveURL(pathIs(SIGN_IN_PATH));
  await device.context.close();

  const fresh = await browser.newContext({ locale: "zh-TW" });
  const login = await fresh.newPage();
  const attempt = async (password: string): Promise<string> => {
    await login.goto(SIGN_IN_PATH);
    await login.getByLabel("電子郵件").fill(victim.email);
    await login.getByLabel("密碼", { exact: true }).fill(password);
    const answered = login.waitForResponse(
      (response) => new URL(response.url()).pathname === "/api/v1/sessions",
    );
    await login.getByRole("button", { name: "登入", exact: true }).click();
    const response = await answered;
    expect(response.status()).toBe(401);
    expect((await response.json()).code).toBe("ACCOUNT_INVALID_CREDENTIALS");
    const alert = login.getByRole("alert").first();
    await expect(alert).toBeVisible();
    return (await alert.textContent()) ?? "";
  };
  const withOld = await attempt(victim.passphrase);
  const withWrong = await attempt(`${victim.passphrase}x`);
  expect(withOld).toBe(withWrong);
  await expect(login).toHaveURL(pathIs(SIGN_IN_PATH));
  expect((await fresh.cookies()).some((cookie) => cookie.name === ACCESS_COOKIE)).toBe(false);
  await fresh.close();
});

test("英文介面：確認視窗、提示、已刪除那一列與面板的徽章", async ({ browser }) => {
  const context = await browser.newContext({ locale: "en-US", viewport: DESKTOP });
  await context.addInitScript(() => window.localStorage.setItem("labelsuite.lang", "en"));
  const page = await context.newPage();
  const admin = createAdmin();
  const target = createInactive("Eng");
  await page.goto(SIGN_IN_PATH);
  await page.getByLabel(/email/i).fill(admin.email);
  await page.getByLabel(/^password$/i).fill(admin.passphrase);
  await page.getByRole("button", { name: /^sign in$/i }).click();
  await expect(page).toHaveURL(pathIs("/dashboard/dashboard"));
  await page.goto(PAGE_PATH);
  const list = page.getByRole("table");
  await expect(list.getByRole("row").nth(1)).toBeVisible();
  const searched = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === USERS_API &&
      new URL(response.url()).searchParams.get("q") === target.email,
  );
  await page.getByRole("searchbox", { name: "Search users" }).fill(target.email);
  await searched;
  const row = list.locator(`tr[data-user-id="${target.id}"]`);
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: /^Delete/ }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toHaveAccessibleName(`Delete ${target.name}'s account?`);
  await expect(confirm).toHaveAccessibleDescription(
    "This can't be undone. Their name and email are erased and they can no longer sign in. Records they left stay.",
  );
  await expect(confirm.getByRole("button", { name: "Cancel", exact: true })).toBeVisible();
  const submit = confirm.getByRole("button", { name: "Delete", exact: true });
  await expect(submit).toBeFocused();
  await submit.click();
  await expect(
    page.locator("[data-slot=toast]").filter({ hasText: "Account deleted" }),
  ).toBeVisible();

  await page.goto(`${PAGE_PATH}?status=deleted`);
  const deletedRow = page.getByRole("table").locator(`tr[data-user-id="${target.id}"]`);
  await expect(deletedRow.getByRole("cell").first()).toHaveText(
    new RegExp(`^Deleted user #${CODE}$`),
  );
  await expect(deletedRow.getByRole("cell").nth(3)).toHaveText("Deleted");
  await expectStatusOptions(page, "Status", ["Active", "Disabled", "Deleted"]);
  await deletedRow.getByRole("button").click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("listitem").first()).toContainText("Deleted");
  await context.close();
});

test("768 與 390：確認視窗的寬度與按鈕排法、已刪除帳號的面板", async ({ page }) => {
  learnApiOrigin(page);
  const target = createInactive("寬度");
  const other = createInactive("寬度刪");
  await signIn(page, createAdmin());
  expect((await asUser(page.context(), "DELETE", `${USERS_API}/${other.id}`)).status()).toBe(204);

  await page.setViewportSize(TABLET);
  await openPage(page);
  await search(page, target.email);
  let confirm = await openDelete(page, rowOf(page, target.email));
  let dialogBox = await box(confirm);
  expect(Math.round(dialogBox.width)).toBe(400);
  let submitBox = await box(confirm.getByRole("button", { name: "刪除", exact: true }));
  let cancelBox = await box(confirm.getByRole("button", { name: "取消", exact: true }));
  expect(cancelBox.x + cancelBox.width).toBeLessThanOrEqual(submitBox.x);
  await page.keyboard.press("Escape");

  await page.setViewportSize(PHONE);
  confirm = await openDelete(page, rowOf(page, target.email));
  dialogBox = await box(confirm);
  const left = dialogBox.x;
  const right = PHONE.width - (dialogBox.x + dialogBox.width);
  expect(left).toBeCloseTo(16, 0);
  expect(right).toBeCloseTo(16, 0);
  submitBox = await box(confirm.getByRole("button", { name: "刪除", exact: true }));
  cancelBox = await box(confirm.getByRole("button", { name: "取消", exact: true }));
  // Side by side on the right, 「取消」 on the left; 32px of padding and the 1px border.
  expect(Math.abs(submitBox.y - cancelBox.y)).toBeLessThanOrEqual(1);
  expect(cancelBox.x + cancelBox.width).toBeLessThan(submitBox.x);
  expect(dialogBox.x + dialogBox.width - (submitBox.x + submitBox.width)).toBeCloseTo(33, 0);
  await page.keyboard.press("Escape");

  // The status filter keeps its options and stands under the full-width search box.
  const searchBox = await box(page.getByLabel("搜尋使用者"));
  const statusBox = await box(filterButton(page, "狀態"));
  expect(statusBox.y).toBeGreaterThanOrEqual(searchBox.y + searchBox.height);
  await expectStatusOptions(page);

  await search(page, "");
  await chooseStatus(page, "已刪除", "deleted");
  const deletedRow = rowById(page, other.id);
  await deletedRow.getByRole("button").scrollIntoViewIfNeeded();
  await deletedRow.getByRole("button").click();
  const sheet = page.getByRole("dialog", { name: "異動紀錄" });
  await expect(sheet.getByRole("listitem").first()).toContainText("刪除");
  await expect
    .poll(async () => {
      const sheetBox = await box(sheet);
      return [Math.round(sheetBox.width), Math.round(sheetBox.y + sheetBox.height)];
    })
    .toEqual([PHONE.width, PHONE.height]);
  const widths = await page.evaluate(() => ({
    document: document.documentElement.scrollWidth,
    window: window.innerWidth,
  }));
  expect(widths.document).toBeLessThanOrEqual(widths.window);
});
