/**
 * The verification-link landing page, end to end (spec e2e-testing 「自行註冊旅
 * 程」 Scenario 「從登入頁註冊到進入儀表板」; spec 01-02 「點驗證連結後帳號才建
 * 立」「點驗證連結後直接進儀表板」). The link comes from the mail stub, and only
 * its path and fragment are opened, relative to baseURL.
 *
 * The acceptance journeys below (self-register acceptance) add a signed-in
 * device following a link, a superseded link and 「重新註冊」, and the "no
 * response" retry state. Only the dropped connection is produced with
 * page.route; the link, the account and the sessions are real.
 */
import type { Browser, Locator, Page, Request } from "@playwright/test";

import { createAccount, sessionsOf, type TestAccount } from "../shared/accounts.ts";
import { gate } from "../shared/api-stubs.ts";
import { expect, test, type Mailbox } from "../shared/fixtures/index.ts";
import {
  newRegistrant,
  registerCard,
  registerForm,
  submitRegistration,
  verificationPathIn,
  type Registrant,
} from "../shared/registration.ts";

const LOGIN_PATH = "/account/login";
const REGISTER_PATH = "/account/register";
const LANDING_PATH = "/dashboard/dashboard";
const VERIFICATIONS = "/api/v1/registration-verifications";
const CURRENT = "/api/v1/current-session";

/** Matches a path on the base URL with no query string. */
function pathIs(pathname: string): RegExp {
  return new RegExp(`^[^?#]*${pathname.replaceAll("/", "\\/")}$`);
}

test("[01-02-S18][01-02-S19][01-02-S55] 從登入頁註冊、點信裡的連結進入儀表板，再以同一組帳密登入", async ({
  page,
  mailbox,
}) => {
  const who = newRegistrant();
  await page.goto(LOGIN_PATH);
  await page.getByRole("region", { name: "登入" }).getByRole("link", { name: "前往註冊" }).click();
  await expect(page).toHaveURL(pathIs(REGISTER_PATH));
  await submitRegistration(page, who);
  await expect(registerCard(page).getByRole("heading", { level: 1 })).toHaveText("驗證信已寄出");

  await expect.poll(async () => (await mailbox.messagesTo(who.email)).length).toBe(1);
  const [mail] = await mailbox.messagesTo(who.email);
  const link = verificationPathIn(mail?.text ?? "");
  if (link === null) {
    throw new Error("The verification mail carries no link.");
  }

  await page.goto(link);
  await expect(page.getByText("帳號已建立")).toBeVisible();
  await expect(page).toHaveURL(pathIs(LANDING_PATH));
  await expect(
    page.getByRole("main").getByRole("heading", { level: 1, name: "儀表板", exact: true }),
  ).toBeVisible();

  await page.getByRole("banner").getByRole("button", { name: "登出" }).click();
  await expect(page).toHaveURL(pathIs(LOGIN_PATH));
  await page.getByLabel("電子郵件").fill(who.email);
  await page.getByLabel("密碼", { exact: true }).fill(who.passphrase);
  await page.getByRole("button", { name: "登入", exact: true }).click();
  await expect(page).toHaveURL(pathIs(LANDING_PATH));

  // The link was used once; opening it again shows the one-time-link panel.
  await page.goto(link);
  await expect(page.getByText("連結無法使用，請重新申請")).toBeVisible();
  await expect(page.getByRole("link", { name: "重新註冊" })).toHaveAttribute("href", REGISTER_PATH);
});

/** Registers `who` through the register page and returns the newest link's path. */
async function registerAndReadLink(page: Page, mailbox: Mailbox, who: Registrant): Promise<string> {
  const before = (await mailbox.messagesTo(who.email)).length;
  await page.goto(REGISTER_PATH);
  await submitRegistration(page, who);
  await expect(registerCard(page).getByRole("heading", { level: 1 })).toHaveText("驗證信已寄出");
  await expect.poll(async () => (await mailbox.messagesTo(who.email)).length).toBe(before + 1);
  const all = await mailbox.messagesTo(who.email);
  const link = verificationPathIn(all[all.length - 1]?.text ?? "");
  if (link === null) {
    throw new Error("The verification mail carries no link.");
  }
  return link;
}

/** Registers `who` in a fresh visitor context, so the page under test keeps its own cookies. */
async function registerAsVisitor(
  browser: Browser,
  mailbox: Mailbox,
  who: Registrant,
): Promise<string> {
  const context = await browser.newContext();
  try {
    return await registerAndReadLink(await context.newPage(), mailbox, who);
  } finally {
    await context.close();
  }
}

