/**
 * The set-password page against the real backend (spec e2e-testing 「重設密碼旅
 * 程」 Scenario 「用過的連結再開顯示失效面板」 and 「設定密碼頁以測試資料產生的連
 * 結驗證」; spec password-reset 「兩頁在三種螢幕寬度都能完整操作」, the
 * set-password page's half; reset-password design D14, clarification D24).
 *
 * A reset link comes from the mail stub; an invitee's link and expired links
 * come from shared/account_db.py, since the platform cannot issue them yet.
 * Links carry no purpose, and every state before a link is confirmed usable
 * says 重設密碼. Nothing is intercepted.
 */
import type { Locator, Page } from "@playwright/test";

import { createAccount, createExpiredLink, createInvitee } from "../shared/accounts.ts";
import { expect, test, type Mailbox } from "../shared/fixtures/index.ts";
import {
  FORGOT_PAGE_PATH,
  RESET_PAGE_PATH,
  SENT_SENTENCE,
  UNUSABLE_SENTENCE,
  forgotCard,
  newPassphrase,
  requestReset,
  resetLinkPathIn,
  setNewPassword,
  setPasswordCard,
  setPasswordFields,
} from "../shared/password-reset.ts";

const LOGIN_PATH = "/account/login";
const LANDING_PATH = "/dashboard/dashboard";
const RESET_TITLE = "Label Suite — 重設密碼";

/** Matches a path on the base URL with no query string and no fragment. */
function pathIs(pathname: string): RegExp {
  return new RegExp(`^[^?#]*${pathname.replaceAll("/", "\\/")}$`);
}

/** Requests a reset for `email` through the page and returns the mail's link path and fragment. */
async function resetLinkFor(page: Page, mailbox: Mailbox, email: string): Promise<string> {
  await page.goto(FORGOT_PAGE_PATH);
  await requestReset(page, email);
  await expect(forgotCard(page).getByRole("status")).toContainText(SENT_SENTENCE);
  await expect.poll(async () => (await mailbox.messagesTo(email)).length).toBe(1);
  const [mail] = await mailbox.messagesTo(email);
  const link = resetLinkPathIn(mail?.text ?? "");
  if (link === null) {
    throw new Error("The reset mail carries no set-password link.");
  }
  return link;
}

/** Signs in on the sign-in page with `email` and `passphrase` and waits for the landing page. */
async function signIn(page: Page, email: string, passphrase: string): Promise<void> {
  await page.getByLabel("電子郵件").fill(email);
  await page.getByLabel("密碼", { exact: true }).fill(passphrase);
  await page.getByRole("button", { name: "登入", exact: true }).click();
  await expect(page).toHaveURL(pathIs(LANDING_PATH));
}

/** Asserts the dead-link panel under the reset title, in Chinese, and returns the panel. */
async function expectDeadLink(page: Page): Promise<Locator> {
  const card = setPasswordCard(page);
  const panel = card.getByRole("alert");
  await expect(panel).toContainText(UNUSABLE_SENTENCE);
  await expect(card.getByRole("heading", { level: 1 })).toHaveText("重設密碼");
  await expect(page).toHaveTitle(RESET_TITLE);
  await expect(page.getByText("設定密碼", { exact: true })).toHaveCount(0);
  await expect(panel.getByRole("link", { name: "重新申請" })).toBeVisible();
  return panel;
}

test("用過的連結再開顯示失效面板，點重新申請前往申請頁", async ({ page, mailbox }) => {
  const account = createAccount({ name: "重用連結" });
  const link = await resetLinkFor(page, mailbox, account.email);

  await page.goto(link);
  const card = setPasswordCard(page);
  const fresh = newPassphrase();
  await setNewPassword(card, fresh, "更新密碼");
  const done = card.getByRole("status");
  await expect(done).toContainText("密碼重設成功，請重新登入。");
  await done.getByRole("link", { name: "前往登入" }).click();
  await expect(page).toHaveURL(pathIs(LOGIN_PATH));
  await signIn(page, account.email, fresh);
  await page.getByRole("banner").getByRole("button", { name: "登出" }).click();
  await expect(page).toHaveURL(pathIs(LOGIN_PATH));

  await page.goto(link);
  const panel = await expectDeadLink(page);
  await panel.getByRole("link", { name: "重新申請" }).click();
  await expect(page).toHaveURL(pathIs(FORGOT_PAGE_PATH));
});

