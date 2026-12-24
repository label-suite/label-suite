/**
 * Email invitations from member management, sent and sent again, in a real browser against the
 * real backend, the Vite dev server and the mail stub (task-members-settings
 * tasks 6.5; design D9, D19). Every journey signs in its own project leader
 * and creates a draft task through the real createTask API; invitations are
 * sent from the page and read back from the stub (shared/task-members.ts).
 *
 * This run's backend always has a mail service, so 03-03-S348's deployment
 * without one is the real member management answer with
 * `invitationAvailable` turned false on its way to the page; the backend's own
 * refusal without a mail service is covered by the integration tests. A
 * refused send uses a recipient the stub refuses (`mail-fail-…`). An invitation
 * sent some days ago is written with `addInvitation`; the mail of 「重寄邀請」 is
 * always the real one (invitation-expiry task 7.2). Waits are
 * web-first assertions or expect.poll.
 */
import { randomBytes } from "node:crypto";

import type { Browser, Page } from "@playwright/test";

import { createAccount, type TestAccount } from "../shared/accounts.ts";
import { okEnvelope } from "../shared/api-stubs.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { LANDING_PATH, SIGN_IN_PATH, pathIs, signIn } from "../shared/fixtures/roles.ts";
import { switchLanguage } from "../shared/prototype-look.ts";
import { DESKTOP, openList, toast } from "../shared/task-list-page.ts";
import {
  INVITATION_WORDS,
  INVITED,
  INVITE_INVALID,
  INVITE_NOT_SENT,
  LANGUAGES,
  MAIL_LIMIT,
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
  nthInvitation,
  openMembers,
  resendButton,
  roleSelect,
  rowButton,
  rowsNamed,
  search,
  searchRow,
  searchEntry,
  sendInvitation,
} from "../shared/task-members.ts";
import { SINGLE_OUTPUT, createConfiguredTask, type TaskPayload } from "../shared/task-settings.ts";
import { addInvitation, setTaskMember, type TestTask } from "../shared/tasks.ts";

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

/** Counts, from now on, the invitations `page` sends again. */
function countResends(page: Page): () => number {
  let sent = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/task-member-invitation-mails")) sent += 1;
  });
  return () => sent;
}

/** `invitee` opens the link with `token` on a device of their own and signs in; they join. */
async function acceptWith(browser: Browser, invitee: TestAccount, token: string): Promise<void> {
  const context = await browser.newContext({ locale: "zh-TW", viewport: DESKTOP });
  const other = await context.newPage();
  await other.goto(`${SIGN_IN_PATH}?taskInvitation=${token}`);
  await other.getByLabel("電子郵件").fill(invitee.email);
  await other.getByLabel("密碼", { exact: true }).fill(invitee.passphrase);
  await other.getByRole("button", { name: "登入", exact: true }).click();
  await expect(other.getByRole("heading", { level: 1, name: "儀表板" })).toBeVisible();
  await context.close();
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

  // An expired invitation still counts: it is resent, not sent a second time.
  const expired = freshEmail("expired");
  addInvitation(task.id, expired, "reviewer", 8);
  await page.reload();
  await expect(cellsOf(memberRow(page, expired, "審核員")).nth(4)).toHaveText("邀請已過期");
  await sendInvitation(page, expired, "審核員");

  await expect(inviteError(page)).toHaveText("這個電子郵件已經以審核員受邀或加入，不能重複邀請。");
  await expect(memberRows(page).filter({ hasText: expired })).toHaveCount(1);
  expect(await mailbox.messagesTo(expired)).toEqual([]);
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
  const name = "陳艾美";
  const stranger = freshEmail("amy");
  const known = createAccount({ name });
  /** Every answer about this task that reached the page. */
  const answers: Promise<string>[] = [];
  page.on("response", (response) => {
    if (!new URL(response.url()).pathname.startsWith(`/api/v1/tasks/${task.id}/`)) return;
    answers.push(response.text().catch(() => ""));
  });
  await openMembers(page, task);

  /** Invites `email` as 標記員 and returns its row as the platform answered it. */
  const invite = async (email: string) => {
    const answered = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        response.url().endsWith("/task-member-invitations"),
    );
    await sendInvitation(page, email);
    const body = (await (await answered).json()) as { data: Record<string, unknown> };
    const row = memberRow(page, email, "標記員");
    await expect(row).toHaveCount(1);
    await expect(cellsOf(row).nth(0)).toHaveText(email);
    await expect(cellsOf(row).nth(4)).toHaveText("邀請中");
    await expect(inviteField(page)).toHaveValue("");
    const mail = await nthInvitation(mailbox, email, 1);
    expect(mail.subject).toContain(task.name);
    return { data: body.data, text: await cellsOf(row).allTextContents() };
  };

  // (1) Nobody's Email and (2) an account's Email: the same row, on screen and as received.
  const nobody = await invite(stranger);
  await expect(toast(page).filter({ hasText: INVITED })).toHaveCount(1);
  const somebody = await invite(known.email);
  /** What must not differ, with the row's own Email, id and time taken out. */
  const shape = ({ data, text }: typeof nobody, email: string) => ({
    data: { ...data, id: null, email: data.email === email, joinedAt: null },
    text: text.filter((_, column) => column !== 5).map((cell) => cell.replaceAll(email, "")),
  });
  expect(shape(somebody, known.email)).toEqual(shape(nobody, stranger));
  await page.reload();
  await expect(memberRow(page, known.email, "標記員")).toHaveCount(1);
  await expect(page.getByText(name)).toHaveCount(0);
  const received = (await Promise.all(answers)).join("\n");
  expect(received).toContain(known.email);
  expect(received).not.toContain(name);

  // (3) An account that already reviews in this task: its own row stays as it was.
  const reviewer = createAccount({ name });
  setTaskMember(task.id, reviewer, { role: "reviewer", status: "active" });
  await page.reload();
  const reviews = memberRow(page, name, "審核員");
  await expect(cellsOf(reviews).nth(1)).toHaveText(reviewer.email);
  const before = await cellsOf(reviews).allTextContents();
  await invite(reviewer.email);
  await expect(reviews).toHaveCount(1);
  expect(await cellsOf(reviews).allTextContents()).toEqual(before);
});

