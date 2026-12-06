/**
 * Deleting a deactivated account on the user-management page against the real
 * backend and Vite dev server (spec user-management §刪除帳號; account-deletion
 * task 5.1, design D11). Every journey signs in with a system administrator it
 * created itself (shared/fixtures/roles.ts), so journeys stay independent when
 * Playwright runs them in parallel and the shared Seeder admin is never
 * changed. The sign-in, account creation, `rowOf` and `toast` follow
 * user-management.spec.ts, which this file does not change.
 */
import { randomBytes } from "node:crypto";

import type { Locator, Page, Response } from "@playwright/test";

import { createAccount, type TestAccount } from "../shared/accounts.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";

// Each journey signs in (argon2id) and waits for mail or several writes.
test.describe.configure({ timeout: 120_000 });

const PAGE_PATH = "/admin/user-management";
const USERS_API = "/api/v1/users";
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1470, height: 900 };
/** The short code's alphabet: upper-case letters and digits without 0, O, 1, I and L. */
const DELETED_LABEL = /^已刪除的使用者 #[2-9A-HJKMNP-Z]{6}$/;

/** A fresh Email no account has, tagged by journey. */
function freshEmail(tag: string): string {
  return `${tag}-${randomBytes(6).toString("hex")}@example.com`;
}

/** A display name unique to this run, so a search finds exactly one row. */
function freshName(prefix: string): string {
  return `${prefix}${randomBytes(3).toString("hex")}`;
}

/** Creates a system administrator who is not the Seeder admin. */
function createAdmin(): TestAccount {
  return createAccount({ name: freshName("管理員"), role: "super_admin" });
}

/** The accounts table. */
function table(page: Page): Locator {
  return page.getByRole("table", { name: "使用者列表" });
}

/** The table row holding `text`. */
function rowOf(page: Page, text: string): Locator {
  return table(page).getByRole("row").filter({ hasText: text });
}

/** The shell's toast that carries `title`. */
function toast(page: Page, title: string): Locator {
  return page.locator("[data-slot=toast]").filter({ hasText: title });
}

/** The document is no wider than the window. */
async function expectNoSideScroll(page: Page): Promise<void> {
  const widths = await page.evaluate(() => ({
    document: document.documentElement.scrollWidth,
    window: window.innerWidth,
  }));
  expect(widths.document, "the page has no horizontal scrollbar").toBeLessThanOrEqual(
    widths.window,
  );
}

/** Opens the page and waits for the first rows. */
async function openPage(page: Page): Promise<void> {
  await page.goto(PAGE_PATH);
  await expect(table(page).getByRole("row").nth(1)).toBeVisible();
}

/** Types `keyword` into the search box and waits until the list shows the result. */
async function search(page: Page, keyword: string): Promise<void> {
  const answered = page.waitForResponse(
    (response) =>
      response.request().method() === "GET" &&
      new URL(response.url()).pathname === USERS_API &&
      new URL(response.url()).searchParams.get("q") === keyword,
  );
  await page.getByLabel("搜尋使用者").fill(keyword);
  expect((await answered).status()).toBe(200);
}

