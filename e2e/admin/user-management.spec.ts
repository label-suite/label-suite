/**
 * The user-management page against the real backend and Vite dev server
 * (spec user-management, login-session, account-email-change; user-management
 * task 7.5). Every journey signs in through the real sign-in page with an
 * account it created itself (shared/fixtures/roles.ts), so journeys stay
 * independent when Playwright runs them in parallel and the shared Seeder
 * admin is never changed. Mail goes to the mail stub; a link is opened by its
 * path and fragment, relative to baseURL. The e2e deployment has a mail
 * service, so the no-mail branches (06-01-S48–S50) are verified by the
 * backend and component tests.
 *
 * The four screen states use page.route only on the list endpoint, and only
 * in the journey that says so; every other journey reaches the real backend.
 */
import { randomBytes } from "node:crypto";

import type { Locator, Page, Request, Response } from "@playwright/test";

import {
  createAccount,
  createExpiredLink,
  sessionsOf,
  setRole,
  showAccount,
  type TestAccount,
} from "../shared/accounts.ts";
import { okEnvelope } from "../shared/api-stubs.ts";
import { expect, test, type Mailbox } from "../shared/fixtures/index.ts";
import {
  LANDING_PATH,
  SIGN_IN_PATH,
  pathIs,
  signIn,
  signedInDevice,
  submitSignIn,
} from "../shared/fixtures/roles.ts";
import {
  UNUSABLE_SENTENCE,
  linksIn,
  newPassphrase,
  resetLinkPathIn,
  setNewPassword,
  setPasswordCard,
} from "../shared/password-reset.ts";
import { chooseFilter, chooseSort, clearFilter, sortButton } from "../shared/task-list-page.ts";

// Most journeys sign in two or three accounts (argon2id each) and wait for mail.
test.describe.configure({ timeout: 120_000 });

const PAGE_PATH = "/admin/user-management";
const USERS_API = "/api/v1/users";
const CURRENT_SESSION_API = "/api/v1/current-session";
const LINK_CHECK_API = "/api/v1/password-link-checks";
const PROFILE_PATH = "/account/profile";
const VERIFY_PATH = "/account/verify-email-change";
const WRONG_SIGN_IN = "帳號或密碼錯誤，請再試一次";
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1470, height: 900 };

/** A fresh Email no account has, tagged by journey. */
function freshEmail(tag: string): string {
  return `${tag}-${randomBytes(6).toString("hex")}@example.com`;
}

/** A display name unique to this run, so a search finds exactly one row. */
function freshName(prefix: string): string {
  return `${prefix}${randomBytes(3).toString("hex")}`;
}

/** Creates a system administrator who is not the Seeder admin. */
function createAdmin(prefix = "管理員"): TestAccount {
  return createAccount({ name: freshName(prefix), role: "super_admin" });
}

/** An error envelope shaped like the backend's, for the journeys that fake one answer. */
function errorEnvelope(code: string, message: string): Record<string, unknown> {
  return {
    success: false,
    code,
    message,
    data: null,
    timestamp: new Date().toISOString(),
    traceId: "00000000-0000-4000-8000-000000000000",
    errors: null,
  };
}

/** True for the list query (GET /api/v1/users, any query string). */
function isListQuery(request: Request): boolean {
  return request.method() === "GET" && new URL(request.url()).pathname === USERS_API;
}

/** The accounts table. */
function table(page: Page): Locator {
  return page.getByRole("table", { name: "使用者列表" });
}

/** The table row holding `email`. */
function rowOf(page: Page, email: string): Locator {
  return table(page).getByRole("row").filter({ hasText: email });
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

/** The 「清除篩選」 where the table goes when nothing matches; the toolbar has one as well. */
function emptyClear(page: Page): Locator {
  return page.locator("[data-slot='empty']").getByRole("button", { name: "清除篩選" });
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
      isListQuery(response.request()) && new URL(response.url()).searchParams.get("q") === keyword,
  );
  await page.getByLabel("搜尋使用者").fill(keyword);
  expect((await answered).status()).toBe(200);
}

/** Fills the open add or edit dialog. */
async function fillUserForm(
  dialog: Locator,
  values: { name?: string; email?: string; role?: "平台成員" | "系統管理員" },
): Promise<void> {
  if (values.name !== undefined) {
    await dialog.getByLabel("姓名").fill(values.name);
  }
  if (values.email !== undefined) {
    await dialog.getByLabel("電子郵件").fill(values.email);
  }
  if (values.role !== undefined) {
    await dialog.getByLabel("系統角色").selectOption({ label: values.role });
  }
}

