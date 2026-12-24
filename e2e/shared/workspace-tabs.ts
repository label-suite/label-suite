/**
 * The steps the workspace-tab journeys share (workspace-tab-content design D8):
 * signing in, reading the tab strip, closing a tab, the overview menu and the
 * fixtures' sample answer field.
 */
import type { Locator, Page } from "@playwright/test";

import { createAccount, type TestAccount } from "./accounts.ts";
import { expect } from "./fixtures/index.ts";

export const LOGIN_PATH = "/account/login";
export const LANDING_PATH = "/dashboard/dashboard";
export const DESKTOP = { width: 1280, height: 800 };
/** The name of sample task T-1001. */
export const NEWS = "新聞情緒標記";

/** Matches a path on the base URL, optionally with an exact query. */
export function urlIs(pathAndQuery: string): RegExp {
  const escaped = pathAndQuery.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^[a-z]+://[^/]+${escaped}$`);
}

/** Signs `account` in through the page in Chinese and waits for the landing page. */
export async function signIn(
  page: Page,
  account: TestAccount = createAccount(),
): Promise<TestAccount> {
  await page.goto(LOGIN_PATH);
  await page.getByLabel("電子郵件").fill(account.email);
  await page.getByLabel("密碼", { exact: true }).fill(account.passphrase);
  await page.getByRole("button", { name: "登入", exact: true }).click();
  await expect(page).toHaveURL(urlIs(LANDING_PATH));
  await expect(page.getByRole("navigation", { name: "主導覽" })).toBeVisible();
  return account;
}

/** The desktop tab strip. */
export function tabBar(page: Page): Locator {
  return page.getByTestId("workspace-tab-bar");
}

/** The tab titled `title`. */
export function tab(page: Page, title: string): Locator {
  // includeHidden: a page's own modal dialog hides the strip from the accessibility tree.
  return tabBar(page).getByRole("tab", { name: title, exact: true, includeHidden: true });
}

/** The page on screen. */
export function panel(page: Page): Locator {
  return page.getByRole("tabpanel");
}

/** The page's level-one heading `name`. */
export function heading(page: Page, name: string): Locator {
  return panel(page).getByRole("heading", { level: 1, name, exact: true });
}

/** The tab titles, left to right. */
async function titles(page: Page): Promise<string[]> {
  return tabBar(page)
    .getByRole("tab")
    .evaluateAll((all) => all.map((each) => each.getAttribute("title") ?? ""));
}

/** Expects exactly the tabs `expected`, left to right. */
export async function expectTitles(page: Page, expected: string[]): Promise<void> {
  await expect.poll(() => titles(page)).toEqual(expected);
}

/** Expects the tab titled `title` to be the active one. */
export async function expectActive(page: Page, title: string): Promise<void> {
  await expect(tab(page, title)).toHaveAttribute("aria-selected", "true");
}

/**
 * Clicks a tab's close button. An inactive tab shows it only on hover or
 * focus (it keeps its width with visibility), so hover the tab first.
 */
export async function closeTab(page: Page, title: string): Promise<void> {
  await tab(page, title).hover();
  await tabBar(page)
    .getByRole("button", { name: `關閉 ${title}`, exact: true })
    .click();
}

/** Opens the overview menu. */
export async function openOverview(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: /^已開啟 \d+ 頁$/ }).click();
  const menu = page.getByTestId("workspace-tab-overview-menu");
  await expect(menu).toBeVisible();
  return menu;
}

/** Types into the sample answer field of the workspace or new-task fixture on screen. */
export async function typeDraft(page: Page, text = "x"): Promise<void> {
  await panel(page).getByLabel("示意作答欄").fill(text);
}
