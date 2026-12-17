/**
 * Signed-in browser state per role (testing-agent-rules T8; user-management
 * task 7.5). Every helper signs in through the real sign-in page, so the
 * cookies a journey holds were issued by the real authorisation path; nothing
 * here forges a cookie or skips the password check. The state lives only in
 * memory: no storageState file is written, so shared/fixtures/ stays free of
 * data files (Hard Rule 6, e2e static checks).
 *
 * - `signIn` signs a page in and waits for the landing page.
 * - `signedInDevice` opens a new browser context — a separate device with its
 *   own session — and signs it in.
 * - `roleState` signs in once and returns the context's storageState, for a
 *   journey that wants several pages sharing one session of a role.
 * - `taskRolesAnswered` waits for the sidebar's task-role summary, before a
 *   journey clicks an item that the answer decides to block or let through.
 */
import type { Browser, BrowserContext, Page, Response } from "@playwright/test";

import { expect } from "./index.ts";

/** The sign-in page and the landing page after it. */
export const SIGN_IN_PATH = "/account/login";
export const LANDING_PATH = "/dashboard/dashboard";

/** Who signs in: an Email and the password it was given. */
export interface Credentials {
  /** The Email as typed on the sign-in page. */
  email: string;
  /** The sign-in secret. */
  passphrase: string;
}

/** The storageState Playwright hands back for a context. */
export type RoleState = Awaited<ReturnType<BrowserContext["storageState"]>>;

/** Matches a path on the base URL with no query string and no fragment. */
export function pathIs(pathname: string): RegExp {
  return new RegExp(`^[^?#]*${pathname.replaceAll("/", "\\/")}$`);
}

/** Fills the sign-in page in Chinese and presses 登入; does not wait for the result. */
export async function submitSignIn(page: Page, who: Credentials): Promise<void> {
  await page.goto(SIGN_IN_PATH);
  await page.getByLabel("電子郵件").fill(who.email);
  await page.getByLabel("密碼", { exact: true }).fill(who.passphrase);
  await page.getByRole("button", { name: "登入", exact: true }).click();
}

/** Signs `page` in as `who` and waits for the landing page. */
export async function signIn(page: Page, who: Credentials): Promise<void> {
  await submitSignIn(page, who);
  await expect(page).toHaveURL(pathIs(LANDING_PATH));
}

/** The task-role summary the sidebar reads (task-members-settings design D11). */
export const TASK_ROLE_SUMMARY_PATH = "/api/v1/task-role-summary";

/**
 * Starts waiting for the next successful task-role summary on `page`. Call it
 * before signing in and await it before clicking 標記作業 or 資料集分析: the
 * sidebar blocks those clicks only on an answer, never while it is loading.
 */
export function taskRolesAnswered(page: Page): Promise<Response> {
  return page.waitForResponse(
    (response) => new URL(response.url()).pathname === TASK_ROLE_SUMMARY_PATH && response.ok(),
  );
}

/** Opens a new browser context (a separate device) signed in as `who`. */
export async function signedInDevice(
  browser: Browser,
  who: Credentials,
  options: Parameters<Browser["newContext"]>[0] = {},
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ locale: "zh-TW", ...options });
  const page = await context.newPage();
  await signIn(page, who);
  return { context, page };
}

/**
 * Signs in once as `who` and returns the storageState of that session. The
 * context used to sign in is closed; contexts made from the state share the
 * one session.
 */
export async function roleState(browser: Browser, who: Credentials): Promise<RoleState> {
  const { context } = await signedInDevice(browser, who);
  const state = await context.storageState();
  await context.close();
  return state;
}