/** Adds an account through the 新增使用者 dialog and waits for the success toast. */
async function addUser(
  page: Page,
  values: { name: string; email: string; role: "平台成員" | "系統管理員" },
): Promise<Response> {
  await page.getByRole("button", { name: "新增使用者" }).click();
  const dialog = page.getByRole("dialog", { name: "新增使用者" });
  await fillUserForm(dialog, values);
  const created = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" && new URL(response.url()).pathname === USERS_API,
  );
  await dialog.getByRole("button", { name: "儲存" }).click();
  const response = await created;
  expect(response.status()).toBe(201);
  await expect(dialog).toHaveCount(0);
  await expect(toast(page, "使用者已建立")).toContainText("設定密碼信已寄出");
  return response;
}

/** Opens the edit dialog of the row holding `email`, changes it and saves. */
async function editUser(
  page: Page,
  email: string,
  values: { name?: string; email?: string; role?: "平台成員" | "系統管理員" },
): Promise<Response> {
  await rowOf(page, email).getByRole("button", { name: /^編輯/ }).click();
  const dialog = page.getByRole("dialog", { name: "編輯使用者" });
  await fillUserForm(dialog, values);
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === "PUT" &&
      /^\/api\/v1\/users\/[^/]+$/.test(new URL(response.url()).pathname),
  );
  await dialog.getByRole("button", { name: "儲存" }).click();
  return saved;
}

/** Confirms 停用 on the row holding `email` and returns the answer. */
async function disableUser(page: Page, email: string): Promise<Response> {
  await rowOf(page, email).getByRole("button", { name: /^停用/ }).click();
  const confirm = page.getByRole("alertdialog", { name: "停用帳號" });
  await expect(confirm).toBeVisible();
  const answered = page.waitForResponse(
    (response) =>
      response.request().method() === "PUT" && response.url().endsWith("/account-status"),
  );
  await confirm.getByRole("button", { name: "停用", exact: true }).click();
  return answered;
}

/** Presses 啟用 on the row holding `email` and returns the answer. */
async function enableUser(page: Page, email: string): Promise<Response> {
  const answered = page.waitForResponse(
    (response) =>
      response.request().method() === "PUT" && response.url().endsWith("/account-status"),
  );
  await rowOf(page, email).getByRole("button", { name: /^啟用/ }).click();
  return answered;
}

/** Waits for the `count`-th mail to `email` and returns its set-password link path. */
async function setupLinkFor(mailbox: Mailbox, email: string, count = 1): Promise<string> {
  await expect.poll(async () => (await mailbox.messagesTo(email)).length).toBe(count);
  const mails = await mailbox.messagesTo(email);
  const link = resetLinkPathIn(mails[count - 1]?.text ?? "");
  if (link === null) {
    throw new Error("The set-password mail carries no link.");
  }
  return link;
}

/** Opens a set-password link and returns the link check's status. */
async function openLink(page: Page, linkPath: string): Promise<number> {
  const checked = page.waitForResponse(
    (response) => new URL(response.url()).pathname === LINK_CHECK_API,
  );
  // A link differing only in its fragment would be a same-document navigation.
  await page.goto("about:blank");
  await page.goto(linkPath);
  return (await checked).status();
}

/** Expects the dead-link panel of the set-password page. */
async function expectDeadLink(page: Page): Promise<void> {
  await expect(setPasswordCard(page).getByRole("alert")).toContainText(UNUSABLE_SENTENCE);
  await expect(page.getByRole("button", { name: "設定密碼", exact: true })).toHaveCount(0);
}

/** Expects the sign-in page to refuse `email` with the generic message. */
async function expectSignInRefused(page: Page, email: string, passphrase: string): Promise<void> {
  await submitSignIn(page, { email, passphrase });
  await expect(page.getByRole("alert")).toHaveText(WRONG_SIGN_IN);
  await expect(page).toHaveURL(pathIs(SIGN_IN_PATH));
}

/** The status of the next current-session query the page sends after `action`. */
async function nextSessionStatus(page: Page, action: () => Promise<unknown>): Promise<number> {
  const answered = page.waitForResponse(
    (response) => new URL(response.url()).pathname === CURRENT_SESSION_API,
  );
  await action();
  return (await answered).status();
}

