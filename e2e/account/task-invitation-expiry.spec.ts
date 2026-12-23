/**
 * What an invitee sees on opening a task invitation link that no longer works,
 * in a real browser against the real backend, the Vite dev server and the mail
 * stub (invitation-expiry task 7.3; ui-design §儀表板的通知): the dashboard says
 * so once, in one sentence that names no task, sender or reason, and a link
 * that still works says nothing to anybody else.
 *
 * Every journey has its own project leader and draft task, created through the
 * real API. Invitations sent some days ago are written with `addInvitation`,
 * whose code is the link; a link that runs out while the sign-in page is open
 * is moved into the past with `ageInvitation`. The ten seconds the notice has
 * to outlast pass on the page's clock. Waits are web-first assertions.
 *
 * 03-03-S404 (2) is verified up to the sign-in page; the consent screen it also
 * names is #962's.
 */
import type { Browser, BrowserContext, Page } from "@playwright/test";

import { createAccount, type TestAccount } from "../shared/accounts.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { LANDING_PATH, SIGN_IN_PATH, pathIs, signIn } from "../shared/fixtures/roles.ts";
import { DESKTOP, openList, toast } from "../shared/task-list-page.ts";
import {
  INVITATION_WORDS,
  LANGUAGES,
  UPDATED,
  cellsOf,
  confirmDialog,
  memberRow,
  memberRows,
  openMembers,
  resendButton,
  rowButton,
  rowsNamed,
  type Language,
} from "../shared/task-members.ts";
import { SINGLE_OUTPUT, apiOrigin, createConfiguredTask, csrfOf } from "../shared/task-settings.ts";
import { addInvitation, ageInvitation, type TestTask } from "../shared/tasks.ts";

const SUMMARY = "/api/v1/task-role-summary";
const ACCEPT = "/api/v1/task-invitation-acceptances";

/** The sign-in form and the dashboard's title in each language. */
const FORM = {
  "zh-TW": {
    email: "電子郵件",
    secret: "密碼",
    submit: "登入",
    title: "儀表板",
    close: "關閉通知",
  },
  en: {
    email: "Email",
    secret: "Password",
    submit: "Sign In",
    title: "Dashboard",
    close: "Dismiss notification",
  },
} as const satisfies Record<Language, Record<string, string>>;

/** A project leader's member management, open on `page`. */
interface Leader {
  /** The leader's account. */
  account: TestAccount;
  /** The task. */
  task: TestTask;
}

/** A project leader signed in on `page` with a new draft task. */
async function leaderOn(page: Page): Promise<Leader> {
  await page.setViewportSize(DESKTOP);
  const account = createAccount({ name: "失效邀請的負責人" });
  await signIn(page, account);
  return { account, task: await createConfiguredTask(page, SINGLE_OUTPUT) };
}

/** A browser tab of the invitee's own, with everything the platform answered it. */
interface Device {
  /** Its browser context. */
  context: BrowserContext;
  /** The tab. */
  page: Page;
  /** The interface language. */
  language: Language;
  /** The body of every answer that reached the page so far. */
  received: string[];
}

/** A fresh device in `language`, with nobody signed in. */
async function deviceIn(browser: Browser, language: Language = "zh-TW"): Promise<Device> {
  const context = await browser.newContext({ locale: "zh-TW", viewport: DESKTOP });
  await context.addInitScript((value) => {
    window.localStorage.setItem("labelsuite.lang", value);
  }, language);
  const page = await context.newPage();
  const received: string[] = [];
  page.on("response", async (response) => {
    if (!new URL(response.url()).pathname.startsWith("/api/v1/")) return;
    received.push(await response.text().catch(() => ""));
  });
  return { context, page, language, received };
}

/** The address of the mail's link with `token`. */
function linkOf(token: string): string {
  return `${SIGN_IN_PATH}?taskInvitation=${token}`;
}

/** Signs in on the sign-in page already open on `device`. */
async function signInOn({ page, language }: Device, who: TestAccount): Promise<void> {
  const form = FORM[language];
  await page.getByLabel(form.email, { exact: true }).fill(who.email);
  await page.getByLabel(form.secret, { exact: true }).fill(who.passphrase);
  await page.getByRole("button", { name: form.submit, exact: true }).click();
}

/** On the dashboard, with nothing of the link left in the address. */
async function expectDashboard({ page, language }: Device): Promise<void> {
  await expect(page.getByRole("heading", { level: 1, name: FORM[language].title })).toBeVisible();
  await expect(page).toHaveURL(pathIs(LANDING_PATH));
}

/** The dashboard says that the link no longer works, and nothing more. */
async function expectNotice(device: Device): Promise<void> {
  await expectDashboard(device);
  await expect(toast(device.page)).toHaveText(INVITATION_WORDS[device.language].linkInvalid);
}

/** The dashboard is drawn and settled, and says nothing about an invitation. */
async function expectNoNotice(device: Device): Promise<void> {
  await expectDashboard(device);
  await expect(device.page.getByTestId("dashboard-skeleton")).toHaveCount(0);
  await expect(toast(device.page)).toHaveCount(0);
  await expect(device.page.getByText(/邀請已|invitation/i)).toHaveCount(0);
}