test("受邀者用設定密碼連結設定密碼後登入", async ({ page }) => {
  const invitee = createInvitee();
  expect(invitee.linkPath, "the link carries no purpose (D24)").not.toContain("purpose");

  await page.goto(invitee.linkPath);
  await expect(page).toHaveURL(pathIs(RESET_PAGE_PATH));
  const card = setPasswordCard(page, "設定密碼");
  await expect(card.getByRole("heading", { level: 1 })).toHaveText("設定密碼");
  await expect(page).toHaveTitle("Label Suite — 設定密碼");
  const fresh = newPassphrase();
  await setNewPassword(card, fresh, "設定密碼");

  const done = card.getByRole("status");
  await expect(done).toContainText("密碼設定完成，請登入。");
  await expect(done).not.toContainText("所有裝置");
  await done.getByRole("link", { name: "前往登入" }).click();
  await expect(page).toHaveURL(pathIs(LOGIN_PATH));
  await signIn(page, invitee.email, fresh);
});

for (const purpose of ["invite", "reset"] as const) {
  test(`過期的${purpose === "invite" ? "受邀者" : "重設"}連結顯示同一個失效面板與重設密碼標題`, async ({
    page,
  }) => {
    const holder = createExpiredLink(purpose);
    await page.goto(holder.linkPath);
    await expectDeadLink(page);
  });
}

const VIEWPORTS = [
  { name: "desktop", width: 1280, height: 800 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "phone", width: 375, height: 667 },
] as const;

/** How far the page scrolls sideways; zero or less means no horizontal scrollbar. */
async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

/**
 * Asserts that every one of `controls` can be scrolled into view, sits inside
 * `card`, is not squeezed and is not covered (a trial click), and that the
 * page does not scroll sideways.
 */
async function expectOperable(page: Page, card: Locator, controls: Locator[]): Promise<void> {
  const cardBox = await card.boundingBox();
  if (cardBox === null) {
    throw new Error("The set-password card has no box");
  }
  for (const control of controls) {
    await control.scrollIntoViewIfNeeded();
    await expect(control).toBeInViewport();
    const box = await control.boundingBox();
    if (box === null) {
      throw new Error("A set-password control has no box");
    }
    expect(box.x).toBeGreaterThanOrEqual(cardBox.x);
    expect(box.x + box.width).toBeLessThanOrEqual(cardBox.x + cardBox.width);
    expect(box.height, "not squeezed").toBeGreaterThanOrEqual(16);
    await control.click({ trial: true });
  }
  expect(await horizontalOverflow(page), "no horizontal scrolling").toBeLessThanOrEqual(0);
}

/** Asserts that `text` is shown whole: its box is no narrower than its content. */
async function expectNotClipped(text: Locator): Promise<void> {
  await text.scrollIntoViewIfNeeded();
  await expect(text).toBeInViewport();
  const clipped = await text.evaluate(
    (node) => node.scrollWidth > node.clientWidth || node.scrollHeight > node.clientHeight,
  );
  expect(clipped, "the panel text wraps instead of being cut off").toBe(false);
}

for (const viewport of VIEWPORTS) {
  test(`設定密碼頁在三種寬度都能完整操作 (${viewport.name} ${String(viewport.width)}×${String(viewport.height)})`, async ({
    page,
    mailbox,
  }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    const account = createAccount({ name: "寬度旅程" });
    const link = await resetLinkFor(page, mailbox, account.email);

    // The form.
    await page.goto(link);
    const card = setPasswordCard(page);
    const fields = setPasswordFields(card);
    await expect(fields.first).toBeVisible();
    const language = page.getByRole("button", { name: /ZH/ });
    await expect(language).toBeInViewport();
    await language.click({ trial: true });
    await expectOperable(page, card, [
      fields.first,
      card.getByRole("button", { name: "顯示密碼", exact: true }),
      fields.confirm,
      card.getByRole("button", { name: "顯示確認密碼" }),
      card.getByRole("button", { name: "更新密碼", exact: true }),
      card.getByRole("link", { name: "返回登入" }),
    ]);

    // The reset success panel.
    await setNewPassword(card, newPassphrase(), "更新密碼");
    const done = card.getByRole("status");
    await expect(done).toContainText("密碼重設成功，請重新登入。");
    await expectNotClipped(done.getByText("所有裝置上的登入狀態都已失效，請用新密碼重新登入。"));
    await expectOperable(page, card, [done.getByRole("link", { name: "前往登入" })]);

    // The dead-link panel, in English. Leave the page first: opening the same
    // path with only a fragment would not load it again.
    await done.getByRole("link", { name: "前往登入" }).click();
    await expect(page).toHaveURL(pathIs(LOGIN_PATH));
    await page.goto(link);
    await expectDeadLink(page);
    await page.getByRole("button", { name: /ZH/ }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    const english = page.getByRole("region", { name: "Reset Password" });
    await expect(english.getByRole("heading", { level: 1 })).toHaveText("Reset Password");
    const panel = english.getByRole("alert");
    await expectNotClipped(
      panel.getByText("This link can no longer be used. Please request a new one."),
    );
    await expectOperable(page, english, [panel.getByRole("link", { name: "Request New Link" })]);
  });
}
