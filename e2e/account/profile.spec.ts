/**
 * The profile settings page against the real backend (spec account-profile
 * 「未登入的人開個人設定頁被帶到登入頁」「偏好設定選外觀模式」「個人設定頁的語言
 * 切換」「個人設定頁在不同螢幕寬度都能完整操作」; spec account-password-change
 * 「改密碼成功後保留目前這一台」; spec login-session 「改密碼只讓其他裝置的登入
 * 狀態失效」; profile-settings task 13.1, system-design §測試).
 *
 * Every journey that signs in creates its own account with createAccount():
 * Playwright runs journeys in parallel and the others sign in with the shared
 * Seeder admin, whose password must never change here. Nothing is intercepted.
 */
import { randomBytes } from "node:crypto";

import type { Locator, Page } from "@playwright/test";

import { createAccount, type TestAccount } from "../shared/accounts.ts";
import { expect, test } from "../shared/fixtures/index.ts";

declare global {
  interface Window {
    /** Every value <html data-theme> took after a change, in order. */
    themeLog?: (string | null)[];
    /** <html data-theme> in the first animation frame. */
    themeFirstFrame?: string | null;
  }
}

const LOGIN_PATH = "/account/login";
const LANDING_PATH = "/dashboard/dashboard";
const PROFILE_PATH = "/account/profile";
const SECTION_TITLES = ["個人資料", "偏好設定", "密碼設定", "通知設定", "連結 Google 帳號"];

/** Matches a path on the base URL with no query string and no fragment. */
function pathIs(pathname: string): RegExp {
  return new RegExp(`^[^?#]*${pathname.replaceAll("/", "\\/")}$`);
}

/** Signs in on the sign-in page and waits for the landing page. */
async function signIn(page: Page, account: TestAccount): Promise<void> {
  await page.goto(LOGIN_PATH);
  await page.getByLabel("電子郵件").fill(account.email);
  await page.getByLabel("密碼", { exact: true }).fill(account.passphrase);
  await page.getByRole("button", { name: "登入", exact: true }).click();
  await expect(page).toHaveURL(pathIs(LANDING_PATH));
}

/** Opens the profile page and waits until its five sections are drawn. */
async function openProfile(page: Page): Promise<void> {
  await page.goto(PROFILE_PATH);
  await expect(page.getByRole("region", { name: "連結 Google 帳號" })).toBeVisible();
}

/** The page's sections, by title. */
function section(page: Page, name: string): Locator {
  return page.getByRole("region", { name, exact: true });
}

/** A fresh password that meets the composition rule. */
function freshPassphrase(): string {
  return `Nn9${randomBytes(9).toString("base64url")}`;
}

/**
 * The toast's visible text. The shell also mirrors it into a polite live
 * region for screen readers, so the text alone matches twice.
 */
function toast(page: Page, text: string): Locator {
  return page.getByRole("region", { name: /通知/ }).getByText(text, { exact: true });
}

/** How far the page scrolls sideways; zero or less means no horizontal scrollbar. */
async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

/** Every control inside the page body (main), in document order. */
function controls(page: Page): Locator {
  return page.getByRole("main").locator("button:visible, input:visible, [role='switch']:visible");
}

/**
 * Checks every control can be reached: a trial click fails when it is hidden
 * or covered. The current password is filled first, because 修改密碼 stays
 * disabled while it is empty.
 */
async function expectEveryControlUsable(page: Page): Promise<void> {
  await section(page, "密碼設定").getByLabel("現有密碼", { exact: true }).fill("Placeholder1");
  const all = await controls(page).all();
  expect(all.length).toBeGreaterThan(10);
  for (const control of all) {
    await control.scrollIntoViewIfNeeded();
    await control.click({ trial: true });
  }
}

test("[01-04-S02] 未登入的人被帶到登入頁", async ({ page }) => {
  await page.goto(LOGIN_PATH);
  await page.goto(PROFILE_PATH);

  await expect(page).toHaveURL(pathIs(LOGIN_PATH));
  expect(new URL(page.url()).search).toBe("");
  await expect(page.getByRole("region", { name: "個人資料" })).toHaveCount(0);
  await page.goBack();
  await expect(page).not.toHaveURL(pathIs(PROFILE_PATH));
});

test("[01-04-S37][01-05-S13][01-05-S14] 改密碼成功只踢掉其他裝置", async ({ browser }) => {
  const account = createAccount({ name: "改密碼旅程" });
  const deviceA = await browser.newContext();
  const deviceB = await browser.newContext();
  const pageA = await deviceA.newPage();
  const pageB = await deviceB.newPage();
  await signIn(pageA, account);
  await signIn(pageB, account);

  await openProfile(pageA);
  const passwords = section(pageA, "密碼設定");
  const next = freshPassphrase();
  await passwords.getByLabel("現有密碼", { exact: true }).fill(account.passphrase);
  await passwords.getByLabel("新密碼", { exact: true }).fill(next);
  await passwords.getByLabel("確認新密碼", { exact: true }).fill(next);
  await passwords.getByRole("button", { name: "修改密碼" }).click();

  await expect(toast(pageA, "密碼修改成功")).toBeVisible();
  await expect(passwords.getByLabel("新密碼", { exact: true })).toHaveValue("");
  await expect(pageA).toHaveURL(pathIs(PROFILE_PATH));
  // A keeps working: a reload reads the profile again with the same session.
  await pageA.reload();
  await expect(section(pageA, "個人資料")).toBeVisible();
  await expect(pageA).toHaveURL(pathIs(PROFILE_PATH));

  // B's next action finds its session gone and lands on the sign-in page.
  await pageB.getByRole("link", { name: "前往個人設定" }).click();
  await expect(pageB).toHaveURL(pathIs(LOGIN_PATH));
  await expect(pageB.getByRole("region", { name: "登入" })).toBeVisible();

  await deviceA.close();
  await deviceB.close();
});

