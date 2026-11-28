/**
 * The forgot-password page against the real backend and the mail stub (spec
 * e2e-testing 「重設密碼旅程」; spec password-reset 「兩頁在三種螢幕寬度都能完整
 * 操作」, the request page's half; reset-password design D14). Nothing is
 * intercepted: every request reaches the real backend, and the mail comes from
 * the stub. Reopening a used link, invitee links and expired links are
 * reset-password.spec.ts.
 */
import type { Browser, Page } from "@playwright/test";

import { createAccount, sessionsOf, type TestAccount } from "../shared/accounts.ts";
import { expect, test, type Mailbox } from "../shared/fixtures/index.ts";
import {
  FORGOT_PAGE_PATH,
  RESET_PAGE_PATH,
  SENT_SENTENCE,
  forgotCard,
  forgotForm,
  newPassphrase,
  requestReset,
  resetLinkPathIn,
  setNewPassword,
  setPasswordCard,
  unknownEmail,
} from "../shared/password-reset.ts";

const LOGIN_PATH = "/account/login";
const LANDING_PATH = "/dashboard/dashboard";

/** Matches a path on the base URL with no query string and no fragment. */
function pathIs(pathname: string): RegExp {
  return new RegExp(`^[^?#]*${pathname.replaceAll("/", "\\/")}$`);
}

/** Signs in through the page with `email` and `passphrase` and waits for the landing page. */
async function signIn(page: Page, email: string, passphrase: string): Promise<void> {
  await page.goto(LOGIN_PATH);
  await page.getByLabel("電子郵件").fill(email);
  await page.getByLabel("密碼", { exact: true }).fill(passphrase);
  await page.getByRole("button", { name: "登入", exact: true }).click();
  await expect(page).toHaveURL(pathIs(LANDING_PATH));
  await expect(page.getByRole("button", { name: "登出" })).toBeVisible();
}

/** Signs `account` in on a second device (a fresh context) and returns its page. */
async function signInElsewhere(browser: Browser, account: TestAccount): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, account.email, account.passphrase);
  return page;
}

/** Requests a reset for `email` on the page and waits for the generic sentence. */
async function requestAndSeeSent(page: Page, email: string): Promise<void> {
  await page.goto(FORGOT_PAGE_PATH);
  await requestReset(page, email);
  await expect(forgotCard(page).getByRole("status")).toContainText(SENT_SENTENCE);
}

/** Waits for the newest reset mail to `email` and returns its link's path and fragment. */
async function newestResetLink(mailbox: Mailbox, email: string, count: number): Promise<string> {
  await expect.poll(async () => (await mailbox.messagesTo(email)).length).toBe(count);
  const all = await mailbox.messagesTo(email);
  const link = resetLinkPathIn(all[all.length - 1]?.text ?? "");
  if (link === null) {
    throw new Error("The reset mail carries no set-password link.");
  }
  return link;
}

// Handed over from #719: the login page's link now reaches a real page.
test("點忘記密碼前往重設", async ({ page }) => {
  await page.goto(LOGIN_PATH);
  await page
    .getByRole("region", { name: "登入" })
    .getByRole("link", { name: "忘記密碼？" })
    .click();

  await expect(page).toHaveURL(pathIs(FORGOT_PAGE_PATH));
  const form = forgotForm(page);
  await expect(form.email).toBeVisible();
  await expect(form.submit).toBeVisible();
  await expect(page).toHaveTitle("Label Suite — 忘記密碼");
});