/** Adds an account through the 新增使用者 dialog and waits for the success toast. */
async function addUser(page: Page, values: { name: string; email: string }): Promise<void> {
  await page.getByRole("button", { name: "新增使用者" }).click();
  const dialog = page.getByRole("dialog", { name: "新增使用者" });
  await dialog.getByLabel("姓名").fill(values.name);
  await dialog.getByLabel("電子郵件").fill(values.email);
  await dialog.getByLabel("系統角色").selectOption({ label: "平台成員" });
  await dialog.getByRole("button", { name: "儲存" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(toast(page, "使用者已建立")).toBeVisible();
}

/** Confirms 停用 on the row holding `email` and waits for the row to say so. */
async function disableUser(page: Page, email: string): Promise<void> {
  await rowOf(page, email).getByRole("button", { name: /^停用/ }).click();
  const confirm = page.getByRole("alertdialog", { name: "停用帳號" });
  await confirm.getByRole("button", { name: "停用", exact: true }).click();
  await expect(confirm).toHaveCount(0);
  await expect(rowOf(page, email).getByRole("button", { name: /^啟用/ })).toBeVisible();
}

/** Opens the delete confirmation of the row holding `email`. */
async function openDelete(page: Page, email: string): Promise<Locator> {
  await rowOf(page, email).getByRole("button", { name: /^刪除/ }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toBeVisible();
  return confirm;
}

/** Presses 刪除 in the open confirmation and returns the DELETE answer. */
async function confirmDelete(page: Page, confirm: Locator, id: string): Promise<Response> {
  const answered = page.waitForResponse(
    (response) =>
      response.request().method() === "DELETE" &&
      new URL(response.url()).pathname === `${USERS_API}/${id}`,
  );
  await confirm.getByRole("button", { name: "刪除", exact: true }).click();
  return answered;
}

/** The id of the account `email`, read from its row. */
async function idOf(page: Page, email: string): Promise<string> {
  const id = await rowOf(page, email).getAttribute("data-user-id");
  if (id === null) throw new Error(`no row for ${email}`);
  return id;
}

test("[06-01-S64] 刪除已停用的帳號", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  const admin = createAdmin();
  const name = freshName("刪除");
  const email = freshEmail("delete");
  await signIn(page, admin);
  await openPage(page);

  await addUser(page, { name, email });
  await search(page, email);
  await disableUser(page, email);
  const id = await idOf(page, email);

  const confirm = await openDelete(page, email);
  await expect(confirm).toHaveAccessibleName(`確定要刪除 ${name} 的帳號嗎？`);
  const response = await confirmDelete(page, confirm, id);
  expect(response.status()).toBe(204);
  expect(await response.text()).toBe("");
  await expect(toast(page, "帳號已刪除")).toBeVisible();
  await expect(confirm).toHaveCount(0);

  // 全部狀態: the row is gone, and the keyword no longer finds it.
  await expect(rowOf(page, email)).toHaveCount(0);
  await expect(page.getByText(name)).toHaveCount(0);

  // 已刪除: the account reads as its short code, with 「—」 for the Email.
  // The keyword is cleared first, and its read awaited before the filter
  // changes: a search never finds a deleted account (S84).
  const cleared = page.waitForResponse(
    (answer) =>
      answer.request().method() === "GET" &&
      new URL(answer.url()).pathname === USERS_API &&
      !new URL(answer.url()).searchParams.has("q"),
  );
  await page.getByLabel("搜尋使用者").fill("");
  expect((await cleared).status()).toBe(200);
  const deletedList = page.waitForResponse(
    (answer) =>
      answer.request().method() === "GET" &&
      new URL(answer.url()).pathname === USERS_API &&
      new URL(answer.url()).searchParams.get("status") === "deleted" &&
      !new URL(answer.url()).searchParams.has("q"),
  );
  await page.getByLabel("狀態篩選").selectOption({ label: "已刪除" });
  await expect(page).toHaveURL(/status=deleted/);
  expect((await deletedList).status()).toBe(200);
  const deletedRow = table(page).locator(`tr[data-user-id="${id}"]`);
  const cells = deletedRow.getByRole("cell");
  await expect(cells.nth(0)).toHaveText(DELETED_LABEL);
  await expect(cells.nth(1)).toHaveText("—");
  await expect(deletedRow).toContainText("已刪除");
  await expect(deletedRow.getByRole("button")).toHaveCount(1);
  await expect(page.getByText(name)).toHaveCount(0);
  await expect(page.getByText(email)).toHaveCount(0);
});

test("[06-01-S86] 以手機寬度開啟刪除確認", async ({ page }) => {
  await page.setViewportSize(PHONE);
  const admin = createAdmin();
  const target = createAccount({ name: freshName("手機刪") });
  await signIn(page, admin);
  await openPage(page);
  await search(page, target.email);
  await disableUser(page, target.email);

  const remove = rowOf(page, target.email).getByRole("button", { name: /^刪除/ });
  await remove.scrollIntoViewIfNeeded();
  await expect(remove).toBeVisible();
  await expectNoSideScroll(page);
  const confirm = await openDelete(page, target.email);

  const submit = confirm.getByRole("button", { name: "刪除", exact: true });
  const cancel = confirm.getByRole("button", { name: "取消" });
  const submitBox = await submit.boundingBox();
  const cancelBox = await cancel.boundingBox();
  if (submitBox === null || cancelBox === null) throw new Error("the buttons are not laid out");
  expect(submitBox.y + submitBox.height, "「刪除」 sits above 「取消」").toBeLessThanOrEqual(
    cancelBox.y,
  );
  for (const box of [submitBox, cancelBox]) {
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(PHONE.width);
    expect(box.y + box.height).toBeLessThanOrEqual(PHONE.height);
  }
  await expectNoSideScroll(page);

  await cancel.click();
  await expect(confirm).toHaveCount(0);
  await expect(rowOf(page, target.email).getByRole("button", { name: /^刪除/ })).toBeVisible();
});

test("[06-01-S87] 以手機寬度完成刪除", async ({ page }) => {
  await page.setViewportSize(PHONE);
  const admin = createAdmin();
  const target = createAccount({ name: freshName("手機完") });
  await signIn(page, admin);
  await openPage(page);
  await search(page, target.email);
  await disableUser(page, target.email);

  const confirm = await openDelete(page, target.email);
  const response = await confirmDelete(page, confirm, target.id);

  expect(response.status()).toBe(204);
  await expect(toast(page, "帳號已刪除")).toBeVisible();
  await expect(rowOf(page, target.email)).toHaveCount(0);
  await expectNoSideScroll(page);
});
