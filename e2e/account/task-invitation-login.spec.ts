/**
 * An invitee accepting a task invitation from the sign-in page, in a real
 * browser against the real backend, the Vite dev server and the mail stub
 * (task-members-settings tasks 6.6; design D9, D10, D19). The project leader
 * creates a draft task through the real createTask API and sends the
 * invitation from member management; the link is read back from the mail
 * stub. Only the already signed-in visitor's links (S171, S347 case 2) are
 * written with `addInvitation`, since no mail is needed to open them.
 *
 * No journey talks to Google: the Google round trip is stubbed the way
 * google-callback.spec.ts does it, with a real session of the invitee as the
 * completion's answer; the code the sign-in page kept for the browser tab is
 * accepted after the callback, on the way to the dashboard. Links that no
 * longer work are task-invitation-expiry.spec.ts's. Waits are web-first assertions or expect.poll.
 */
import type { Browser, BrowserContext, Page } from "@playwright/test";

import { createAccount, type TestAccount } from "../shared/accounts.ts";
import { fulfillError, okEnvelope, stubAuthOptions } from "../shared/api-stubs.ts";
import { expect, test, type Mailbox } from "../shared/fixtures/index.ts";
import {
  LANDING_PATH,
  SIGN_IN_PATH,
  pathIs,
  signIn,
  signedInDevice,
} from "../shared/fixtures/roles.ts";
import { DESKTOP } from "../shared/task-list-page.ts";
import {
  cellsOf,
  invitationPath,
  latestInvitation,
  memberRow,
  memberRows,
  openMembers,
  sendInvitation,
} from "../shared/task-members.ts";
import { SINGLE_OUTPUT, apiOrigin, createConfiguredTask } from "../shared/task-settings.ts";
import { addInvitation, type TestTask } from "../shared/tasks.ts";

const ACCEPT = "/api/v1/task-invitation-acceptances";
const SUMMARY = "/api/v1/task-role-summary";
const AUTHORIZE =
  "https://accounts.google.com/o/oauth2/v2/auth?state=s1&nonce=n1&code_challenge=c1&code_challenge_method=S256";

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});

/** A project leader signed in on `page` with a new draft task, on member management. */
async function leaderWith(page: Page): Promise<TestTask> {
  await page.setViewportSize(DESKTOP);
  await signIn(page, createAccount({ name: "邀請登入負責人" }));
  const task = await createConfiguredTask(page, SINGLE_OUTPUT);
  await openMembers(page, task);
  return task;
}

/** Sends `invitee` an invitation as 標記員 from the page and returns the mail's link. */
async function invite(page: Page, mailbox: Mailbox, invitee: TestAccount): Promise<string> {
  await sendInvitation(page, invitee.email, "標記員");
  await expect(memberRow(page, invitee.email, "標記員")).toHaveCount(1);
  return invitationPath(await latestInvitation(mailbox, invitee.email));
}

/** A fresh browser context nobody is signed in to. */
async function freshDevice(browser: Browser): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ locale: "zh-TW", viewport: DESKTOP });
  return { context, page: await context.newPage() };
}

/** Fills the sign-in page already open on `page` and presses 登入. */
async function signInHere(page: Page, who: TestAccount): Promise<void> {
  await page.getByLabel("電子郵件").fill(who.email);
  await page.getByLabel("密碼", { exact: true }).fill(who.passphrase);
  await page.getByRole("button", { name: "登入", exact: true }).click();
}

/** Reloads the leader's member list until `name` shows `status` as 標記員. */
async function expectRowStatus(page: Page, name: string, status: string): Promise<void> {
  await expect
    .poll(async () => {
      await page.reload();
      await expect(memberRows(page).first()).toBeVisible();
      const row = memberRow(page, name, "標記員");
      return (await row.count()) === 1 ? cellsOf(row).nth(4).innerText() : "";
    })
    .toBe(status);
}

/** The signed-in person's task roles, as the role summary reads them on `page`. */
async function heldRoles(page: Page): Promise<unknown> {
  const response = await page.context().request.get(`${await apiOrigin(page)}${SUMMARY}`);
  const body = (await response.json()) as { data: { heldRoles: unknown } };
  return body.data.heldRoles;
}

test("[03-03-S169] 邀請信的連結落在登入頁", async ({ page, browser, mailbox }) => {
  await leaderWith(page);
  const link = await invite(page, mailbox, createAccount({ name: "還沒註冊的受邀者" }));
  const { context, page: other } = await freshDevice(browser);

  await other.goto(link);

  await expect(other).toHaveURL(new RegExp(`^[^?#]*${SIGN_IN_PATH}\\?taskInvitation=`));
  const region = other.getByRole("region", { name: "登入", exact: true });
  await expect(region).toBeVisible();
  await expect(region.getByRole("link", { name: "前往註冊" })).toBeVisible();
  await expect(other.getByText(/邀請|invitation/i)).toHaveCount(0);
  await context.close();
});

test("[03-03-S170] 受邀者登入後成員資格變啟用", async ({ page, browser, mailbox }) => {
  await leaderWith(page);
  const invitee = createAccount({ name: "登入的受邀者" });
  const link = await invite(page, mailbox, invitee);
  const { context, page: other } = await freshDevice(browser);
  await other.goto(link);

  await signInHere(other, invitee);

  await expect(other).toHaveURL(pathIs(LANDING_PATH));
  await expect(other.getByRole("heading", { level: 1, name: "儀表板" })).toBeVisible();
  await expectRowStatus(page, invitee.name, "啟用");
  await expect(memberRows(page).filter({ hasText: "邀請中" })).toHaveCount(0);
  await context.close();
});