test("從申請到用新密碼登入，舊的登入狀態全部失效", async ({ page, browser, mailbox }) => {
  const account = createAccount({ name: "重設旅程" });
  const elsewhere = await signInElsewhere(browser, account);
  const before = sessionsOf(account.email);
  expect(before, "one session on the other device").toHaveLength(1);

  await requestAndSeeSent(page, account.email);
  const link = await newestResetLink(mailbox, account.email, 1);
  expect(link, "the mail's link carries no purpose (D24)").not.toContain("purpose");

  await page.goto(link);
  await expect(page).toHaveURL(pathIs(RESET_PAGE_PATH));
  const card = setPasswordCard(page);
  await expect(card.getByRole("heading", { level: 1 })).toHaveText("重設密碼");
  const fresh = newPassphrase();
  await setNewPassword(card, fresh, "更新密碼");

  const done = card.getByRole("status");
  await expect(done).toContainText("密碼重設成功，請重新登入。");
  await expect(done).toContainText("所有裝置上的登入狀態都已失效，請用新密碼重新登入。");

  // Every session the account had before the reset has ended.
  const after = sessionsOf(account.email);
  expect(after).toHaveLength(before.length);
  for (const session of after) {
    expect(session.revokedAt, "the earlier session is revoked").not.toBeNull();
  }
  await elsewhere.goto(LANDING_PATH);
  await expect(elsewhere).toHaveURL(pathIs(LOGIN_PATH));
  await elsewhere.context().close();

  await done.getByRole("link", { name: "前往登入" }).click();
  await expect(page).toHaveURL(pathIs(LOGIN_PATH));
  await page.getByLabel("電子郵件").fill(account.email);
  await page.getByLabel("密碼", { exact: true }).fill(fresh);
  await page.getByRole("button", { name: "登入", exact: true }).click();
  await expect(page).toHaveURL(pathIs(LANDING_PATH));
});

test("沒有帳號的 Email 畫面相同且不寄信", async ({ page, mailbox }) => {
  const nobody = unknownEmail();
  await requestAndSeeSent(page, nobody);
  const unknownCard = await forgotCard(page).innerText();

  // A known account's request afterwards is the barrier: once its mail has
  // arrived, the earlier request has had every chance to send one too.
  const known = createAccount({ name: "對照帳號" });
  await requestAndSeeSent(page, known.email);
  await expect.poll(async () => (await mailbox.messagesTo(known.email)).length).toBe(1);
  expect(await forgotCard(page).innerText(), "the same screen either way").toBe(unknownCard);

  expect(await mailbox.messagesTo(nobody)).toEqual([]);
});

const VIEWPORTS = [
  { name: "desktop", width: 1280, height: 800 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "phone", width: 375, height: 667 },
] as const;

for (const viewport of VIEWPORTS) {
  test(`申請頁在三種寬度都能完整操作 (${viewport.name} ${String(viewport.width)}×${String(viewport.height)})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto(FORGOT_PAGE_PATH);
    const card = forgotCard(page);
    const form = forgotForm(page);
    await expect(form.submit).toBeVisible();

    const cardBox = await card.boundingBox();
    if (cardBox === null) {
      throw new Error("The forgot-password card has no box");
    }
    expect(cardBox.x).toBeGreaterThanOrEqual(0);
    expect(cardBox.x + cardBox.width).toBeLessThanOrEqual(viewport.width);

    const language = page.getByRole("button", { name: /ZH/ });
    await expect(language).toBeInViewport();
    await language.click({ trial: true });
    let previousBottom = -1;
    for (const control of [form.email, form.submit, form.back]) {
      await control.scrollIntoViewIfNeeded();
      await expect(control).toBeInViewport();
      const box = await control.boundingBox();
      if (box === null) {
        throw new Error("A forgot-password control has no box");
      }
      expect(box.x).toBeGreaterThanOrEqual(cardBox.x);
      expect(box.x + box.width).toBeLessThanOrEqual(cardBox.x + cardBox.width);
      expect(box.height, "not squeezed").toBeGreaterThanOrEqual(16);
      expect(box.y, "stacked without overlapping").toBeGreaterThanOrEqual(previousBottom);
      previousBottom = box.y + box.height;
      await control.click({ trial: true });
    }
    expect(await horizontalOverflow(page), "no horizontal scrolling").toBeLessThanOrEqual(0);

    await requestReset(page, unknownEmail());
    const sent = card.getByRole("status");
    await expect(sent).toContainText(SENT_SENTENCE);
    const back = sent.getByRole("link", { name: "返回登入" });
    await back.scrollIntoViewIfNeeded();
    await expect(back).toBeInViewport();
    await back.click({ trial: true });
    expect(await horizontalOverflow(page), "no horizontal scrolling").toBeLessThanOrEqual(0);
  });
}

/** How far the page scrolls sideways; zero or less means no horizontal scrollbar. */
async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}
