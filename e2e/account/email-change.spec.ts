/**
 * Changing the Email from the profile page, against the real backend (spec
 * account-email-change, the browser journeys; spec login-session 「換 Email 驗
 * 證成功後所有裝置重新登入」; email-change task 12.1).
 *
 * Every journey creates its own account with createAccount(), so the shared
 * Seeder admin's Email and password never change. The verification link comes
 * from the mail stub, as in reset-password.spec.ts, and only its path and
 * fragment are opened, relative to baseURL. Nothing is intercepted. Running
 * without a mail service and the Redis-backed limit and cooldown are verified by
 * the backend and component tests: the e2e deployment has a fixed setup.
 */
import { randomBytes } from "node:crypto";

import type { Browser, BrowserContext, Locator, Page } from "@playwright/test";

import { createAccount, type TestAccount } from "../shared/accounts.ts";
import { expect, test, type Mailbox } from "../shared/fixtures/index.ts";
import {
  FORGOT_PAGE_PATH,
  SENT_SENTENCE,
  UNUSABLE_SENTENCE,
  forgotCard,
  linksIn,
  requestReset,
  resetLinkPathIn,
  setPasswordCard,
} from "../shared/password-reset.ts";

const LOGIN_PATH = "/account/login";
const LANDING_PATH = "/dashboard/dashboard";
const PROFILE_PATH = "/account/profile";
const VERIFY_PATH = "/account/verify-email-change";
const WRONG_SIGN_IN = "帳號或密碼錯誤，請再試一次";

/** Matches a path on the base URL with no query string and no fragment. */
function pathIs(pathname: string): RegExp {
  return new RegExp(`^[^?#]*${pathname.replaceAll("/", "\\/")}$`);
}

/** A fresh Email that no account has. */
function freshEmail(): string {
  return `changed-${randomBytes(6).toString("hex")}@example.com`;
}

/** The pending-change sentence under the Email row, for `email`. */
function pendingSentence(email: string): string {
  return `已寄送驗證信至 ${email}，請前往信箱完成驗證。驗證前登入用的仍是目前的 Email。`;
}

/** Signs in with `email` and `passphrase` on the sign-in page; does not wait for the result. */
async function submitSignIn(page: Page, email: string, passphrase: string): Promise<void> {
  await page.goto(LOGIN_PATH);
  await page.getByLabel("電子郵件").fill(email);
  await page.getByLabel("密碼", { exact: true }).fill(passphrase);
  await page.getByRole("button", { name: "登入", exact: true }).click();
}

/** Signs in and waits for the landing page. */
async function signIn(page: Page, email: string, passphrase: string): Promise<void> {
  await submitSignIn(page, email, passphrase);
  await expect(page).toHaveURL(pathIs(LANDING_PATH));
}

/** Signs in and expects to stay on the sign-in page with the generic message. */
async function expectSignInRefused(page: Page, email: string, passphrase: string): Promise<void> {
  await submitSignIn(page, email, passphrase);
  await expect(page.getByRole("alert")).toHaveText(WRONG_SIGN_IN);
  await expect(page).toHaveURL(pathIs(LOGIN_PATH));
}

/** Opens a new browser context (a separate device) with one page, signed in as `account`. */
async function signedInDevice(
  browser: Browser,
  account: TestAccount,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, account.email, account.passphrase);
  return { context, page };
}

/** Opens the profile page and waits until its sections are drawn. */
async function openProfile(page: Page): Promise<void> {
  await page.goto(PROFILE_PATH);
  await expect(page.getByRole("region", { name: "連結 Google 帳號" })).toBeVisible();
}

/** The 個人資料 section of the profile page. */
function infoSection(page: Page): Locator {
  return page.getByRole("region", { name: "個人資料", exact: true });
}

/** The 變更電子郵件 card of the input state. */
function changeCard(page: Page): Locator {
  return page.getByRole("region", { name: "變更電子郵件", exact: true });
}

