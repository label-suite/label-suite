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
import type { ConsoleMessage, Locator, Page, Route } from "@playwright/test";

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

test("[01-03-S10][01-03-S13][01-03-S14][01-03-S15] 用過的連結再開顯示失效面板，點重新申請前往申請頁", async ({
  page,
  mailbox,
}) => {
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

for (const { purpose, tag } of [
  { purpose: "invite", tag: "[01-03-S44]" },
  { purpose: "reset", tag: "[01-03-S37]" },
] as const) {
  test(`${tag} 過期的${purpose === "invite" ? "受邀者" : "重設"}連結顯示同一個失效面板與重設密碼標題`, async ({
    page,
  }) => {
    const holder = createExpiredLink(purpose);
    await page.goto(holder.linkPath);
    await expectDeadLink(page);
  });
}

const VIEWPORTS = [
  { name: "desktop", width: 1280, height: 800, tag: "[01-03-S06][01-03-S25]" },
  { name: "tablet", width: 768, height: 1024, tag: "[01-03-S06][01-03-S25]" },
  { name: "phone", width: 375, height: 667, tag: "[01-03-S06][01-03-S25]" },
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
  test(`${viewport.tag} 設定密碼頁在三種寬度都能完整操作 (${viewport.name} ${String(viewport.width)}×${String(viewport.height)})`, async ({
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

// ---------------------------------------------------------------------------
// Acceptance additions (reset-password acceptance): the requests the page
// sends, the four screen states, D24 and the Q10 retry state, against the real
// backend. Only the link check is intercepted, and only where a state cannot be
// reached otherwise (a held answer for loading, a 503 or a dropped connection
// for no response); every other request reaches the backend.
// ---------------------------------------------------------------------------

const CHECKS = "/api/v1/password-link-checks";
const REDEMPTIONS = "/api/v1/password-link-redemptions";
const CURRENT = "/api/v1/current-session";
const REFRESH = "/api/v1/session-refreshes";

/** One request the page sent to the API. */
interface SentRequest {
  method: string;
  path: string;
  body: string | null;
}

/** Records every request the page sends to `/api/v1/`, with its body. */
function recordRequests(page: Page): SentRequest[] {
  const sent: SentRequest[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/api/v1/")) {
      sent.push({ method: request.method(), path: url.pathname, body: request.postData() });
    }
  });
  return sent;
}

/** The recorded requests with `method` and `path`. */
function sentTo(sent: SentRequest[], method: string, path: string): SentRequest[] {
  return sent.filter((request) => request.method === method && request.path === path);
}

/**
 * Collects console errors and failed requests. The signed-out guard's 401s,
 * StrictMode's aborted GETs and the 400s of paths listed in `answering400` are
 * expected; Chrome logs every non-2xx response as a console error.
 */
function collectFaults(page: Page, answering400: string[] = []): string[] {
  const faults: string[] = [];
  page.on("console", (message: ConsoleMessage) => {
    if (message.type() !== "error") {
      return;
    }
    const where = message.location().url;
    const text = message.text();
    if ((where.endsWith(CURRENT) || where.endsWith(REFRESH)) && text.includes("401")) {
      return;
    }
    if (answering400.some((path) => where.endsWith(path)) && text.includes("400")) {
      return;
    }
    faults.push(`console: ${text} @ ${where}`);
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

/** The link value inside a link path's fragment. */
function linkValueOf(linkPath: string): string {
  const value = new URLSearchParams(linkPath.split("#")[1] ?? "").get("token");
  if (value === null || value === "") {
    throw new Error("The link path carries no link value.");
  }
  return value;
}

/** Whether `value` shows up in the address, the history entry, storage or a script-readable cookie. */
async function linkValueLeaks(page: Page, value: string): Promise<Record<string, boolean>> {
  return page.evaluate((needle) => {
    const dump = (storage: Storage) =>
      Array.from({ length: storage.length }, (_, index) => {
        const key = storage.key(index) ?? "";
        return `${key}=${storage.getItem(key) ?? ""}`;
      }).join("\n");
    return {
      href: location.href.includes(needle),
      history: JSON.stringify(history.state ?? null).includes(needle),
      localStorage: dump(localStorage).includes(needle),
      sessionStorage: dump(sessionStorage).includes(needle),
      cookie: document.cookie.includes(needle),
    };
  }, value);
}

/** A held route answer: the request waits until `release` is called. */
function holdGate(): { wait: Promise<void>; release: () => void } {
  let release = () => {};
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { wait, release };
}

/** Answers a route with a 503 envelope whose message must never reach the screen. */
async function answerUnavailable(route: Route): Promise<void> {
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
}

test("[01-03-S40] 受邀者連結：只送一次檢查與一次設定、body 合約、沒有失敗請求與 JS 錯誤、連結值不留在網址與儲存空間，用過再開顯示失效面板", async ({
  page,
}) => {
  const faults = collectFaults(page, [CHECKS]);
  const sent = recordRequests(page);
  const answers: string[] = [];
  page.on("response", async (response) => {
    const path = new URL(response.url()).pathname;
    if (path === CHECKS || path === REDEMPTIONS) {
      answers.push(await response.text().catch(() => ""));
    }
  });
  const invitee = createInvitee();
  const value = linkValueOf(invitee.linkPath);

  await page.goto(invitee.linkPath);
  const card = setPasswordCard(page, "設定密碼");
  await expect(card.getByRole("button", { name: "設定密碼", exact: true })).toBeVisible();
  await expect(card).toContainText("設定密碼以啟用你的帳號");

  const checks = sentTo(sent, "POST", CHECKS);
  expect(checks, "exactly one check").toHaveLength(1);
  expect(JSON.parse(checks[0]?.body ?? "null"), "the check sends only the link value").toEqual({
    token: value,
  });
  expect(await linkValueLeaks(page, value)).toEqual({
    href: false,
    history: false,
    localStorage: false,
    sessionStorage: false,
    cookie: false,
  });
  expect(await page.locator("body").innerText(), "no account data on the page").not.toContain(
    invitee.email,
  );

  const fresh = newPassphrase();
  await setNewPassword(card, fresh, "設定密碼");
  await expect(card.getByRole("status")).toContainText("密碼設定完成，請登入。");
  const redemptions = sentTo(sent, "POST", REDEMPTIONS);
  expect(redemptions, "exactly one set").toHaveLength(1);
  const setBody: unknown = JSON.parse(redemptions[0]?.body ?? "null");
  expect(
    Object.keys(setBody as object).sort(),
    "the set sends the link value and the password only",
  ).toEqual(["password", "token"]);
  expect((setBody as { token: string }).token).toBe(value);
  expect(sentTo(sent, "POST", CHECKS), "no second check").toHaveLength(1);

  // Both answers hold the purpose only: no account field, no link value.
  await expect.poll(() => answers.length).toBe(2);
  for (const answer of answers) {
    const body = JSON.parse(answer) as { data: Record<string, unknown> };
    expect(body.data).toEqual({ purpose: "invite" });
    expect(answer).not.toContain(invitee.email);
    expect(answer).not.toContain(value);
  }

  // Sign in: the session cookies are httpOnly except the CSRF one, and no token sits in storage.
  await card.getByRole("status").getByRole("link", { name: "前往登入" }).click();
  await signIn(page, invitee.email, fresh);
  const cookies = await page.context().cookies();
  const session = cookies.filter((cookie) => cookie.name.startsWith("__Host-ls_"));
  expect(session.map((cookie) => cookie.name).sort()).toEqual([
    "__Host-ls_at",
    "__Host-ls_csrf",
    "__Host-ls_rt",
  ]);
  for (const cookie of session) {
    expect(cookie.httpOnly, `${cookie.name} httpOnly`).toBe(cookie.name !== "__Host-ls_csrf");
  }
  const readable = await page.evaluate(() => ({
    cookie: document.cookie,
    stored: JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }),
  }));
  expect(readable.cookie).not.toContain("__Host-ls_at");
  expect(readable.cookie).not.toContain("__Host-ls_rt");
  for (const cookie of session.filter((item) => item.httpOnly)) {
    expect(readable.stored).not.toContain(cookie.value);
  }

  // 06-01 「連結使用兩次」, the use side: the used invite link shows the dead-link panel.
  await page.getByRole("banner").getByRole("button", { name: "登出" }).click();
  await expect(page).toHaveURL(pathIs(LOGIN_PATH));
  await page.goto(invitee.linkPath);
  await expectDeadLink(page);

  expect(faults).toEqual([]);
});

test("檢查中與檢查沒有回應都用重設標題，重試後受邀者連結才換成設定密碼 (D24, Q10)", async ({
  page,
}) => {
  const faults = collectFaults(page);
  const invitee = createInvitee();
  const hold = holdGate();
  const bodies: string[] = [];
  await page.route(`**${CHECKS}`, async (route) => {
    bodies.push(route.request().postData() ?? "");
    if (bodies.length === 1) {
      await hold.wait;
      await answerUnavailable(route);
      return;
    }
    await route.continue();
  });

  await page.goto(invitee.linkPath);
  const card = setPasswordCard(page);

  // Loading: the reset title in the card and the tab, a skeleton, no subtitle, no field.
  await expect(card.getByRole("status", { name: "載入中" })).toBeVisible();
  await expect(card.getByRole("heading", { level: 1 })).toHaveText("重設密碼");
  await expect(page).toHaveTitle(RESET_TITLE);
  await expect(card.getByLabel("新密碼", { exact: true })).toHaveCount(0);
  await expect(card.getByText("設定密碼以啟用你的帳號")).toHaveCount(0);

  // No response: the retry state, still the reset title, our sentence only.
  hold.release();
  const banner = card.getByRole("alert");
  await expect(banner).toContainText("平台暫時沒有回應，請稍後再試。");
  const retry = banner.getByRole("button", { name: "重試" });
  await expect(retry).toBeEnabled();
  await expect(card).toContainText("連結尚未確認");
  await expect(card.getByRole("heading", { level: 1 })).toHaveText("重設密碼");
  await expect(page).toHaveTitle(RESET_TITLE);
  await expect(page.getByText(UNUSABLE_SENTENCE)).toHaveCount(0);
  await expect(page.getByText("CANARY-backend-message")).toHaveCount(0);
  await expect(card.getByLabel("新密碼", { exact: true })).toHaveCount(0);

  // Retry reaches the real backend with the same body and answers invite.
  await retry.click();
  const invited = setPasswordCard(page, "設定密碼");
  await expect(invited.getByRole("heading", { level: 1 })).toHaveText("設定密碼");
  await expect(invited.getByRole("button", { name: "設定密碼", exact: true })).toBeVisible();
  await expect(page).toHaveTitle("Label Suite — 設定密碼");
  expect(bodies).toHaveLength(2);
  expect(bodies[1]).toBe(bodies[0]);

  // Chrome logs the stubbed 503 as a failed resource; nothing else may fail.
  expect(faults.filter((fault) => !(fault.includes(CHECKS) && fault.includes("503")))).toEqual([]);
});

test("重試仍連不上時留在重試狀態，重試鈕恢復可按、焦點在橫幅 (Q10)", async ({ page }) => {
  const holder = createExpiredLink("reset");
  let calls = 0;
  await page.route(`**${CHECKS}`, async (route) => {
    calls += 1;
    if (calls <= 2) {
      await route.abort("connectionfailed");
      return;
    }
    await route.continue();
  });

  await page.goto(holder.linkPath);
  const card = setPasswordCard(page);
  const banner = card.getByRole("alert");
  await expect(banner.getByRole("button", { name: "重試" })).toBeEnabled();
  await banner.getByRole("button", { name: "重試" }).click();
  await expect.poll(() => calls).toBe(2);
  await expect(banner.getByRole("button", { name: "重試" })).toBeEnabled();
  await expect(banner).toBeFocused();
  await expect(card).toContainText("連結尚未確認");

  // The third try reaches the backend: the expired link gets the dead-link panel.
  await banner.getByRole("button", { name: "重試" }).click();
  await expectDeadLink(page);
});

test("已登入的人點開重設連結被帶去儀表板、連結不被檢查，登出後連結仍可用 (無權限狀態)", async ({
  page,
  mailbox,
}) => {
  const account = createAccount({ name: "已登入點連結" });
  const link = await resetLinkFor(page, mailbox, account.email);
  const sent = recordRequests(page);

  await page.goto(LOGIN_PATH);
  await signIn(page, account.email, account.passphrase);
  await page.goto(link);
  await expect(page).toHaveURL(pathIs(LANDING_PATH));
  expect(sentTo(sent, "POST", CHECKS), "the link is never checked while signed in").toHaveLength(0);

  await page.getByRole("banner").getByRole("button", { name: "登出" }).click();
  await expect(page).toHaveURL(pathIs(LOGIN_PATH));
  await page.goto(link);
  const card = setPasswordCard(page);
  await expect(setPasswordFields(card).first).toBeVisible();
});

test("[01-03-S45][01-03-S46] 受邀者申請重設讓設定密碼連結作廢，用重設連結設定成功即可登入，之後設定密碼連結顯示失效面板", async ({
  page,
  mailbox,
}) => {
  const invitee = createInvitee();
  // 01-03 「受邀者從失效面板重新申請收到重設信」: same sentence, one reset mail.
  const link = await resetLinkFor(page, mailbox, invitee.email);

  await page.goto(link);
  const card = setPasswordCard(page);
  await expect(card.getByRole("heading", { level: 1 })).toHaveText("重設密碼");
  const fresh = newPassphrase();
  await setNewPassword(card, fresh, "更新密碼");
  await expect(card.getByRole("status")).toContainText("密碼重設成功，請重新登入。");
  await card.getByRole("status").getByRole("link", { name: "前往登入" }).click();
  await signIn(page, invitee.email, fresh);
  await page.getByRole("banner").getByRole("button", { name: "登出" }).click();
  await expect(page).toHaveURL(pathIs(LOGIN_PATH));

  // 06-01 「重發後開啟舊連結」, the use side: the invalidated invite link is dead.
  await page.goto(invitee.linkPath);
  await expectDeadLink(page);
});