/** Signs in through the page and waits for the landing page. */
async function signIn(page: Page, account: TestAccount): Promise<void> {
  await page.goto(LOGIN_PATH);
  await page.getByLabel("電子郵件").fill(account.email);
  await page.getByLabel("密碼", { exact: true }).fill(account.passphrase);
  await page.getByRole("button", { name: "登入", exact: true }).click();
  await expect(page).toHaveURL(pathIs(LANDING_PATH));
  await expect(page.getByRole("button", { name: "登出" })).toBeVisible();
}

/** The landing page's card, in Chinese. */
function landingCard(page: Page): Locator {
  return page.getByRole("region", { name: "完成註冊" });
}

/** Counts verification POSTs the page sends from now on, finished or not. */
function countVerifications(page: Page): () => number {
  let count = 0;
  page.on("request", (request: Request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === VERIFICATIONS) {
      count += 1;
    }
  });
  return () => count;
}

/** Resolves a CSS colour expression, such as a token, to the browser's rgb() form. */
async function resolvedColour(page: Page, expression: string): Promise<string> {
  return page.evaluate((value) => {
    const probe = document.createElement("span");
    probe.style.color = value;
    document.body.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  }, expression);
}

test("[01-02-S61] 已登入者點驗證連結照常建立帳號，新帳號的登入取代原本的登入", async ({
  page,
  browser,
  mailbox,
}) => {
  const signedIn = createAccount();
  const who = newRegistrant();
  const link = await registerAsVisitor(browser, mailbox, who);
  await signIn(page, signedIn);

  const sent = page.waitForRequest(
    (request) => request.method() === "POST" && new URL(request.url()).pathname === VERIFICATIONS,
  );
  const session = page.waitForResponse(
    (response) => new URL(response.url()).pathname === CURRENT && response.status() === 200,
  );
  await page.goto(link);
  // The device's existing cookies travel with the request (credentials: include).
  expect((await (await sent).allHeaders())["cookie"] ?? "").toContain("__Host-ls_rt=");
  await expect(page).toHaveURL(pathIs(LANDING_PATH));
  const body: unknown = await (await session).json();
  expect(body).toMatchObject({ data: { user: { email: who.email, role: "user" } } });

  const previous = sessionsOf(signedIn.email);
  expect(previous).toHaveLength(1);
  expect(previous[0]?.revokedAt, "the replaced session is ended").not.toBeNull();
  expect(previous[0]?.loggedOutAt, "and not recorded as a sign-out").toBeNull();
  const created = sessionsOf(who.email);
  expect(created).toHaveLength(1);
  expect(created[0]?.revokedAt).toBeNull();

  const cookies = await page.evaluate(() => document.cookie);
  expect(cookies).not.toContain("__Host-ls_at");
  expect(cookies).not.toContain("__Host-ls_rt");
  const stored = await page.evaluate(() =>
    [...Object.entries(window.localStorage), ...Object.entries(window.sessionStorage)].join("\n"),
  );
  expect(stored).not.toMatch(/token|eyJ/i);
  // The link value left the address when it was read.
  expect(new URL(page.url()).hash).toBe("");
});

test("[01-02-S56][01-02-S59] 再送出讓先前的驗證連結作廢，從失效面板重新註冊，最新的連結仍可用", async ({
  page,
  mailbox,
}) => {
  const who = newRegistrant();
  const first = await registerAndReadLink(page, mailbox, who);
  const second = await registerAndReadLink(page, mailbox, who);
  expect(second).not.toBe(first);

  await page.goto(first);
  const card = landingCard(page);
  await expect(card.getByRole("alert")).toContainText("連結無法使用，請重新申請");
  await expect(card.getByText("連結無效")).toBeVisible();
  await card.getByRole("link", { name: "重新註冊" }).click();
  await expect(page).toHaveURL(pathIs(REGISTER_PATH));
  await expect(registerForm(page).submit).toBeVisible();

  await page.goto(second);
  await expect(page.getByText("帳號已建立")).toBeVisible();
  await expect(page).toHaveURL(pathIs(LANDING_PATH));
});