/**
 * The whole 驗證信已寄送 card, button row included. Only the title and the sentences
 * sit in the card's status region; the buttons are outside it so the resend
 * countdown is not announced every second, so the card is found by its heading.
 */
function sentCard(page: Page): Locator {
  return page
    .locator("[data-slot=card]")
    .filter({ has: page.getByRole("heading", { name: "驗證信已寄送" }) });
}

/** From the profile page, opens the input state of 變更電子郵件. */
async function openChangeForm(page: Page): Promise<void> {
  await openProfile(page);
  await infoSection(page).getByRole("button", { name: "變更電子郵件" }).click();
  await expect(changeCard(page).getByLabel("新電子郵件")).toBeFocused();
}

/** Types the new Email and the current password into the input state and presses 下一步. */
async function submitNewEmail(page: Page, newEmail: string, passphrase: string): Promise<void> {
  const card = changeCard(page);
  await card.getByLabel("新電子郵件").fill(newEmail);
  await card.getByLabel("現有密碼", { exact: true }).fill(passphrase);
  await card.getByRole("button", { name: "下一步" }).click();
}

/**
 * Requests the change on the profile page, waits for the sent state, and
 * returns the mailed link's path and fragment.
 */
async function requestChange(
  page: Page,
  mailbox: Mailbox,
  account: TestAccount,
  newEmail: string,
): Promise<string> {
  await openChangeForm(page);
  await submitNewEmail(page, newEmail, account.passphrase);
  await expect(sentCard(page).getByRole("heading", { name: "驗證信已寄送" })).toBeVisible();
  await expect(sentCard(page)).toContainText(newEmail);
  return changeLinkFor(mailbox, newEmail);
}

/** Waits for the change mail to `newEmail` and returns its link's path and fragment. */
async function changeLinkFor(mailbox: Mailbox, newEmail: string): Promise<string> {
  await expect.poll(async () => (await mailbox.messagesTo(newEmail)).length).toBe(1);
  const [mail] = await mailbox.messagesTo(newEmail);
  const link = linksIn(mail?.text ?? "").find((url) => url.pathname === VERIFY_PATH);
  if (link === undefined) {
    throw new Error("The Email change mail carries no verification link.");
  }
  return `${link.pathname}${link.hash}`;
}

/** How far the page scrolls sideways; zero or less means no horizontal scrollbar. */
async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

/** Checks there is no horizontal scrollbar and every button inside `scope` can be clicked. */
async function expectUsableWithoutSideScroll(page: Page, scope: Locator): Promise<void> {
  expect(await horizontalOverflow(page), "no horizontal scrolling").toBeLessThanOrEqual(0);
  const buttons = await scope.locator("button:visible:enabled, a:visible").all();
  expect(buttons.length).toBeGreaterThan(0);
  for (const button of buttons) {
    await button.scrollIntoViewIfNeeded();
    await button.click({ trial: true });
  }
}

test("[01-04-S19][01-04-S21][01-04-S22][01-04-S117] 送出新 Email 後寄出驗證信，驗證前只有舊 Email 能登入", async ({
  page,
  browser,
  mailbox,
}) => {
  const account = createAccount({ name: "換 Email 送出" });
  const newEmail = freshEmail();
  await signIn(page, account.email, account.passphrase);

  await requestChange(page, mailbox, account, newEmail);
  const [mail] = await mailbox.messagesTo(newEmail);
  expect(mail?.to).toEqual([newEmail]);

  // A reload keeps the pending change under the Email row.
  await page.reload();
  await expect(infoSection(page).getByText(pendingSentence(newEmail))).toBeVisible();
  await expect(infoSection(page).getByRole("button", { name: /^重新寄送驗證信/ })).toBeVisible();

  // Before the link is used, the old Email signs in and the new one does not.
  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await expectSignInRefused(otherPage, newEmail, account.passphrase);
  await signIn(otherPage, account.email, account.passphrase);
  await other.close();
});