test.describe("access", () => {
  test("[06-01-S03] 未登入者開啟頁面", async ({ page }) => {
    const listQueries: Request[] = [];
    page.on("request", (request) => {
      if (isListQuery(request)) listQueries.push(request);
    });

    await page.goto(PAGE_PATH);

    await expect(page).toHaveURL(pathIs(SIGN_IN_PATH));
    await expect(page.getByRole("region", { name: "登入" })).toBeVisible();
    expect(listQueries).toHaveLength(0);
  });

  test("[06-01-S04] 平台成員開啟頁面", async ({ page }) => {
    const member = createAccount({ name: freshName("成員") });
    await signIn(page, member);
    const listQueries: Request[] = [];
    page.on("request", (request) => {
      if (isListQuery(request)) listQueries.push(request);
    });

    await page.goto(PAGE_PATH);

    await expect(page).toHaveURL(pathIs(LANDING_PATH));
    await expect(table(page)).toHaveCount(0);
    await expect(page.getByText(member.email)).toHaveCount(0);
    expect(listQueries).toHaveLength(0);
  });

  test("[06-01-S06] 被降級的系統管理員以有效憑證讀取", async ({ page }) => {
    const admin = createAdmin();
    await signIn(page, admin);
    await openPage(page);
    setRole(admin.email, "user");

    // Rereading the list (a filter change) is refused, and the page leaves at once.
    const refused = page.waitForResponse(
      (response) =>
        isListQuery(response.request()) &&
        new URL(response.url()).searchParams.get("role") === "user",
    );
    await chooseFilter(page, "系統角色", "平台成員");
    const response = await refused;
    expect(response.status()).toBe(403);
    expect(await response.json()).toMatchObject({ code: "PERMISSION_DENIED", data: null });

    await expect(page).toHaveURL(pathIs(LANDING_PATH));
    await expect(table(page)).toHaveCount(0);
    await expect(page.locator("[data-slot=toast]")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "系統管理" })).toHaveCount(0);
  });

  test("[06-01-S07] 被降級的系統管理員送出異動", async ({ page }) => {
    const admin = createAdmin();
    const target = createAccount({ name: freshName("目標") });
    await signIn(page, admin);
    await openPage(page);
    await search(page, target.email);
    setRole(admin.email, "user");

    const response = await disableUser(page, target.email);

    expect(response.status()).toBe(403);
    expect(await response.json()).toMatchObject({ code: "PERMISSION_DENIED", data: null });
    await expect(page).toHaveURL(pathIs(LANDING_PATH));
    await expect(table(page)).toHaveCount(0);
    expect(showAccount(target.id).active, "the target stays active").toBe(true);
  });
});

test("[06-01-S08] 以手機寬度管理帳號", async ({ page, mailbox }) => {
  await page.setViewportSize(PHONE);
  const admin = createAdmin();
  const name = freshName("手機");
  const email = freshEmail("phone");
  await signIn(page, admin);
  await openPage(page);
  await expectNoSideScroll(page);

  // Search, then filter: the admin's own row is found and then filtered away.
  await search(page, admin.email);
  await expect(rowOf(page, admin.email)).toBeVisible();
  await chooseFilter(page, "系統角色", "平台成員");
  await expect(page).toHaveURL(/role=user/);
  await expect(page.getByText("找不到符合條件的使用者")).toBeVisible();
  await expectNoSideScroll(page);
  await emptyClear(page).click();
  await expect(page).toHaveURL(pathIs(PAGE_PATH));

  // Sort from the button, which keeps the order in the URL.
  await chooseSort(page, "建立時間：舊到新");
  await expect(page).toHaveURL(/\?sort=created_at\.asc$/);
  await expect(sortButton(page)).toHaveText("建立時間：舊到新");
  await expect(table(page).getByRole("row").nth(1)).toBeVisible();
  await expectNoSideScroll(page);

  // Add.
  await addUser(page, { name, email, role: "平台成員" });
  await setupLinkFor(mailbox, email);
  await search(page, email);
  await expect(rowOf(page, email)).toContainText(name);
  await expectNoSideScroll(page);

  // Edit.
  const renamed = `${name}改`;
  expect((await editUser(page, email, { name: renamed })).status()).toBe(200);
  await expect(toast(page, "帳號資訊已更新")).toBeVisible();
  await expect(rowOf(page, email)).toContainText(renamed);
  await expectNoSideScroll(page);

  // Disable, then enable.
  expect((await disableUser(page, email)).status()).toBe(200);
  await expect(toast(page, "帳號已停用")).toBeVisible();
  await expect(rowOf(page, email)).toContainText("停用");
  await expect(rowOf(page, email).getByRole("button", { name: /^啟用/ })).toBeVisible();
  await expectNoSideScroll(page);

  expect((await enableUser(page, email)).status()).toBe(200);
  await expect(toast(page, "帳號已重新啟用")).toBeVisible();
  await expect(rowOf(page, email).getByRole("button", { name: /^停用/ })).toBeVisible();
  await expectNoSideScroll(page);
});

