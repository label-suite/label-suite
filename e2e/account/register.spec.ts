/**
 * The register page against the real backend and the mail stub (spec
 * e2e-testing 「自行註冊旅程」; spec 01-02 「送出成功顯示驗證信已寄出」「已有帳
 * 號的 Email 看不出差別」). Following the link in the mail is verify-email.spec.ts.
 * The existing account's mail carries only the forgot-password link
 * (reset-password clarification D18).
 *
 * The acceptance journeys below (self-register acceptance) add the guard for
 * signed-in visitors, the closed notice, the four screen states and the three
 * widths. Only what a healthy local run cannot produce is replaced with
 * page.route: a deployment without a mail service (this run configures one),
 * a 503 or a dropped connection. Everything else goes to the real backend.
 */
import type { ConsoleMessage, Locator, Page } from "@playwright/test";

import { createAccount, type TestAccount } from "../shared/accounts.ts";
import {
  STUB_TRACE_ID,
  errorEnvelope,
  fulfillError,
  gate,
  okEnvelope,
  recordApiRequests,
  stubAuthOptions,
} from "../shared/api-stubs.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { FORGOT_PAGE_PATH, linksIn } from "../shared/password-reset.ts";
import {
  newRegistrant,
  registerCard,
  registerForm,
  sentNoticeText,
  submitRegistration,
  verificationPathIn,
} from "../shared/registration.ts";
import { readSeederAccount } from "../shared/seeder-account.ts";
import { expectSentenceWithTraceId, expectSentenceWithoutTraceId } from "../shared/trace-id.ts";

const LOGIN_PATH = "/account/login";
const REGISTER_PATH = "/account/register";
const LANDING_PATH = "/dashboard/dashboard";
const REGISTRATIONS = "/api/v1/registrations";
const AUTH_OPTIONS = "/api/v1/auth-options";
const CURRENT = "/api/v1/current-session";
const REFRESH = "/api/v1/session-refreshes";
const UNAVAILABLE = "平台暫時沒有回應，請稍後再試。";

/** Matches a path on the base URL with no query string. */
function pathIs(pathname: string): RegExp {
  return new RegExp(`^[^?#]*${pathname.replaceAll("/", "\\/")}$`);
}

test("從登入頁前往註冊，送出後看到驗證信已寄出", async ({ page, mailbox }) => {
  const who = newRegistrant();
  await page.goto(LOGIN_PATH);
  await page.getByRole("region", { name: "登入" }).getByRole("link", { name: "前往註冊" }).click();
  await expect(page).toHaveURL(pathIs(REGISTER_PATH));

  await submitRegistration(page, who);

  await expect(page).toHaveURL(pathIs(REGISTER_PATH));
  const card = registerCard(page);
  await expect(card.getByRole("heading", { level: 1 })).toHaveText("驗證信已寄出");
  await expect(page.getByRole("status")).toHaveText(sentNoticeText(who.email));
  await expect.poll(async () => (await mailbox.messagesTo(who.email)).length).toBe(1);
  const [mail] = await mailbox.messagesTo(who.email);
  expect(verificationPathIn(mail?.text ?? ""), "the mail carries a link").not.toBeNull();
});

test("[01-02-S16] 已有帳號的 Email 送出時畫面相同且信不帶連結", async ({ page, mailbox }) => {
  const existing = readSeederAccount();
  await page.goto(REGISTER_PATH);

  await submitRegistration(page, { ...newRegistrant(), email: existing.email });

  await expect(page).toHaveURL(pathIs(REGISTER_PATH));
  await expect(registerCard(page).getByRole("heading", { level: 1 })).toHaveText("驗證信已寄出");
  await expect(page.getByRole("status")).toHaveText(sentNoticeText(existing.email));
  await expect.poll(async () => (await mailbox.messagesTo(existing.email)).length).toBe(1);
  const [mail] = await mailbox.messagesTo(existing.email);
  const text = mail?.text ?? "";
  expect(text).not.toContain("/account/verify-email");
  // Its one link is the forgot-password page, with no fragment (clarification D18).
  const links = linksIn(text);
  expect(new Set(links.map((link) => link.href)).size, "exactly one distinct link").toBe(1);
  for (const link of links) {
    expect(link.pathname).toBe(FORGOT_PAGE_PATH);
    expect(link.hash).toBe("");
    expect(link.search).toBe("");
  }
});