test("[03-03-S171] 已登入的受邀者點連結就變啟用", async ({ page, browser }) => {
  const task = await leaderWith(page);
  const invitee = createAccount({ name: "已登入的受邀者" });
  const { token } = addInvitation(task.id, invitee.email, "annotator");
  await page.reload();
  await expect(memberRow(page, invitee.email, "標記員")).toHaveCount(1);
  const { context, page: other } = await signedInDevice(browser, invitee, { viewport: DESKTOP });
  // The sign-in form asks for the sign-in options as it is drawn; it never is.
  let formDrawn = 0;
  other.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/v1/auth-options") formDrawn += 1;
  });

  await other.goto(`${SIGN_IN_PATH}?taskInvitation=${token}`);

  await expect(other).toHaveURL(pathIs(LANDING_PATH));
  await expect(other.getByRole("region", { name: "登入", exact: true })).toHaveCount(0);
  expect(formDrawn).toBe(0);
  await expectRowStatus(page, invitee.name, "啟用");
  await expect.poll(() => heldRoles(other)).toEqual(["annotator"]);
  await context.close();
});

test("[03-03-S347] 用別的 Email 登入不算接受邀請", async ({ page, browser, mailbox }) => {
  // A leader and two more devices, each signing in: more than one journey's time on a busy machine.
  test.slow();
  const task = await leaderWith(page);
  const invitee = createAccount({ name: "真正的受邀者" });
  const stranger = createAccount({ name: "拿到連結的別人" });
  const link = await invite(page, mailbox, invitee);

  // (1) The link's holder signs in on the page with another Email.
  const first = await freshDevice(browser);
  await first.page.goto(link);
  await signInHere(first.page, stranger);
  await expect(first.page).toHaveURL(pathIs(LANDING_PATH));
  expect(await heldRoles(first.page)).toEqual([]);
  await first.context.close();

  // (2) Someone already signed in with another Email opens a link.
  const second = addInvitation(task.id, `other-${invitee.id}@example.com`, "reviewer");
  const { context, page: other } = await signedInDevice(browser, stranger, { viewport: DESKTOP });
  await other.goto(`${SIGN_IN_PATH}?taskInvitation=${second.token}`);
  await expect(other).toHaveURL(pathIs(LANDING_PATH));
  expect(await heldRoles(other)).toEqual([]);
  await context.close();

  await page.reload();
  await expect(cellsOf(memberRow(page, invitee.email, "標記員")).nth(4)).toHaveText("邀請中");
  await expect(
    cellsOf(memberRow(page, `other-${invitee.id}@example.com`, "審核員")).nth(4),
  ).toHaveText("邀請中");
  await expect(memberRows(page).filter({ hasText: stranger.name })).toHaveCount(0);
});

test("Google 登入也算接受邀請 (Google stubbed; the completion answers with a real session)", async ({
  page,
  browser,
  mailbox,
  playwright,
}) => {
  await leaderWith(page);
  const invitee = createAccount({ name: "Google 受邀者" });
  const link = await invite(page, mailbox, invitee);
  const origin = await apiOrigin(page);
  const { context, page: other } = await freshDevice(browser);
  await stubAuthOptions(other, { selfRegistrationEnabled: true, googleEnabled: true });
  await other.route("**/api/v1/google-authorization", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: okEnvelope({ authorizationUrl: AUTHORIZE }),
    }),
  );
  await other.route("https://accounts.google.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: "<title>Google</title>" }),
  );
  await other.goto(link);
  await other.getByRole("button", { name: "使用 Google 帳號繼續登入" }).click();
  await expect(other).toHaveURL(/^https:\/\/accounts\.google\.com\//);

  // A real session of the invitee, opened by a separate client, is what the
  // stubbed completion hands back, as the backend's own 201 would.
  const client = await playwright.request.newContext();
  const signed = await client.post(`${origin}/api/v1/sessions`, {
    data: { email: invitee.email, password: invitee.passphrase },
  });
  expect(signed.status()).toBe(201);
  const setCookie = signed
    .headersArray()
    .filter((header) => header.name.toLowerCase() === "set-cookie")
    .map((header) => header.value)
    .join("\n");
  const body = await signed.text();
  await client.dispose();
  await other.route("**/api/v1/google-sessions", (route) =>
    route.fulfill({
      status: 201,
      contentType: "application/json",
      headers: { Location: "/api/v1/current-session", "Set-Cookie": setCookie },
      body,
    }),
  );
  const accepted = other.waitForResponse((response) => new URL(response.url()).pathname === ACCEPT);
  await other.goto("/account/google/callback?code=c1&state=s1");

  expect((await accepted).status()).toBe(200);
  await expect(other).toHaveURL(pathIs(LANDING_PATH));
  await expectRowStatus(page, invitee.name, "啟用");
  await context.close();
});

test("接受回 500 仍到儀表板", async ({ page, browser, mailbox }) => {
  await leaderWith(page);
  const invitee = createAccount({ name: "接受失敗的受邀者" });
  const link = await invite(page, mailbox, invitee);
  const { context, page: other } = await freshDevice(browser);
  let refused = 0;
  await other.route(`**${ACCEPT}`, async (route) => {
    refused += 1;
    await fulfillError(route, 500, "INTERNAL_ERROR");
  });
  await other.goto(link);

  await signInHere(other, invitee);

  await expect(other).toHaveURL(pathIs(LANDING_PATH));
  await expect(other.getByRole("heading", { level: 1, name: "儀表板" })).toBeVisible();
  expect(refused).toBeGreaterThanOrEqual(1);
  await expect(other.getByRole("alert")).toHaveCount(0);
  await page.reload();
  await expect(cellsOf(memberRow(page, invitee.email, "標記員")).nth(4)).toHaveText("邀請中");
  await context.close();
});