test("[01-02-S62][01-02-S63] 落地頁平台沒有回應時顯示重試狀態（artifact 樣式），點重試再檢查一次後進儀表板", async ({
  page,
  mailbox,
}, testInfo) => {
  const who = newRegistrant();
  const link = await registerAndReadLink(page, mailbox, who);
  const posts = countVerifications(page);
  const held = gate();
  let dropped = false;
  await page.route(`**${VERIFICATIONS}`, async (route) => {
    if (!dropped) {
      dropped = true;
      await held.opened;
      await route.abort("connectionfailed");
      return;
    }
    await route.continue();
  });

  await page.goto(link);
  const card = landingCard(page);
  // Checking the link: the title, no subtitle, a skeleton announced as loading.
  await expect(card.getByRole("heading", { level: 1 })).toHaveText("完成註冊");
  await expect(card.getByRole("status", { name: "載入中" })).toBeVisible();
  await expect.poll(() => new URL(page.url()).hash).toBe("");
  held.open();

  const banner = card.getByRole("alert");
  const retry = banner.getByRole("button", { name: "重試" });
  await expect(banner).toContainText("平台暫時沒有回應，請稍後再試。");
  await expect(card.getByRole("heading", { level: 1 })).toHaveText("完成註冊");
  await expect(card.getByText("連結尚未確認", { exact: true })).toBeVisible();
  await expect(retry).toBeEnabled();
  await expect(card.getByRole("link", { name: "重新註冊" })).toHaveCount(0);
  expect(posts()).toBe(1);

  // The approved artifact (ui-design §畫面狀態「沒有回應（重試）」, §元件與 design token).
  const look = await retry.evaluate((button) => {
    const style = getComputedStyle(button);
    const icon = button.querySelector("svg");
    const sentence = button.parentElement?.firstChild;
    const range = document.createRange();
    if (sentence !== null && sentence !== undefined) {
      range.selectNode(sentence);
    }
    return {
      background: style.backgroundColor,
      border: style.borderTopColor,
      colour: style.color,
      icon: icon?.getAttribute("class") ?? "",
      iconBeforeText: icon !== null && icon === button.firstElementChild,
      sentenceBottom: range.getBoundingClientRect().bottom,
      buttonTop: button.getBoundingClientRect().top,
    };
  });
  expect(look.background).toBe(await resolvedColour(page, "var(--color-white)"));
  expect(look.border).toBe(await resolvedColour(page, "var(--color-error-border)"));
  expect(look.colour).toBe(await resolvedColour(page, "var(--color-error)"));
  expect(look.icon).toContain("lucide-refresh-cw");
  expect(look.iconBeforeText).toBe(true);
  expect(look.buttonTop, "重試 sits below the sentence").toBeGreaterThanOrEqual(
    look.sentenceBottom - 1,
  );
  const bannerStyle = await banner.evaluate((element) => {
    const style = getComputedStyle(element);
    return { background: style.backgroundColor, border: style.borderTopColor };
  });
  expect(bannerStyle.background).toBe(await resolvedColour(page, "var(--color-error-bg)"));
  expect(bannerStyle.border).toBe(await resolvedColour(page, "var(--color-error-border)"));
  await card.screenshot({ path: testInfo.outputPath("verify-retry-state.png") });
  await testInfo.attach("verify-retry-state", {
    path: testInfo.outputPath("verify-retry-state.png"),
    contentType: "image/png",
  });

  await retry.click();
  await expect(page.getByText("帳號已建立")).toBeVisible();
  await expect(page).toHaveURL(pathIs(LANDING_PATH));
  expect(posts()).toBe(2);
});

test("[01-02-S67][01-02-S68] 落地頁沒有回應的文字隨語言切換，重新整理不會重試也不建立帳號", async ({
  page,
  mailbox,
}) => {
  const who = newRegistrant();
  const link = await registerAndReadLink(page, mailbox, who);
  await page.route(`**${VERIFICATIONS}`, async (route) => {
    await route.abort("connectionfailed");
  });
  await page.goto(link);
  const card = landingCard(page);
  await expect(card.getByRole("button", { name: "重試" })).toBeVisible();

  await page.getByRole("button", { name: /ZH/ }).click();
  const english = page.getByRole("region", { name: "Finish Signing Up" });
  await expect(english.getByText("Link not yet confirmed", { exact: true })).toBeVisible();
  await expect(english.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(english.getByRole("alert")).toContainText(
    "The platform is not responding. Please try again later.",
  );

  const posts = countVerifications(page);
  await page.reload();
  await expect(page.getByRole("link", { name: "Sign up again" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
  expect(posts(), "a reload sends nothing").toBe(0);

  // The link never reached the backend, so it still creates the account now.
  // A link from a mail opens as a fresh page load, not a same-page hash change.
  await page.unrouteAll({ behavior: "wait" });
  const fresh = await page.context().newPage();
  await fresh.goto(link);
  await expect(fresh.getByText("Your account is ready")).toBeVisible();
  await expect(fresh).toHaveURL(pathIs(LANDING_PATH));
});