/** Signs in through the page and waits for the landing page. */
async function signIn(page: Page, account: TestAccount): Promise<void> {
  await page.goto(LOGIN_PATH);
  await page.getByLabel("電子郵件").fill(account.email);
  await page.getByLabel("密碼", { exact: true }).fill(account.passphrase);
  await page.getByRole("button", { name: "登入", exact: true }).click();
  await expect(page).toHaveURL(pathIs(LANDING_PATH));
  await expect(page.getByRole("button", { name: "登出" })).toBeVisible();
}

/** The register card while it shows the closed notice, in Chinese. */
function closedCard(page: Page): Locator {
  return registerCard(page).filter({
    has: page.getByRole("heading", { level: 1, name: "目前不開放自行註冊" }),
  });
}

/**
 * Collects console errors and failed requests from now on. The visitor's
 * guard query and its one refresh attempt answer 401 (login-auth-guard), which
 * Chrome logs as failed resources; dev-mode
 * StrictMode aborts the first copy of each mount query (login-auth-guard
 * design D6). Both are expected and left out; anything else is collected.
 */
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

test("送出註冊只打一次端點、body 只有三欄，沒有失敗請求與 JS 錯誤，瀏覽器沒有存 token", async ({
  page,
  mailbox,
}) => {
  const who = newRegistrant();
  const faults = collectFaults(page);
  const seen = recordApiRequests(page);
  const bodies: unknown[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === REGISTRATIONS) {
      bodies.push(request.postDataJSON());
    }
  });

  await page.goto(REGISTER_PATH);
  await expect(registerForm(page).submit).toBeVisible();
  await submitRegistration(page, who);
  await expect(registerCard(page).getByRole("heading", { level: 1 })).toHaveText("驗證信已寄出");
  await expect.poll(async () => (await mailbox.messagesTo(who.email)).length).toBe(1);

  // The browser's own CORS preflights are not requests the page makes.
  const paths = seen
    .filter((request) => request.method !== "OPTIONS")
    .map((request) => `${request.method} ${request.path}`);
  expect(paths.filter((entry) => entry === `POST ${REGISTRATIONS}`)).toHaveLength(1);
  // The guard's query and its one refresh attempt (login-auth-guard), the
  // deployment's options, and the one submission: nothing else.
  expect(new Set(paths)).toEqual(
    new Set([`GET ${CURRENT}`, `POST ${REFRESH}`, `GET ${AUTH_OPTIONS}`, `POST ${REGISTRATIONS}`]),
  );
  expect(bodies).toHaveLength(1);
  expect(Object.keys(bodies[0] as object).sort()).toEqual(["email", "name", "password"]);
  const posted = seen.find((request) => request.path === REGISTRATIONS);
  expect(posted?.headers["content-type"]).toContain("application/json");

  // The four fields stay on screen, disabled, with what was typed.
  const form = registerForm(page);
  await expect(form.name).toBeDisabled();
  await expect(form.name).toHaveValue(who.name);
  await expect(form.email).toHaveValue(who.email);

  const stored = await page.evaluate(() => ({
    local: Object.entries(window.localStorage),
    session: Object.entries(window.sessionStorage),
  }));
  for (const [key, value] of [...stored.local, ...stored.session]) {
    expect(`${key}=${value}`).not.toMatch(/token|eyJ|password|passphrase/i);
    expect(value).not.toContain(who.passphrase);
  }
  expect(faults).toEqual([]);
});

test("已登入的人開註冊頁直接進儀表板", async ({ page }) => {
  await signIn(page, createAccount());
  await page.goto(REGISTER_PATH);
  await expect(page).toHaveURL(pathIs(LANDING_PATH));
  await expect(
    page.getByRole("main").getByRole("heading", { level: 1, name: "儀表板", exact: true }),
  ).toBeVisible();
  await expect(registerCard(page)).toHaveCount(0);
});

