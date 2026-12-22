/**
 * Email invitations from member management, in a real browser against the
 * real backend, the Vite dev server and the mail stub (task-members-settings
 * tasks 6.5; design D9, D19). Every journey signs in its own project leader
 * and creates a draft task through the real createTask API; invitations are
 * sent from the page and read back from the stub (shared/task-members.ts).
 *
 * This run's backend always has a mail service, so 03-03-S348's deployment
 * without one is the real member management answer with
 * `invitationAvailable` turned false on its way to the page; the backend's own
 * refusal without a mail service is covered by the integration tests. A
 * refused send uses a recipient the stub refuses (`mail-fail-…`). Waits are
 * web-first assertions or expect.poll.
 */
import { randomBytes } from "node:crypto";

import type { Page } from "@playwright/test";

import { createAccount, type TestAccount } from "../shared/accounts.ts";
import { okEnvelope } from "../shared/api-stubs.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { LANDING_PATH, pathIs, signIn } from "../shared/fixtures/roles.ts";
import { DESKTOP, openList, toast } from "../shared/task-list-page.ts";
import {
  INVITED,
  INVITE_INVALID,
  INVITE_NOT_SENT,
  NO_MAIL,
  cellsOf,
  confirmDialog,
  inviteButton,
  inviteEntry,
  inviteError,
  inviteField,
  invitationPath,
  latestInvitation,
  memberRow,
  memberRows,
  openMembers,
  roleSelect,
  rowButton,
  search,
  searchRow,
  searchEntry,
  sendInvitation,
} from "../shared/task-members.ts";
import { SINGLE_OUTPUT, createConfiguredTask, type TaskPayload } from "../shared/task-settings.ts";
import { setTaskMember, type TestTask } from "../shared/tasks.ts";

const CANARY = "GOLD-CANARY-6610";

/** A signed-in project leader and the draft task they created. */
interface Leader {
  /** The leader's account. */
  account: TestAccount;
  /** The task. */
  task: TestTask;
}

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});

/** A random Email nobody holds yet, with `prefix` in front. */
function freshEmail(prefix = "invitee"): string {
  return `${prefix}-${randomBytes(5).toString("hex")}@example.com`;
}

/** A project leader signed in on a desktop, with a new draft task made from `payload`. */
async function leaderWith(page: Page, payload: TaskPayload = SINGLE_OUTPUT): Promise<Leader> {
  await page.setViewportSize(DESKTOP);
  const account = createAccount({ name: "邀請負責人" });
  await signIn(page, account);
  const task = await createConfiguredTask(page, payload);
  return { account, task };
}

/** Counts, from now on, the invitations `page` sends. */
function countInvites(page: Page): () => number {
  let sent = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/task-member-invitations")) {
      sent += 1;
    }
  });
  return () => sent;
}

test("[03-03-S166] Email 格式不對擋下", async ({ page, mailbox }) => {
  const { task } = await leaderWith(page);
  await openMembers(page, task);
  const sends = countInvites(page);

  await sendInvitation(page, "not-an-email@");

  await expect(inviteError(page)).toHaveText(INVITE_INVALID);
  await expect(inviteField(page)).toHaveValue("not-an-email@");
  await expect(inviteField(page)).toBeFocused();
  expect(sends()).toBe(0);
  expect(await mailbox.messagesTo("not-an-email@")).toEqual([]);
});

test("[03-03-S167] 重複邀請同角色擋下", async ({ page, mailbox }) => {
  const { task } = await leaderWith(page);
  const email = freshEmail();
  await openMembers(page, task);
  await sendInvitation(page, email, "審核員");
  await expect(toast(page).filter({ hasText: INVITED })).toHaveCount(1);
  await latestInvitation(mailbox, email);

  await sendInvitation(page, email, "審核員");

  await expect(inviteError(page)).toHaveText("這個電子郵件已經以審核員受邀或加入，不能重複邀請。");
  await expect(memberRows(page).filter({ hasText: email })).toHaveCount(1);
  expect(await mailbox.messagesTo(email)).toHaveLength(1);

  // The account that already is a reviewer here.
  const reviewer = createAccount({ name: "已是審核員的人" });
  setTaskMember(task.id, reviewer, { role: "reviewer", status: "active" });
  await sendInvitation(page, reviewer.email, "審核員");

  await expect(inviteError(page)).toHaveText("這個電子郵件已經以審核員受邀或加入，不能重複邀請。");
  await expect(inviteField(page)).toHaveValue(reviewer.email);
  expect(await mailbox.messagesTo(reviewer.email)).toEqual([]);
});

test("[03-03-S366] 沒點連結只登入不算接受邀請", async ({ page, browser, mailbox }) => {
  const { task } = await leaderWith(page);
  const invitee = createAccount({ name: "沒點連結的受邀者" });
  await openMembers(page, task);
  await sendInvitation(page, invitee.email, "標記員");
  await latestInvitation(mailbox, invitee.email);

  const context = await browser.newContext({ locale: "zh-TW", viewport: DESKTOP });
  const other = await context.newPage();
  await signIn(other, invitee);
  await openList(other);
  await expect(other.getByText(task.name)).toHaveCount(0);

  await page.reload();
  const row = memberRow(page, invitee.email, "標記員");
  await expect(cellsOf(row).nth(4)).toHaveText("邀請中");
  await expect(memberRow(page, invitee.name, "標記員")).toHaveCount(0);
  await context.close();
});