test.describe("set-password links", () => {
  test("[06-01-S19] 受邀者在期限內設定密碼", async ({ page, browser, mailbox }) => {
    const admin = createAdmin();
    const name = freshName("受邀");
    const email = freshEmail("invitee");
    await signIn(page, admin);
    await openPage(page);
    const created = await addUser(page, { name, email, role: "平台成員" });
    const body: unknown = await created.json();
    expect(JSON.stringify(body)).not.toMatch(/token|reset-password/);
    const link = await setupLinkFor(mailbox, email);

    const invitee = await browser.newContext({ locale: "zh-TW" });
    const inviteePage = await invitee.newPage();
    expect(await openLink(inviteePage, link)).toBe(200);
    const fresh = newPassphrase();
    await setNewPassword(setPasswordCard(inviteePage, "設定密碼"), fresh, "設定密碼");
    await expect(setPasswordCard(inviteePage, "設定密碼").getByRole("status")).toContainText(
      "密碼設定完成，請登入。",
    );
    await signIn(inviteePage, { email, passphrase: fresh });
    await invitee.close();

    // passwordSetupPending is now false: the row no longer offers a resend.
    const list = page.waitForResponse(
      (response) =>
        isListQuery(response.request()) && new URL(response.url()).searchParams.get("q") === email,
    );
    await page.goto(`${PAGE_PATH}?q=${encodeURIComponent(email)}`);
    const reread = (await (await list).json()) as { data: { items: unknown[] } };
    expect(reread.data.items).toEqual([
      expect.objectContaining({ email, status: "active", passwordSetupPending: false }),
    ]);
    await expect(rowOf(page, email)).toBeVisible();
    await expect(rowOf(page, email).getByRole("button", { name: /^重發設定密碼信/ })).toHaveCount(
      0,
    );
  });

  test("[06-01-S28] 開啟過期的連結", async ({ page }) => {
    const holder = createExpiredLink("invite");

    expect(await openLink(page, holder.linkPath)).toBe(400);

    await expectDeadLink(page);
  });

  test("[06-01-S29] 連結使用兩次", async ({ page, mailbox }) => {
    const admin = createAdmin();
    const email = freshEmail("twice");
    await signIn(page, admin);
    await openPage(page);
    await addUser(page, { name: freshName("兩次"), email, role: "平台成員" });
    const link = await setupLinkFor(mailbox, email);
    await page.getByRole("button", { name: "登出" }).click();
    await expect(page).toHaveURL(pathIs(SIGN_IN_PATH));

    expect(await openLink(page, link)).toBe(200);
    await setNewPassword(setPasswordCard(page, "設定密碼"), newPassphrase(), "設定密碼");
    await expect(setPasswordCard(page, "設定密碼").getByRole("status")).toBeVisible();

    expect(await openLink(page, link)).toBe(400);
    await expectDeadLink(page);
  });

  test("[06-01-S46] 重發後開啟舊連結", async ({ page, browser, mailbox }) => {
    const admin = createAdmin();
    const email = freshEmail("resend");
    await signIn(page, admin);
    await openPage(page);
    await addUser(page, { name: freshName("重發"), email, role: "平台成員" });
    const oldLink = await setupLinkFor(mailbox, email);
    await search(page, email);

    const resent = page.waitForResponse((response) =>
      response.url().endsWith("/password-setup-mails"),
    );
    await rowOf(page, email)
      .getByRole("button", { name: /^重發設定密碼信/ })
      .click();
    const response = await resent;
    expect(response.status()).toBe(201);
    expect(await response.json()).toMatchObject({ data: { setupMail: "sent" } });
    await expect(toast(page, "設定密碼信已寄出")).toContainText(email);
    const newLink = await setupLinkFor(mailbox, email, 2);
    expect(newLink).not.toBe(oldLink);

    const invitee = await browser.newContext({ locale: "zh-TW" });
    const inviteePage = await invitee.newPage();
    expect(await openLink(inviteePage, oldLink)).toBe(400);
    await expectDeadLink(inviteePage);
    expect(await openLink(inviteePage, newLink)).toBe(200);
    await setNewPassword(setPasswordCard(inviteePage, "設定密碼"), newPassphrase(), "設定密碼");
    await expect(setPasswordCard(inviteePage, "設定密碼").getByRole("status")).toContainText(
      "密碼設定完成，請登入。",
    );
    await invitee.close();
  });
});