test("[01-02-S39] 沒有設定寄信服務時已登入者開註冊頁前往儀表板", async ({ page }) => {
  await stubAuthOptions(page, { selfRegistrationEnabled: false, googleEnabled: true });
  await signIn(page, createAccount());
  await page.goto(REGISTER_PATH);
  await expect(page).toHaveURL(pathIs(LANDING_PATH));
  await expect(closedCard(page)).toHaveCount(0);
  await expect(registerCard(page)).toHaveCount(0);
});

test("[01-02-S34][01-02-S35][01-02-S36] 沒有設定寄信服務時註冊頁顯示說明卡、沒有表單，點回到登入前往登入頁", async ({
  page,
}) => {
  await stubAuthOptions(page, { selfRegistrationEnabled: false, googleEnabled: true });
  await page.goto(REGISTER_PATH);

  const card = closedCard(page);
  await expect(card.getByRole("heading", { level: 1 })).toHaveText("目前不開放自行註冊");
  await expect(
    card.getByText("這個 Label Suite 還沒有設定寄信服務，無法寄出驗證信，所以暫停自行註冊。"),
  ).toBeVisible();
  await expect(card.getByText("需要帳號的話，請聯絡系統管理員為你建立帳號。")).toBeVisible();
  for (const label of ["姓名", "電子郵件", "密碼", "確認密碼"]) {
    await expect(page.getByLabel(label, { exact: true })).toHaveCount(0);
  }
  await expect(page.getByRole("button", { name: "建立帳號" })).toHaveCount(0);

  await card.getByRole("link", { name: "回到登入" }).click();
  await expect(page).toHaveURL(pathIs(LOGIN_PATH));
  await expect(page.getByRole("region", { name: "登入" })).toBeVisible();
});