test("[01-04-S47] 外觀模式重新整理後保持", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await signIn(page, createAccount());
  const [profileResponse] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.request().method() === "GET" &&
        new URL(response.url()).pathname === "/api/v1/current-profile",
    ),
    openProfile(page),
  ]);
  expect(await profileResponse.request().headerValue("accept-language")).toBe("zh-TW");
  expect(profileResponse.status()).toBe(200);
  expect(await profileResponse.headerValue("content-language")).toBe("en");
  const profileBody: unknown = await profileResponse.json();
  expect(profileBody).toMatchObject({ success: true, code: "OK", message: "Success" });

  await section(page, "偏好設定").getByRole("button", { name: "深色" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.addInitScript(() => {
    const read = () => document.documentElement.getAttribute("data-theme");
    const log: (string | null)[] = [];
    window.themeLog = log;
    new MutationObserver((records) => {
      for (const record of records) {
        if (record.target === document.documentElement) log.push(read());
      }
    }).observe(document, { attributes: true, attributeFilter: ["data-theme"], subtree: true });
    requestAnimationFrame(() => {
      window.themeFirstFrame = read();
    });
  });

  await page.reload();

  await expect(section(page, "偏好設定")).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.themeFirstFrame !== undefined)).toBe(true);
  const record = await page.evaluate(() => ({
    log: window.themeLog ?? [],
    firstFrame: window.themeFirstFrame ?? null,
  }));
  expect(record.firstFrame).toBe("dark");
  expect(record.log.every((value) => value === "dark")).toBe(true);
  await expect(section(page, "偏好設定").getByRole("button", { name: "深色" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("[02-01-S83][01-04-S55] 換頁再回來語言不變", async ({ page }) => {
  await signIn(page, createAccount());

  await page
    .getByRole("button", { name: /切換語言/ })
    .first()
    .click();
  await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
  await page.getByRole("link", { name: "Go to Profile" }).click();
  await expect(page).toHaveURL(pathIs(PROFILE_PATH));
  await expect(page.getByRole("heading", { level: 1, name: "Profile Settings" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Notification settings" })).toBeVisible();

  await page.getByRole("link", { name: "Dashboard", exact: true }).click();
  await expect(page).toHaveURL(pathIs(LANDING_PATH));
  await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
  await page.goto(PROFILE_PATH);
  await expect(page.getByRole("heading", { level: 1, name: "Profile Settings" })).toBeVisible();
});

test("[01-04-S56] 桌機能完整操作", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await signIn(page, createAccount());
  await openProfile(page);

  await expect(page.getByRole("heading", { level: 2 })).toHaveText(SECTION_TITLES);
  await expectEveryControlUsable(page);
  expect(await horizontalOverflow(page), "no horizontal scrolling").toBeLessThanOrEqual(0);
});

test("[01-04-S57] 手機單欄堆疊", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await signIn(page, createAccount());
  await openProfile(page);

  const boxes = [];
  for (const title of SECTION_TITLES) {
    const box = await section(page, title).boundingBox();
    expect(box, title).not.toBeNull();
    if (box !== null) boxes.push(box);
  }
  for (const [index, box] of boxes.entries()) {
    expect(box.x, "one column").toBeCloseTo(boxes[0]?.x ?? 0, 0);
    const before = boxes[index - 1];
    if (before !== undefined) {
      expect(box.y, "top to bottom").toBeGreaterThanOrEqual(before.y + before.height);
    }
  }
  await expectEveryControlUsable(page);
  expect(await horizontalOverflow(page), "no horizontal scrolling").toBeLessThanOrEqual(0);
});

test("[01-04-S58] 手機的提示不被截斷", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await signIn(page, createAccount());
  await openProfile(page);

  /** Fails when `locator`'s text is cut: hidden, clipped sideways, or outside the screen width. */
  async function expectWhole(locator: Locator): Promise<void> {
    await expect(locator).toBeVisible();
    const clipped = await locator.evaluate((element) => element.scrollWidth > element.clientWidth);
    expect(clipped, "text not clipped").toBe(false);
    const box = await locator.boundingBox();
    expect(box).not.toBeNull();
    if (box !== null) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(375);
    }
  }

  const passwords = section(page, "密碼設定");
  const next = freshPassphrase();
  await passwords.getByLabel("現有密碼", { exact: true }).fill("WrongPass9x");
  await passwords.getByLabel("新密碼", { exact: true }).fill(next);
  await passwords.getByLabel("確認新密碼", { exact: true }).fill(next);
  const change = passwords.getByRole("button", { name: "修改密碼" });
  await change.click();
  await expectWhole(passwords.getByRole("alert").filter({ hasText: "現有密碼錯誤" }));
  await change.click({ trial: true });

  const profile = section(page, "個人資料");
  await profile.getByLabel("聯絡方式").fill("LINE: e2e375");
  const save = profile.getByRole("button", { name: "儲存" });
  await save.click();
  await expectWhole(toast(page, "儲存成功"));
  await save.click({ trial: true });
  expect(await horizontalOverflow(page), "no horizontal scrolling").toBeLessThanOrEqual(0);
});