test.describe("sign-out effects", () => {
  test("[06-01-S31][01-05-S18] 修改登入中帳號的 Email，兩台裝置都回到登入頁", async ({
    page,
    browser,
  }) => {
    const admin = createAdmin();
    const member = createAccount({ name: freshName("改信箱") });
    const changed = freshEmail("admin-set");
    const deviceA = await signedInDevice(browser, member);
    const deviceB = await signedInDevice(browser, member);
    await signIn(page, admin);
    await openPage(page);
    await search(page, member.email);

    const response = await editUser(page, member.email, { email: changed });
    expect(response.status()).toBe(200);
    expect(await response.json()).toMatchObject({ data: { thisDeviceSignedOut: false } });
    await expect(toast(page, "帳號資訊已更新")).toBeVisible();

    for (const device of [deviceA, deviceB]) {
      const status = await nextSessionStatus(device.page, () =>
        device.page.getByRole("link", { name: "前往個人設定" }).click(),
      );
      expect(status).toBe(401);
      await expect(device.page).toHaveURL(pathIs(SIGN_IN_PATH));
    }
    for (const session of sessionsOf(changed)) {
      expect(session.revokedAt, "the session ended").not.toBeNull();
      expect(session.loggedOutAt, "not recorded as a sign-out").toBeNull();
    }

    await expectSignInRefused(deviceA.page, member.email, member.passphrase);
    await signIn(deviceA.page, { email: changed, passphrase: member.passphrase });
    await deviceA.context.close();
    await deviceB.context.close();
  });

  test("[06-01-S35][01-05-S11][01-05-S38] 停用登入中的帳號，所有裝置立刻失效", async ({
    page,
    browser,
  }) => {
    const admin = createAdmin();
    const member = createAccount({ name: freshName("停用") });
    const deviceA = await signedInDevice(browser, member);
    const deviceB = await signedInDevice(browser, member);
    await signIn(page, admin);
    await openPage(page);
    await search(page, member.email);

    const response = await disableUser(page, member.email);
    expect(response.status()).toBe(200);
    await expect(toast(page, "帳號已停用")).toContainText(
      `${member.name} 已無法登入，所有登入中的狀態都已失效。`,
    );
    await expect(rowOf(page, member.email)).toContainText("停用");

    for (const device of [deviceA, deviceB]) {
      // The next request is refused and the refresh cookie cannot extend it.
      const refreshed = device.page.waitForResponse(
        (answer) => new URL(answer.url()).pathname === "/api/v1/session-refreshes",
      );
      const status = await nextSessionStatus(device.page, () => device.page.reload());
      expect(status).toBe(401);
      expect((await refreshed).status()).toBe(401);
      await expect(device.page).toHaveURL(pathIs(SIGN_IN_PATH));
    }
    const sessions = sessionsOf(member.email);
    expect(sessions).toHaveLength(2);
    for (const session of sessions) {
      expect(session.revokedAt).not.toBeNull();
      expect(session.loggedOutAt).toBeNull();
    }
    await expectSignInRefused(deviceA.page, member.email, member.passphrase);
    await deviceA.context.close();
    await deviceB.context.close();
  });

  test("[06-01-S42] 確認停用自己", async ({ page }) => {
    const admin = createAdmin();
    await signIn(page, admin);
    await openPage(page);
    await search(page, admin.email);

    await rowOf(page, admin.email).getByRole("button", { name: /^停用/ }).click();
    const confirm = page.getByRole("alertdialog", { name: "停用帳號" });
    await expect(confirm).toContainText("這是你自己的帳號。");
    const answered = page.waitForResponse((response) => response.url().endsWith("/account-status"));
    await confirm.getByRole("button", { name: "停用", exact: true }).click();
    const response = await answered;
    expect(response.status()).toBe(200);
    expect(await response.json()).toMatchObject({ data: { thisDeviceSignedOut: true } });

    await expect(page).toHaveURL(pathIs(SIGN_IN_PATH));
    await expect(page.locator("[data-slot=toast]")).toHaveCount(0);
    const status = await nextSessionStatus(page, () => page.goto(PAGE_PATH));
    expect(status).toBe(401);
    await expect(page).toHaveURL(pathIs(SIGN_IN_PATH));
    expect(showAccount(admin.id).active).toBe(false);
  });
});

test("[01-04-S89] 系統管理員改 Email 後待驗證的連結失效", async ({ page, browser, mailbox }) => {
  const admin = createAdmin();
  const member = createAccount({ name: freshName("待驗證") });
  const pending = freshEmail("pending");
  const adminSet = freshEmail("admin-set");

  // The member asks for an Email change from the profile page.
  const device = await signedInDevice(browser, member);
  await device.page.goto(PROFILE_PATH);
  await device.page
    .getByRole("region", { name: "個人資料", exact: true })
    .getByRole("button", { name: "變更電子郵件" })
    .click();
  const card = device.page.getByRole("region", { name: "變更電子郵件", exact: true });
  await card.getByLabel("新電子郵件").fill(pending);
  await card.getByLabel("現有密碼", { exact: true }).fill(member.passphrase);
  await card.getByRole("button", { name: "下一步" }).click();
  await expect.poll(async () => (await mailbox.messagesTo(pending)).length).toBe(1);
  const [mail] = await mailbox.messagesTo(pending);
  const verify = linksIn(mail?.text ?? "").find((url) => url.pathname === VERIFY_PATH);
  if (verify === undefined) {
    throw new Error("The Email change mail carries no verification link.");
  }

  // The admin sets another Email.
  await signIn(page, admin);
  await openPage(page);
  await search(page, member.email);
  expect((await editUser(page, member.email, { email: adminSet })).status()).toBe(200);
  await expect(toast(page, "帳號資訊已更新")).toBeVisible();

  // The member's link no longer works, and the Email stays the admin's.
  const answered = device.page.waitForResponse(
    (response) => new URL(response.url()).pathname === "/api/v1/email-change-verifications",
  );
  await device.page.goto(`${verify.pathname}${verify.hash}`);
  const result = await answered;
  expect(result.status()).toBe(400);
  expect(await result.json()).toMatchObject({ code: "ACCOUNT_LINK_UNUSABLE" });
  const panel = device.page.getByRole("region", { name: "變更電子郵件" });
  await expect(panel.getByText(UNUSABLE_SENTENCE)).toBeVisible();
  expect(showAccount(member.id).email).toBe(adminSet);

  await signIn(device.page, { email: adminSet, passphrase: member.passphrase });
  await device.page.goto(PROFILE_PATH);
  const info = device.page.getByRole("region", { name: "個人資料", exact: true });
  await expect(info.getByRole("button", { name: "變更電子郵件" })).toBeVisible();
  await expect(info.getByText(/已寄送驗證信至/)).toHaveCount(0);
  await device.context.close();
});