/** The signed-in person's task roles, as the platform answers them. */
async function heldRoles(page: Page): Promise<unknown> {
  const response = await page.context().request.get(`${await apiOrigin(page)}${SUMMARY}`);
  return ((await response.json()) as { data: { heldRoles: unknown } }).data.heldRoles;
}

/** Removes the row of `name` as 標記員 on the leader's member list. */
async function removeRow(page: Page, name: string): Promise<void> {
  await rowButton(page, "移除", name, "標記員").click();
  await confirmDialog(page).getByRole("button", { name: "移除", exact: true }).click();
  await expect(toast(page).filter({ hasText: UPDATED })).toBeVisible();
}

/** Resends the invitation of `email` on the leader's member list. */
async function resend(page: Page, email: string): Promise<void> {
  await resendButton(rowsNamed(page, email, "zh-TW"), "zh-TW").click();
  await expect(toast(page)).toContainText(INVITATION_WORDS["zh-TW"].resent);
}

/** `invitee` joins with the link of `token`, on a device that is closed again. */
async function join(browser: Browser, invitee: TestAccount, token: string): Promise<void> {
  const device = await deviceIn(browser);
  await device.page.goto(linkOf(token));
  await signInOn(device, invitee);
  await expectDashboard(device);
  await device.context.close();
}