test("[01-04-S24][01-04-S76][01-04-S23][01-05-S15] 點驗證連結後兩台裝置都回登入頁，只有新 Email 能登入", async ({
  browser,
  mailbox,
}) => {
  const account = createAccount({ name: "換 Email 兩台" });
  const newEmail = freshEmail();
  const deviceA = await signedInDevice(browser, account);
  const deviceB = await signedInDevice(browser, account);

  const link = await requestChange(deviceA.page, mailbox, account, newEmail);

  // This device follows the link: straight to the sign-in page, with no message.
  await deviceA.page.goto(link);
  await expect(deviceA.page).toHaveURL(pathIs(LOGIN_PATH));
  await expect(deviceA.page.getByRole("region", { name: "登入" })).toBeVisible();
  await expect(deviceA.page.getByRole("alert")).toHaveCount(0);
  await expect(deviceA.page.getByText(UNUSABLE_SENTENCE)).toHaveCount(0);

  // The other device's next action finds its session gone.
  await deviceB.page.getByRole("link", { name: "前往個人設定" }).click();
  await expect(deviceB.page).toHaveURL(pathIs(LOGIN_PATH));
  await expect(deviceB.page.getByRole("region", { name: "登入" })).toBeVisible();

  // Only the new Email signs in now.
  await expectSignInRefused(deviceB.page, account.email, account.passphrase);
  await signIn(deviceA.page, newEmail, account.passphrase);

  await deviceA.context.close();
  await deviceB.context.close();
});

test("[01-04-S132] 另一個帳號登入的瀏覽器點連結後仍登入著", async ({ page, browser, mailbox }) => {
  const owner = createAccount({ name: "換 Email 帳號甲" });
  const bystander = createAccount({ name: "換 Email 帳號乙" });
  const newEmail = freshEmail();
  const ownerDevice = await signedInDevice(browser, owner);
  const link = await requestChange(ownerDevice.page, mailbox, owner, newEmail);

  await signIn(page, bystander.email, bystander.passphrase);
  await page.goto(link);
  // The sign-in page sends a signed-in visitor on to the landing page.
  await expect(page).toHaveURL(pathIs(LANDING_PATH));
  await openProfile(page);
  await expect(page).toHaveURL(pathIs(PROFILE_PATH));

  // Account A's Email changed and its own device, still on the profile page, was signed out.
  await ownerDevice.page.reload();
  await expect(ownerDevice.page).toHaveURL(pathIs(LOGIN_PATH));
  await signIn(ownerDevice.page, newEmail, owner.passphrase);

  await ownerDevice.context.close();
});

test("[01-04-S35] 已登入時失效連結的按鈕回個人設定", async ({ page, mailbox }) => {
  const account = createAccount({ name: "換 Email 失效已登入" });
  const newEmail = freshEmail();
  await signIn(page, account.email, account.passphrase);
  const link = await requestChange(page, mailbox, account, newEmail);
  // A second request replaces the first link.
  await sentCard(page).getByRole("button", { name: "返回個人設定" }).click();
  await expect(infoSection(page).getByText(pendingSentence(newEmail))).toBeVisible();
  await openChangeForm(page);
  const secondEmail = freshEmail();
  await submitNewEmail(page, secondEmail, account.passphrase);
  await expect(sentCard(page)).toContainText(secondEmail);

  await page.goto(link);
  const card = page.getByRole("region", { name: "變更電子郵件" });
  await expect(card.getByText(UNUSABLE_SENTENCE)).toBeVisible();
  await expect(card.getByText("連結無效")).toBeVisible();
  await card.getByRole("link", { name: "回個人設定" }).click();

  await expect(page).toHaveURL(pathIs(PROFILE_PATH));
  await expect(infoSection(page)).toBeVisible();
  await expect(infoSection(page).getByText(pendingSentence(secondEmail))).toBeVisible();
});