test.describe("requests and screen states", () => {
  test("畫面打的端點、cookie 與 CSRF、沒有失敗請求與 JS 錯誤、token 不在前端", async ({ page }) => {
    const admin = createAdmin();
    const failed: string[] = [];
    const consoleErrors: string[] = [];
    // Listening starts once signed in: the sign-in page's own 401 session probe is expected.
    await signIn(page, admin);
    page.on("pageerror", (error) => consoleErrors.push(error.message));
    page.on("requestfailed", (request) => {
      const failure = request.failure()?.errorText ?? "";
      // Dev-mode StrictMode aborts the first copy of each mount query (dashboard spec).
      if (request.method() === "GET" && failure.includes("ERR_ABORTED")) return;
      failed.push(`${request.method()} ${request.url()} ${failure}`);
    });
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });
    const userRequests: Request[] = [];
    // Finished requests only: StrictMode's aborted first copy is not a second query.
    page.on("requestfinished", (request) => {
      if (new URL(request.url()).pathname.startsWith(USERS_API)) userRequests.push(request);
    });

    await openPage(page);
    const tabs = page.getByRole("tablist", { name: "管理功能分頁" });
    await expect(tabs.getByRole("tab", { name: "使用者管理" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    // One list query, with the contract's default paging and no filter.
    await expect.poll(() => userRequests.filter(isListQuery).length).toBe(1);
    const lists = userRequests.filter(isListQuery);
    const first = new URL(lists[0]?.url() ?? "");
    expect(Object.fromEntries(first.searchParams)).toEqual({ limit: "20", offset: "0" });
    const headers = await lists[0]?.allHeaders();
    expect(headers?.cookie ?? "").toContain("__Host-ls_at=");

    // A filter and the history panel ask exactly what the contract says.
    await chooseFilter(page, "狀態", "停用");
    await expect(page).toHaveURL(/status=inactive/);
    await clearFilter(page, "狀態");
    await search(page, admin.email);
    const history = page.waitForRequest((request) => request.url().includes("/account-changes"));
    await rowOf(page, admin.email)
      .getByRole("button", { name: `查看 ${admin.name} 的異動紀錄` })
      .click();
    const historyRequest = await history;
    expect(new URL(historyRequest.url()).searchParams.get("limit")).toBe("100");
    await expect(page.getByRole("dialog", { name: "異動紀錄" })).toContainText(
      `目標帳號：${admin.name}`,
    );
    await page.keyboard.press("Escape");

    // A write carries the cookie and the CSRF header.
    const write = page.waitForRequest(
      (request) =>
        request.method() === "PUT" && new URL(request.url()).pathname.startsWith(USERS_API),
    );
    await editUser(page, admin.email, { name: `${admin.name}改` });
    const writeHeaders = await (await write).allHeaders();
    expect(writeHeaders["x-csrf-token"] ?? "").not.toBe("");
    expect(writeHeaders.cookie ?? "").toContain("__Host-ls_at=");
    await expect(toast(page, "帳號資訊已更新")).toBeVisible();

    const storage = await page.evaluate(() => ({
      local: JSON.stringify(window.localStorage),
      session: JSON.stringify(window.sessionStorage),
      cookie: document.cookie,
    }));
    expect(storage.local).not.toMatch(/ls_at|ls_rt|eyJ/);
    expect(storage.session).not.toMatch(/ls_at|ls_rt|eyJ/);
    expect(storage.cookie).not.toContain("__Host-ls_at");
    expect(storage.cookie).not.toContain("__Host-ls_rt");

    expect(failed).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("載入中、讀取失敗、篩不到與無權限四種狀態", async ({ page }) => {
    const admin = createAdmin();
    await signIn(page, admin);

    // Loading: the list answer is held until the skeleton has been seen.
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(`**${USERS_API}?*`, async (route) => {
      await held;
      await route.continue();
    });
    await page.goto(PAGE_PATH);
    await expect(page.getByRole("table", { name: "使用者列表" })).toHaveAttribute(
      "aria-busy",
      "true",
    );
    await expect(page.getByLabel("搜尋使用者")).toBeEnabled();
    release();
    await expect(table(page).getByRole("row").nth(1)).toBeVisible();
    await page.unrouteAll({ behavior: "wait" });

    // Error: 500 until 重試 is pressed, then the real answer.
    let failing = true;
    await page.route(`**${USERS_API}?*`, async (route) => {
      if (failing) {
        await route.fulfill({
          status: 500,
          json: errorEnvelope("INTERNAL_ERROR", "Something went wrong."),
        });
        return;
      }
      await route.continue();
    });
    await page.reload();
    await expect(page.getByText("平台暫時沒有回應，請稍後再試。")).toBeVisible();
    await expect(page.getByLabel("搜尋使用者")).toBeEnabled();
    await expect(table(page)).toHaveCount(0);
    failing = false;
    await page.getByRole("button", { name: "重試" }).click();
    await expect(table(page).getByRole("row").nth(1)).toBeVisible();
    await page.unrouteAll({ behavior: "wait" });

    // Empty: a keyword nobody matches, from the real backend.
    await search(page, `nobody-${randomBytes(4).toString("hex")}`);
    await expect(page.getByText("找不到符合條件的使用者")).toBeVisible();
    await expect(page.getByText("請嘗試清除篩選條件或使用不同的關鍵字")).toBeVisible();
    await expect(table(page)).toHaveCount(0);
    await emptyClear(page).click();
    await expect(page).toHaveURL(pathIs(PAGE_PATH));
    await expect(page.getByLabel("搜尋使用者")).toHaveValue("");

    // No permission: a 403 sends the visitor away with no data and no toast.
    await page.route(`**${USERS_API}?*`, (route) =>
      route.fulfill({
        status: 403,
        json: errorEnvelope("PERMISSION_DENIED", "You do not have permission."),
      }),
    );
    setRole(admin.email, "user");
    await chooseFilter(page, "系統角色", "系統管理員");
    await expect(page).toHaveURL(pathIs(LANDING_PATH));
    await expect(table(page)).toHaveCount(0);
    await expect(page.locator("[data-slot=toast]")).toHaveCount(0);
  });
});

/** A made-up account row, named by its place in the made-up list. */
function madeUpUser(index: number): Record<string, unknown> {
  return {
    id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    name: `Made Up ${String(index)}`,
    email: `made-up-${String(index)}@example.com`,
    role: "user",
    status: "active",
    isSeeder: false,
    passwordSetupPending: false,
    setupMailUnsent: false,
    createdAt: "2026-01-01T00:00:00Z",
  };
}

/** Answers every list query with a made-up list of `total` accounts, cut by the request's range. */
async function stubUserPages(page: Page, total: number): Promise<void> {
  await page.route(
    (url) => url.pathname === USERS_API,
    async (route) => {
      const query = new URL(route.request().url()).searchParams;
      const limit = Number(query.get("limit") ?? "20");
      const offset = Number(query.get("offset") ?? "0");
      const count = Math.max(0, Math.min(limit, total - offset));
      const items = Array.from({ length: count }, (_, index) => madeUpUser(offset + index));
      const hasMore = offset + limit < total;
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

test.describe("page in the URL", () => {
  test("換頁後網址記 page 不記 offset，請求帶 offset，重新整理後還原", async ({ page }) => {
    const admin = createAdmin();
    await signIn(page, admin);
    await stubUserPages(page, 45);
    await openPage(page);

    const next = page.waitForRequest(
      (request) =>
        isListQuery(request) && new URL(request.url()).searchParams.get("offset") === "20",
    );
    await page.getByRole("navigation", { name: "分頁" }).getByRole("button", { name: "2" }).click();
    await next;
    await expect(page).toHaveURL(/\?page=2$/);
    await expect(page.getByText("共 45 筆 · 第 2 / 3 頁")).toBeVisible();

    await page.reload();

    await expect(page).toHaveURL(/\?page=2$/);
    await expect(page.getByText("共 45 筆 · 第 2 / 3 頁")).toBeVisible();
  });

  test("開舊的 ?offset=20 連結顯示第 1 頁，網址沒有 offset，請求 offset=0", async ({ page }) => {
    const admin = createAdmin();
    await signIn(page, admin);
    await stubUserPages(page, 45);
    const requests: URL[] = [];
    page.on("request", (request) => {
      if (isListQuery(request)) requests.push(new URL(request.url()));
    });

    await page.goto(`${PAGE_PATH}?offset=20`);

    await expect(page.getByText("共 45 筆 · 第 1 / 3 頁")).toBeVisible();
    await expect(page).toHaveURL(pathIs(PAGE_PATH));
    expect(requests.length).toBeGreaterThan(0);
    expect(requests.every((url) => url.searchParams.get("offset") === "0")).toBe(true);
  });

  test("開超過最後一頁的 ?page=9 顯示第 1 頁，網址沒有 page", async ({ page }) => {
    const admin = createAdmin();
    await signIn(page, admin);
    await stubUserPages(page, 25);

    await page.goto(`${PAGE_PATH}?page=9`);

    await expect(page.getByText("共 25 筆 · 第 1 / 2 頁")).toBeVisible();
    await expect(page).toHaveURL(pathIs(PAGE_PATH));
    await expect(page.getByText("找不到符合條件的使用者")).toHaveCount(0);
  });

  test("[06-01-S97] 整理網址不新增瀏覽紀錄：按上一頁回到儀表板，不回到 page=9", async ({
    page,
  }) => {
    const admin = createAdmin();
    await signIn(page, admin);
    await stubUserPages(page, 25);
    await page.goto(LANDING_PATH);
    await expect(page).toHaveURL(pathIs(LANDING_PATH));

    await page.goto(`${PAGE_PATH}?page=9`);
    await expect(page.getByText("共 25 筆 · 第 1 / 2 頁")).toBeVisible();
    await expect(page).toHaveURL(pathIs(PAGE_PATH));
    await page.goBack();

    await expect(page).toHaveURL(pathIs(LANDING_PATH));
  });
});

test("使用者管理頁的頁首與分頁（1470px）", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  const admin = createAdmin();
  await signIn(page, admin);
  await openPage(page);

  await expect(page.getByRole("heading", { name: "使用者管理" })).toBeVisible();
  const tabs = page.getByRole("tablist", { name: "管理功能分頁" });
  await expect(tabs.getByRole("tab")).toHaveText(["使用者管理", "角色設定"]);
  await expect(tabs.getByRole("tab", { name: "角色設定" })).toHaveAttribute(
    "aria-selected",
    "false",
  );
  await expect(tabs.getByRole("tab", { name: "角色設定" })).toHaveAttribute(
    "href",
    "/admin/role-settings",
  );
  await expectNoSideScroll(page);
});

// error-trace-id acceptance: the trace id line inside a real error toast. jsdom
// ignores `user-select`, which the toast root sets to none, so only a browser
// can show that the id is selectable there (07-01-S77; ui-design row D).
test.describe("trace id in the error toast", () => {
  const TRACE_ID = "3f2e1d0c-aaaa-4bbb-8ccc-0123456789ab";

  /** Signs an admin in, disables a fresh member and answers the write with a 500 carrying TRACE_ID. */
  async function failDisableWithTraceId(page: Page): Promise<Locator> {
    await page.setViewportSize(DESKTOP);
    const member = createAccount({ name: freshName("追蹤碼") });
    await signIn(page, createAdmin());
    await openPage(page);
    await search(page, member.email);
    await page.route("**/account-status", async (route) => {
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({
          ...errorEnvelope("INTERNAL_ERROR", "系統發生錯誤"),
          traceId: TRACE_ID,
        }),
      });
    });
    expect((await disableUser(page, member.email)).status()).toBe(500);
    const notice = toast(page, "這次的變更沒有儲存");
    await expect(notice.getByText(`追蹤碼：${TRACE_ID}`, { exact: true })).toBeVisible();
    // An unexpected failure keeps the confirmation open (user-error-notice keepForm);
    // the user closes it before going to the toast.
    const confirm = page.getByRole("alertdialog", { name: "停用帳號" });
    await confirm.getByRole("button", { name: "取消" }).click();
    await expect(confirm).toHaveCount(0);
    await expect(notice).toBeVisible();
    return notice;
  }

  test("[07-01-S77] 剪貼簿不允許寫入 (錯誤提示內選取恰好是追蹤碼)", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: () => Promise.reject(new DOMException("denied", "NotAllowedError")),
        },
      });
    });
    const notice = await failDisableWithTraceId(page);
    const copy = notice.getByRole("button", { name: "複製追蹤碼", exact: true });

    await copy.click();

    // The selection's text, not only its range: that is what Ctrl/Cmd+C copies.
    await expect
      .poll(() => page.evaluate(() => window.getSelection()?.toString() ?? ""))
      .toBe(TRACE_ID);
    await expect(copy).toHaveText("複製");
    await expect(copy).toBeFocused();
    await expect(notice).toBeVisible();
  });

  test("錯誤提示內拖曳選取追蹤碼，提示不被滑動關掉", async ({ page }) => {
    const notice = await failDisableWithTraceId(page);
    // The id wraps inside the toast, so drag from its first line box to its last.
    const rects = await notice.locator('[data-slot="trace-id-value"]').evaluate((element) =>
      Array.from(element.getClientRects(), (rect) => ({
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
      })),
    );
    const first = rects[0];
    const last = rects[rects.length - 1];
    if (first === undefined || last === undefined) {
      throw new Error("The trace id has no line boxes");
    }

    await page.mouse.move(first.left + 1, (first.top + first.bottom) / 2);
    await page.mouse.down();
    await page.mouse.move(last.right - 1, (last.top + last.bottom) / 2, { steps: 20 });
    await page.mouse.up();

    expect(await page.evaluate(() => window.getSelection()?.toString() ?? "")).toBe(TRACE_ID);
    await expect(notice).toBeVisible();
  });
});
