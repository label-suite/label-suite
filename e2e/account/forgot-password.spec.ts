/**
 * The forgot-password page against the real backend and the mail stub (spec
 * e2e-testing 「重設密碼旅程」; spec password-reset 「兩頁在三種螢幕寬度都能完整
 * 操作」, the request page's half; reset-password design D14). Nothing is
 * intercepted: every request reaches the real backend, and the mail comes from
 * the stub. Reopening a used link, invitee links and expired links are
 * reset-password.spec.ts.
 */
import type { Browser, ConsoleMessage, Page } from "@playwright/test";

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
test("[01-01-S39] 點忘記密碼前往重設", async ({ page }) => {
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

test("[01-03-S10][01-03-S38] 從申請到用新密碼登入，舊的登入狀態全部失效", async ({
  page,
  browser,
  mailbox,
}) => {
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

test("[01-03-S04] 沒有帳號的 Email 畫面相同且不寄信", async ({ page, mailbox }) => {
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
  { name: "desktop", width: 1280, height: 800, tag: "[01-03-S05]" },
  { name: "tablet", width: 768, height: 1024, tag: "[01-03-S05]" },
  { name: "phone", width: 375, height: 667, tag: "[01-03-S05]" },
] as const;

for (const viewport of VIEWPORTS) {
  test(`${viewport.tag} 申請頁在三種寬度都能完整操作 (${viewport.name} ${String(viewport.width)}×${String(viewport.height)})`, async ({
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

// ---------------------------------------------------------------------------
// Acceptance additions (reset-password acceptance): the request page's
// requests, its states, the CSRF rule for a signed-in caller and the
// byte-identical answer, against the real backend. Only the request endpoint
// is intercepted, and only to hold or fail an answer.
// ---------------------------------------------------------------------------

const REQUESTS = "/api/v1/password-reset-requests";
const CURRENT = "/api/v1/current-session";
const REFRESH = "/api/v1/session-refreshes";

/** Collects console errors and failed requests, leaving out the signed-out guard's 401s. */
function collectFaults(page: Page): string[] {
  const faults: string[] = [];
  page.on("console", (message: ConsoleMessage) => {
    if (message.type() !== "error") {
      return;
    }
    const where = message.location().url;
    if ((where.endsWith(CURRENT) || where.endsWith(REFRESH)) && message.text().includes("401")) {
      return;
    }
    faults.push(`console: ${message.text()} @ ${where}`);
  });
  page.on("requestfailed", (request) => {
    const failure = request.failure()?.errorText ?? "";
    if (request.method() === "GET" && failure.includes("ERR_ABORTED")) {
      return;
    }
    faults.push(`requestfailed: ${request.method()} ${request.url()} ${failure}`);
  });
  return faults;
}

/** Opens the request page and returns the API origin the page talks to. */
async function openAndFindApi(page: Page): Promise<string> {
  const guard = page.waitForRequest(`**${CURRENT}`);
  await page.goto(FORGOT_PAGE_PATH);
  return new URL((await guard).url()).origin;
}

test("申請頁只送一次申請、body 是去空白的 Email，沒有失敗請求與 JS 錯誤", async ({ page }) => {
  const faults = collectFaults(page);
  const bodies: (string | null)[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === REQUESTS) {
      bodies.push(request.postData());
    }
  });
  await page.goto(FORGOT_PAGE_PATH);
  const email = unknownEmail();
  await requestReset(page, `  ${email}  `);
  await expect(forgotCard(page).getByRole("status")).toContainText(SENT_SENTENCE);
  expect(bodies).toHaveLength(1);
  expect(JSON.parse(bodies[0] ?? "null")).toEqual({ email });
  expect(await forgotCard(page).innerText(), "the Email is never shown").not.toContain(email);
  expect(faults).toEqual([]);
});

test("[01-03-S17][01-03-S18] 申請頁的送出中與平台沒有回應：轉圈、整頁凍結、只送一次；503 顯示我們的句子並保留 Email", async ({
  page,
}) => {
  let calls = 0;
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(`**${REQUESTS}`, async (route) => {
    calls += 1;
    await held;
    await route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({
        success: false,
        code: "SERVICE_UNAVAILABLE",
        message: "CANARY-backend-message",
        data: null,
        errors: null,
        timestamp: new Date().toISOString(),
        traceId: "00000000-0000-4000-8000-000000000000",
      }),
    });
  });
  await page.goto(FORGOT_PAGE_PATH);
  const form = forgotForm(page);
  const email = unknownEmail();
  await form.email.fill(email);
  await form.submit.click();

  const busy = forgotCard(page).getByRole("button", { name: "載入中" });
  await expect(busy).toBeDisabled();
  await expect(form.email).toBeDisabled();
  await expect(page.getByRole("button", { name: /ZH/ })).toBeDisabled();
  await busy.click({ force: true });
  await form.back.click({ force: true });
  await expect(page).toHaveURL(pathIs(FORGOT_PAGE_PATH));

  release();
  const banner = page.getByRole("alert");
  await expect(banner).toContainText("平台暫時沒有回應，請稍後再試。");
  await expect(banner).toBeFocused();
  await expect(form.email).toHaveValue(email);
  await expect(form.submit).toBeEnabled();
  await expect(page.getByText("CANARY-backend-message")).toHaveCount(0);
  await expect(page.getByText(SENT_SENTENCE)).toHaveCount(0);
  expect(calls, "one request however often it is pressed").toBe(1);
});

test("已登入的人開申請頁被帶去儀表板 (無權限狀態)", async ({ page }) => {
  const account = createAccount({ name: "已登入申請頁" });
  await signIn(page, account.email, account.passphrase);
  await page.goto(FORGOT_PAGE_PATH);
  await expect(page).toHaveURL(pathIs(LANDING_PATH));
  await expect(forgotCard(page)).toHaveCount(0);
});

test("帶登入 cookie 送出重設申請沒有 CSRF 標頭時回 403 CSRF_FAILED 且不寄信；沒有 cookie 時照常受理", async ({
  page,
  playwright,
  mailbox,
}) => {
  const apiOrigin = await openAndFindApi(page);
  const account = createAccount({ name: "CSRF 申請" });
  await signIn(page, account.email, account.passphrase);

  const refused = await page.evaluate(
    async ({ origin, path, email }) => {
      const response = await fetch(`${origin}${path}`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      return { status: response.status, body: (await response.json()) as { code: string } };
    },
    { origin: apiOrigin, path: REQUESTS, email: account.email },
  );
  expect(refused.status).toBe(403);
  expect(refused.body.code).toBe("CSRF_FAILED");

  // Barrier: a cookie-less request for the same Email is accepted and mails once,
  // so the refused one would have mailed by now if it had gone through.
  const client = await playwright.request.newContext();
  const accepted = await client.post(`${apiOrigin}${REQUESTS}`, { data: { email: account.email } });
  expect(accepted.status()).toBe(202);
  await client.dispose();
  await expect.poll(async () => (await mailbox.messagesTo(account.email)).length).toBe(1);
});

test("申請端點對有帳號與沒有帳號的 Email 回應位元組相同，沒有 Set-Cookie 與 Location", async ({
  page,
  playwright,
}) => {
  const apiOrigin = await openAndFindApi(page);
  const known = createAccount({ name: "位元組對照" });
  const client = await playwright.request.newContext();
  const answers = [];
  for (const email of [known.email, unknownEmail()]) {
    const response = await client.post(`${apiOrigin}${REQUESTS}`, { data: { email } });
    const text = await response.text();
    const body = JSON.parse(text) as { data: unknown; timestamp: string; traceId: string };
    answers.push({
      status: response.status(),
      data: body.data,
      bytes: text.replace(body.timestamp, "T").replace(body.traceId, "X"),
      cookie: response.headers()["set-cookie"] ?? null,
      location: response.headers()["location"] ?? null,
    });
  }
  await client.dispose();
  expect(answers[0]).toEqual(answers[1]);
  expect(answers[0]).toMatchObject({ status: 202, data: {}, cookie: null, location: null });
});

// ---------------------------------------------------------------------------
// error-trace-id acceptance: the request page's error banner with a 64-character
// trace id, measured in a real browser because jsdom has no layout (design D9).
// ---------------------------------------------------------------------------

/** A trace id at the longest length the frontend accepts (`^[A-Za-z0-9-]{8,64}$`). */
const LONG_TRACE_ID = "0123456789abcdef".repeat(4);

for (const width of [390, 1470]) {
  test(`error-trace-display 長追蹤碼完整顯示且不撐破版面 (${String(width)}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route(`**${REQUESTS}`, async (route) => {
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({
          success: false,
          code: "INTERNAL_ERROR",
          message: "系統發生錯誤",
          data: null,
          timestamp: "2026-12-06T08:00:00.000Z",
          traceId: LONG_TRACE_ID,
          errors: null,
        }),
      });
    });
    await page.goto(FORGOT_PAGE_PATH);
    await requestReset(page, unknownEmail());

    const banner = page.getByRole("alert");
    const line = banner.getByText(`追蹤碼：${LONG_TRACE_ID}`, { exact: true });
    await expect(line).toBeVisible();
    expect(LONG_TRACE_ID).toHaveLength(64);
    await expect(banner).toContainText("平台暫時沒有回應，請稍後再試。");
    await expect(banner.getByRole("button", { name: "複製追蹤碼", exact: true })).toBeVisible();
    // The whole id is drawn: no ellipsis, nothing clipped inside the line.
    expect(await line.evaluate((element) => getComputedStyle(element).textOverflow)).not.toBe(
      "ellipsis",
    );
    expect(await line.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    expect(
      await banner.evaluate((element) => element.scrollWidth <= element.clientWidth),
      "the banner does not overflow",
    ).toBe(true);
    expect(await horizontalOverflow(page), "no horizontal scrolling").toBeLessThanOrEqual(0);
    for (const leaked of ["INTERNAL_ERROR", "系統發生錯誤", "2026-12-06T08:00:00.000Z", REQUESTS]) {
      await expect(page.getByText(leaked)).toHaveCount(0);
    }
  });
}