for (const language of LANGUAGES) {
  test.describe(`an earlier link after a resend (${language})`, () => {
    for (const opened of ["after", "before"] as const) {
      test(`[03-03-S402] 重寄後先前的連結失效: opened ${opened} the resend (${language})`, async ({
        page,
        browser,
      }) => {
        const { task } = await leaderOn(page);
        const invitee = createAccount({ name: "拿著第一封信的人" });
        const { token } = addInvitation(task.id, invitee.email, "annotator", 1);
        const device = await deviceIn(browser, language);
        if (opened === "before") await device.page.goto(linkOf(token));
        await openMembers(page, task);
        await resend(page, invitee.email);
        if (opened === "after") await device.page.goto(linkOf(token));

        await signInOn(device, invitee);

        await expectNotice(device);
        expect(await heldRoles(device.page)).toEqual([]);
        await device.context.close();
        await page.reload();
        await expect(cellsOf(memberRow(page, invitee.email, "標記員")).nth(4)).toHaveText("邀請中");
      });
    }
  });

  test.describe(`a link past its seven days (${language})`, () => {
    for (const opened of ["after", "before"] as const) {
      test(`[03-03-S404] 過期的連結不算接受邀請: opened ${opened} the seven days (${language})`, async ({
        page,
        browser,
      }) => {
        const { task } = await leaderOn(page);
        const invitee = createAccount({ name: "太晚的受邀者" });
        const { token } = addInvitation(task.id, invitee.email, "annotator", 6);
        const device = await deviceIn(browser, language);
        if (opened === "before") await device.page.goto(linkOf(token));
        ageInvitation(task.id, invitee.email, "annotator", 7);
        if (opened === "after") await device.page.goto(linkOf(token));

        await signInOn(device, invitee);

        await expectNotice(device);
        expect(await heldRoles(device.page)).toEqual([]);
        if (language === "zh-TW") {
          await openList(device.page);
          await expect(device.page.getByText(task.name)).toHaveCount(0);
        }
        await device.context.close();
        await openMembers(page, task);
        await expect(cellsOf(memberRow(page, invitee.email, "標記員")).nth(4)).toHaveText(
          "邀請已過期",
        );
      });
    }
  });

  test.describe(`what the dashboard says (${language})`, () => {
    /** The four kinds that are said, all in one sentence; each returns the link's code. */
    const DEAD: ReadonlyArray<
      [string, (page: Page, browser: Browser, task: TestTask, who: TestAccount) => Promise<string>]
    > = [
      [
        "expired",
        (_page, _browser, task, who) =>
          Promise.resolve(addInvitation(task.id, who.email, "annotator", 8).token),
      ],
      [
        "resent since",
        async (page, _browser, task, who) => {
          const { token } = addInvitation(task.id, who.email, "annotator", 1);
          await openMembers(page, task);
          await resend(page, who.email);
          return token;
        },
      ],
      [
        "removed by the project leader",
        async (page, _browser, task, who) => {
          const { token } = addInvitation(task.id, who.email, "annotator", 1);
          await openMembers(page, task);
          await removeRow(page, who.email);
          return token;
        },
      ],
      [
        "accepted, then removed from the task",
        async (page, browser, task, who) => {
          const { token } = addInvitation(task.id, who.email, "annotator", 1);
          await join(browser, who, token);
          await openMembers(page, task);
          await removeRow(page, who.name);
          return token;
        },
      ],
    ];

    for (const [kind, prepare] of DEAD) {
      test(`[03-03-S418] 點失效的邀請連結會說明: ${kind} (${language})`, async ({
        page,
        browser,
      }) => {
        const { account, task } = await leaderOn(page);
        const invitee = createAccount({ name: "點失效連結的人" });
        const token = await prepare(page, browser, task, invitee);
        const device = await deviceIn(browser, language);
        await device.page.clock.install();
        await device.page.goto(linkOf(token));

        await signInOn(device, invitee);

        await expectNotice(device);
        await device.page.clock.runFor(10_000);
        await expectNotice(device);
        const seen = [await device.page.locator("body").innerText(), ...device.received].join("\n");
        for (const word of [task.name, account.name, account.email, token]) {
          expect(seen).not.toContain(word);
        }
        await toast(device.page)
          .getByRole("button", { name: FORM[language].close, exact: true })
          .click();
        await expect(toast(device.page)).toHaveCount(0);

        // Said once: the page loaded again has nothing more to say.
        await device.page.reload();
        await expectNoNotice(device);
        await device.context.close();
      });
    }

    for (const status of ["啟用", "停用"] as const) {
      test(`[03-03-S418] 點失效的邀請連結會說明: in the task already, ${status} (${language})`, async ({
        page,
        browser,
      }) => {
        const { task } = await leaderOn(page);
        const invitee = createAccount({ name: "已在任務裡的人" });
        const { token } = addInvitation(task.id, invitee.email, "annotator", 1);
        await join(browser, invitee, token);
        await openMembers(page, task);
        if (status === "停用") {
          await rowButton(page, "停用", invitee.name, "標記員").click();
          await confirmDialog(page).getByRole("button", { name: "停用", exact: true }).click();
          await expect(toast(page).filter({ hasText: UPDATED })).toBeVisible();
        }
        const device = await deviceIn(browser, language);
        const answered = device.page.waitForResponse(
          (response) => new URL(response.url()).pathname === ACCEPT,
        );
        await device.page.goto(linkOf(token));

        await signInOn(device, invitee);

        expect((await answered).status()).toBe(200);
        await expectNoNotice(device);
        await device.context.close();
        await page.reload();
        await expect(cellsOf(memberRow(page, invitee.name, "標記員")).nth(4)).toHaveText(status);
      });
    }
  });

  test.describe(`the same sentence every time (${language})`, () => {
    test(`[03-03-S439] 封存或已登入時失效連結也是同一句: the task was archived (${language})`, async ({
      page,
      browser,
    }) => {
      const { account, task } = await leaderOn(page);
      const invitee = createAccount({ name: "任務封存後的受邀者" });
      const { token } = addInvitation(task.id, invitee.email, "annotator", 1);
      const archived = await page
        .context()
        .request.delete(`${await apiOrigin(page)}/api/v1/tasks/${task.id}`, {
          headers: { "X-CSRF-Token": await csrfOf(page) },
        });
      expect(archived.status()).toBe(204);
      const device = await deviceIn(browser, language);
      await device.page.goto(linkOf(token));

      await signInOn(device, invitee);

      await expectNotice(device);
      await expect(device.page.getByText(task.name)).toHaveCount(0);
      expect(device.received.join("\n")).not.toContain(task.name);
      expect(device.received.join("\n")).not.toContain(account.name);
      expect(await heldRoles(device.page)).toEqual([]);
      await device.context.close();
    });

    test(`[03-03-S439] 封存或已登入時失效連結也是同一句: signed in already (${language})`, async ({
      page,
      browser,
    }) => {
      const { task } = await leaderOn(page);
      const invitee = createAccount({ name: "已登入的過期受邀者" });
      const { token } = addInvitation(task.id, invitee.email, "annotator", 8);
      const device = await deviceIn(browser, language);
      await device.page.goto(SIGN_IN_PATH);
      await signInOn(device, invitee);
      await expectNoNotice(device);

      await device.page.goto(linkOf(token));

      await expectNotice(device);
      await expect(device.page.getByText(task.name)).toHaveCount(0);
      expect(await heldRoles(device.page)).toEqual([]);
      await device.context.close();
    });
  });
}

for (const signedIn of [false, true]) {
  test(`[03-03-S437] 有效的連結用別的 Email 打開沒有通知: ${signedIn ? "signed in already" : "signing in on the page"}`, async ({
    page,
    browser,
  }) => {
    const { task } = await leaderOn(page);
    const amy = createAccount({ name: "真正的受邀者" });
    const ben = createAccount({ name: "拿到連結的別人" });
    const { token } = addInvitation(task.id, amy.email, "annotator", 1);
    const device = await deviceIn(browser);
    if (signedIn) {
      await device.page.goto(SIGN_IN_PATH);
      await signInOn(device, ben);
      await expectDashboard(device);
    }
    const answered = device.page.waitForResponse(
      (response) => new URL(response.url()).pathname === ACCEPT,
    );
    await device.page.goto(linkOf(token));
    if (!signedIn) await signInOn(device, ben);

    expect((await answered).status()).toBe(200);
    await expectNoNotice(device);
    expect(await heldRoles(device.page)).toEqual([]);
    await device.context.close();
    await openMembers(page, task);
    await expect(cellsOf(memberRow(page, amy.email, "標記員")).nth(4)).toHaveText("邀請中");
    await expect(memberRows(page).filter({ hasText: ben.name })).toHaveCount(0);
  });
}