test("[03-03-S168] 邀請成功顯示邀請中", async ({ page, mailbox }) => {
  const { task } = await leaderWith(page);
  const person = createAccount({ name: "另一角色的人" });
  setTaskMember(task.id, person, { role: "annotator", status: "active" });
  await openMembers(page, task);

  await sendInvitation(page, person.email, "審核員");

  await expect(toast(page).filter({ hasText: INVITED })).toHaveCount(1);
  const invited = memberRow(page, person.email, "審核員");
  await expect(invited).toHaveCount(1);
  await expect(cellsOf(invited).nth(0)).toHaveText(person.email);
  await expect(cellsOf(invited).nth(4)).toHaveText("邀請中");
  await expect(cellsOf(memberRow(page, person.name, "標記員")).nth(4)).toHaveText("啟用");
  await expect(inviteField(page)).toHaveValue("");
  const mail = await latestInvitation(mailbox, person.email);
  expect(mail.subject).toContain(task.name);
});

test("[03-03-S348] 沒有寄信服務時停用電子郵件邀請", async ({ page }) => {
  const { task } = await leaderWith(page);
  await page.route(
    (url) => url.pathname.endsWith(`/tasks/${task.id}/task-member-overview`),
    async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as { data: Record<string, unknown> };
      await route.fulfill({
        response,
        body: okEnvelope({ ...body.data, invitationAvailable: false }),
      });
    },
  );
  const found = createAccount({ name: `沒有寄信時搜尋 ${randomBytes(3).toString("hex")}` });

  await openMembers(page, task);

  await expect(inviteField(page)).toBeDisabled();
  await expect(roleSelect(inviteEntry(page))).toBeDisabled();
  await expect(inviteButton(page)).toBeDisabled();
  await expect(page.getByTestId("member-invite-no-mail")).toHaveText(NO_MAIL);
  await expect(inviteButton(page)).toHaveAccessibleDescription(NO_MAIL);
  await search(page, found.name);
  await expect(searchRow(page, found.name)).toHaveCount(1);
  await expect(
    searchEntry(page).getByRole("button", { name: `以標記員加入${found.name}` }),
  ).toBeEnabled();
});

test("寄信服務拒收時欄下說明沒寄出，內容保留", async ({ page, mailbox }) => {
  const { task } = await leaderWith(page);
  const email = freshEmail("mail-fail");
  await openMembers(page, task);
  const before = await memberRows(page).count();

  await sendInvitation(page, email, "審核員");

  await expect(inviteError(page)).toHaveText(INVITE_NOT_SENT);
  await expect(inviteField(page)).toHaveValue(email);
  await expect(roleSelect(inviteEntry(page))).toHaveValue("reviewer");
  await expect(memberRows(page)).toHaveCount(before);
  expect(await mailbox.messagesTo(email)).toEqual([]);
});

test("移除邀請之後信裡的連結接受不了", async ({ page, browser, mailbox }) => {
  const { task } = await leaderWith(page);
  const invitee = createAccount({ name: "被撤回的受邀者" });
  await openMembers(page, task);
  await sendInvitation(page, invitee.email, "標記員");
  const link = invitationPath(await latestInvitation(mailbox, invitee.email));
  await rowButton(page, "移除", invitee.email, "標記員").click();
  await confirmDialog(page).getByRole("button", { name: "移除", exact: true }).click();
  await expect(confirmDialog(page)).toHaveCount(0);
  await expect(memberRow(page, invitee.email, "標記員")).toHaveCount(0);

  const context = await browser.newContext({ locale: "zh-TW", viewport: DESKTOP });
  const other = await context.newPage();
  await other.goto(link);
  await other.getByLabel("電子郵件").fill(invitee.email);
  await other.getByLabel("密碼", { exact: true }).fill(invitee.passphrase);
  await other.getByRole("button", { name: "登入", exact: true }).click();
  await expect(other).toHaveURL(pathIs(LANDING_PATH));

  await page.reload();
  await expect(memberRows(page).filter({ hasText: invitee.email })).toHaveCount(0);
  await expect(memberRow(page, invitee.name, "標記員")).toHaveCount(0);
  await context.close();
});

test("邀請信不含審核員說明或答案", async ({ page, mailbox }) => {
  const { task } = await leaderWith(page, {
    ...SINGLE_OUTPUT,
    reviewerGuidelineText: `${CANARY} the reviewers' reference`,
  });
  const email = freshEmail();
  await openMembers(page, task);

  await sendInvitation(page, email, "審核員");

  const mail = await latestInvitation(mailbox, email);
  const whole = JSON.stringify(mail);
  expect(whole).not.toContain(CANARY);
  expect(whole).toContain(task.name);
  expect(invitationPath(mail)).toMatch(/^\/account\/login\?taskInvitation=/);
});