for (const language of LANGUAGES) {
  test(`[03-03-S348] 沒有寄信服務時停用電子郵件邀請 (${language})`, async ({ page }) => {
    const { task } = await leaderWith(page);
    const invited = freshEmail();
    addInvitation(task.id, invited, "annotator");
    const resends = countResends(page);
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

    if (language === "en") await switchLanguage(page, "en");
    const words = INVITATION_WORDS[language];
    const row = rowsNamed(page, invited, language);
    const resend = resendButton(row, language);
    await expect(resend).toHaveAttribute("aria-disabled", "true");
    await expect(row.getByTestId("member-resend-no-mail")).toHaveText(words.noMail);
    await expect(resend).toHaveAccessibleDescription(words.noMail);
    await resend.click({ force: true });
    await row.getByRole("button", { name: words.remove }).click();
    await expect(confirmDialog(page)).toBeVisible();
    expect(resends()).toBe(0);
  });
}

for (const language of LANGUAGES) {
  const words = INVITATION_WORDS[language];

  test(`[03-03-S401] 重寄邀請寄出新的信 (${language})`, async ({ page, mailbox }) => {
    const { task } = await leaderWith(page);
    const email = freshEmail();
    const { token } = addInvitation(task.id, email, "annotator", 3);
    await openMembers(page, task);
    if (language === "en") await switchLanguage(page, "en");
    const row = rowsNamed(page, email, language);
    await expect(cellsOf(row).nth(4)).toHaveText(words.invited);
    const joinedAt = await cellsOf(row).nth(5).innerText();

    await resendButton(row, language).click();

    await expect(confirmDialog(page)).toHaveCount(0);
    await expect(toast(page)).toContainText(words.resent);
    const mail = await nthInvitation(mailbox, email, 1);
    for (const sentence of MAIL_LIMIT) expect(mail.text).toContain(sentence);
    expect(invitationPath(mail)).not.toContain(token);
    await page.reload();
    await expect(row).toHaveCount(1);
    await expect(cellsOf(row).nth(4)).toHaveText(words.invited);
    await expect(cellsOf(row).nth(5)).toHaveText(joinedAt);
  });

  test(`[03-03-S407] 重寄沒有寄出時邀請不變 (${language})`, async ({ page, mailbox }) => {
    const { task } = await leaderWith(page);
    const email = freshEmail("mail-fail");
    addInvitation(task.id, email, "annotator", 3);
    await openMembers(page, task);
    if (language === "en") await switchLanguage(page, "en");
    const row = rowsNamed(page, email, language);

    await resendButton(row, language).click();

    await expect(toast(page)).toContainText(words.notSent);
    await expect(cellsOf(row).nth(4)).toHaveText(words.invited);
    await page.reload();
    await expect(cellsOf(row).nth(4)).toHaveText(words.invited);
    expect(await mailbox.messagesTo(email)).toEqual([]);
  });

  test(`[03-03-S408] 重寄時對方已經接受 (${language})`, async ({ page, browser, mailbox }) => {
    const { task } = await leaderWith(page);
    const invitee = createAccount({ name: "已經接受的受邀者" });
    const { token } = addInvitation(task.id, invitee.email, "annotator", 1);
    await openMembers(page, task);
    if (language === "en") await switchLanguage(page, "en");
    const row = rowsNamed(page, invitee.email, language);
    await expect(cellsOf(row).nth(4)).toHaveText(words.invited);
    await acceptWith(browser, invitee, token);

    await resendButton(row, language).click();

    await expect(toast(page)).toContainText(words.changed);
    await expect(cellsOf(rowsNamed(page, invitee.name, language)).nth(4)).toHaveText(words.active);
    await expect(resendButton(row, language)).toHaveCount(0);
    expect(await mailbox.messagesTo(invitee.email)).toEqual([]);
  });
}

test("[03-03-S407] 重寄沒有寄出時邀請不變 (the first mail still works)", async ({
  page,
  browser,
}) => {
  const { task } = await leaderWith(page);
  const invitee = createAccount({ name: "只有第一封信的人", emailPrefix: "mail-fail-" });
  const { token } = addInvitation(task.id, invitee.email, "annotator", 3);
  await openMembers(page, task);
  await resendButton(rowsNamed(page, invitee.email, "zh-TW"), "zh-TW").click();
  await expect(toast(page)).toContainText(INVITATION_WORDS["zh-TW"].notSent);

  await acceptWith(browser, invitee, token);

  await page.reload();
  await expect(cellsOf(memberRow(page, invitee.name, "標記員")).nth(4)).toHaveText("啟用");
  await expect(memberRows(page).filter({ hasText: invitee.email })).toHaveCount(1);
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