test("[01-02-S42] 讀取設定中只顯示骨架，讀不到寄信設定時先顯示表單", async ({ page }) => {
  const held = gate();
  await page.route(`**${AUTH_OPTIONS}`, async (route) => {
    await held.opened;
    await fulfillError(route, 503, "SERVICE_UNAVAILABLE");
  });
  await page.goto(REGISTER_PATH);

  await expect(page.getByRole("status", { name: "載入中" })).toBeVisible();
  await expect(registerForm(page).submit).toHaveCount(0);
  held.open();

  const form = registerForm(page);
  await expect(form.submit).toBeVisible();
  for (const field of [form.name, form.email, form.secret, form.confirm]) {
    await expect(field).toBeVisible();
  }
  await expect(closedCard(page)).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("讀不到寄信設定而部署沒有寄信服務時送出被拒，卡片換成說明卡", async ({ page }) => {
  // Chosen by phase, not by request order: StrictMode's aborted first copy of
  // the mount query may reach the stub before the live one.
  let submitted = false;
  await page.route(`**${AUTH_OPTIONS}`, async (route) => {
    if (!submitted) {
      await fulfillError(route, 503, "SERVICE_UNAVAILABLE");
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: okEnvelope({ selfRegistrationEnabled: false, googleEnabled: true }),
    });
  });
  await page.route(`**${REGISTRATIONS}`, async (route) => {
    submitted = true;
    await route.fulfill({
      status: 409,
      contentType: "application/json",
      body: errorEnvelope("ACCOUNT_REGISTRATION_UNAVAILABLE", "目前不開放自行註冊"),
    });
  });
  await page.goto(REGISTER_PATH);
  await expect(registerForm(page).submit).toBeVisible();

  await submitRegistration(page, newRegistrant());

  await expect(closedCard(page).getByRole("heading", { level: 1 })).toHaveText(
    "目前不開放自行註冊",
  );
  await expect(page.getByRole("button", { name: "建立帳號" })).toHaveCount(0);
  await expect(page.getByText("驗證信已寄出")).toHaveCount(0);
});

for (const fault of [
  {
    name: "送出後平台沒有回應保留已填 (connection dropped)",
    status: 0,
    tag: "[01-02-S14][01-02-S32]",
  },
  {
    name: "無法受理寄信時顯示平台沒有回應 (503 queue unavailable)",
    status: 503,
    tag: "[01-02-S50]",
  },
]) {
  test(`${fault.tag} ${fault.name}`, async ({ page, mailbox }) => {
    const who = newRegistrant();
    await page.route(`**${REGISTRATIONS}`, async (route) => {
      if (fault.status === 0) {
        await route.abort("connectionfailed");
        return;
      }
      await fulfillError(route, fault.status, "ACCOUNT_REGISTRATION_QUEUE_UNAVAILABLE");
    });
    await page.goto(REGISTER_PATH);

    await submitRegistration(page, who);

    if (fault.status === 0) {
      // Nothing came back, so there is no trace id line (07-01-S75).
      await expectSentenceWithoutTraceId(page.getByRole("alert"), UNAVAILABLE);
    } else {
      // The 503 envelope carries a trace id: the line sits under the sentence (07-01-S78).
      await expectSentenceWithTraceId(page.getByRole("alert"), UNAVAILABLE, STUB_TRACE_ID);
    }
    const form = registerForm(page);
    await expect(form.name).toHaveValue(who.name);
    await expect(form.email).toHaveValue(who.email);
    await expect(form.secret).toHaveValue(who.passphrase);
    await expect(form.confirm).toHaveValue(who.passphrase);
    await expect(form.submit).toBeEnabled();
    await expect(registerCard(page).getByRole("heading", { level: 1 })).toHaveText("建立帳號");
    expect(await mailbox.messagesTo(who.email)).toEqual([]);
  });
}

const VIEWPORTS = [
  { name: "desktop", width: 1280, height: 800, tag: "[01-02-S11][01-02-S69]" },
  { name: "tablet", width: 768, height: 1024, tag: "[01-02-S11][01-02-S70]" },
  { name: "phone", width: 375, height: 667, tag: "[01-02-S11][01-02-S71]" },
] as const;

for (const viewport of VIEWPORTS) {
  test(`${viewport.tag} 註冊頁在三種寬度都能完整操作 (${viewport.name} ${String(viewport.width)}×${String(viewport.height)})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto(REGISTER_PATH);
    const card = registerCard(page);
    const form = registerForm(page);
    await expect(form.submit).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, "no horizontal scrolling").toBeLessThanOrEqual(0);
    const cardBox = await card.boundingBox();
    if (cardBox === null) {
      throw new Error("The register card has no box");
    }
    expect(cardBox.x).toBeGreaterThanOrEqual(0);
    expect(cardBox.x + cardBox.width).toBeLessThanOrEqual(viewport.width);

    const language = page.getByRole("button", { name: /ZH/ });
    await expect(language).toBeInViewport();
    await language.click({ trial: true });
    const controls = [
      form.name,
      form.email,
      form.secret,
      card.getByRole("button", { name: "顯示密碼", exact: true }),
      form.confirm,
      card.getByRole("button", { name: "顯示確認密碼" }),
      form.submit,
      card.getByRole("link", { name: "返回登入" }),
    ];
    for (const control of controls) {
      // On a phone the card is taller than the window: scroll it into view first.
      await control.scrollIntoViewIfNeeded();
      await expect(control).toBeInViewport();
      const box = await control.boundingBox();
      if (box === null) {
        throw new Error("A register control has no box");
      }
      expect(box.x).toBeGreaterThanOrEqual(cardBox.x);
      expect(box.x + box.width).toBeLessThanOrEqual(cardBox.x + cardBox.width);
      expect(box.height, "not squeezed").toBeGreaterThanOrEqual(16);
      // A trial click checks that it is enabled and not covered, without clicking.
      await control.click({ trial: true });
    }
    await expect(card.getByText("至少 8 個字元，含大寫英文、小寫英文與數字")).toBeVisible();
  });
}