test("[01-04-S36] 未登入時失效連結的按鈕前往登入", async ({ page }) => {
  await page.goto(`${VERIFY_PATH}#token=${randomBytes(32).toString("base64url")}`);

  const card = page.getByRole("region", { name: "變更電子郵件" });
  await expect(card.getByText(UNUSABLE_SENTENCE)).toBeVisible();
  await expect(card.getByRole("link", { name: "回個人設定" })).toHaveCount(0);
  await card.getByRole("link", { name: "前往登入" }).click();

  await expect(page).toHaveURL(pathIs(LOGIN_PATH));
  await expect(page.getByRole("region", { name: "登入" })).toBeVisible();
});

test("[01-04-S87] 換好 Email 後先前申請的重設連結失效", async ({ page, mailbox }) => {
  const account = createAccount({ name: "換 Email 重設連結" });
  const newEmail = freshEmail();

  await page.goto(FORGOT_PAGE_PATH);
  await requestReset(page, account.email);
  await expect(forgotCard(page).getByRole("status")).toContainText(SENT_SENTENCE);
  await expect.poll(async () => (await mailbox.messagesTo(account.email)).length).toBe(1);
  const [resetMail] = await mailbox.messagesTo(account.email);
  const resetLink = resetLinkPathIn(resetMail?.text ?? "");
  if (resetLink === null) {
    throw new Error("The reset mail carries no set-password link.");
  }

  await signIn(page, account.email, account.passphrase);
  const link = await requestChange(page, mailbox, account, newEmail);
  await page.goto(link);
  await expect(page).toHaveURL(pathIs(LOGIN_PATH));

  await page.goto(resetLink);
  await expect(setPasswordCard(page).getByText(UNUSABLE_SENTENCE)).toBeVisible();
});

/**
 * Requirement 「換 Email 的畫面在窄螢幕同樣完整」 has no Scenario ID of its own.
 * The resend button waits out its sixty-second cooldown on the page's clock, so
 * no journey sleeps; the server's cooldown is not touched, nothing is sent.
 */
test("換 Email 的畫面在 390px 寬時沒有水平捲軸、按鈕可點", async ({ page, mailbox }) => {
  const account = createAccount({ name: "換 Email 手機" });
  const taken = createAccount({ name: "換 Email 已被使用" });
  const newEmail = freshEmail();
  await page.clock.install();
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, account.email, account.passphrase);

  // The input state, with the in-use error under the new Email field.
  await openChangeForm(page);
  await submitNewEmail(page, taken.email, account.passphrase);
  await expect(changeCard(page).getByText("這個電子郵件已被使用，請換一個")).toBeVisible();
  await expectUsableWithoutSideScroll(page, page.getByRole("main"));

  // The sent state, once the resend cooldown has run out on the page.
  await submitNewEmail(page, newEmail, account.passphrase);
  await expect(sentCard(page).getByRole("heading", { name: "驗證信已寄送" })).toBeVisible();
  await changeLinkFor(mailbox, newEmail);
  await page.clock.runFor(61_000);
  await expect(sentCard(page).getByRole("button", { name: "重新寄送驗證信" })).toBeEnabled();
  await expectUsableWithoutSideScroll(page, sentCard(page));

  // The pending notice under the Email row; the reread profile restarts the countdown.
  await sentCard(page).getByRole("button", { name: "返回個人設定" }).click();
  await expect(infoSection(page).getByText(pendingSentence(newEmail))).toBeVisible();
  await page.clock.runFor(61_000);
  await expect(infoSection(page).getByRole("button", { name: "重新寄送驗證信" })).toBeEnabled();
  await expectUsableWithoutSideScroll(page, infoSection(page));

  // The landing page's dead-link panel.
  await page.goto(`${VERIFY_PATH}#token=${randomBytes(32).toString("base64url")}`);
  const card = page.getByRole("region", { name: "變更電子郵件" });
  await expect(card.getByText(UNUSABLE_SENTENCE)).toBeVisible();
  await expectUsableWithoutSideScroll(page, card);
});
