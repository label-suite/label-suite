/**
 * Who reaches member management and what a lapsed or forbidden caller gets,
 * in a real browser against the real backend and Vite dev server
 * (task-members-settings tasks 6.5; design D18, D19). Every journey signs in
 * its own project leader and creates a draft task through the real createTask
 * API; reviewers and annotators join with `setTaskMember`, and the project
 * leader's 「管理任務成員與任務角色」 cell is closed with `setTaskCell`. That
 * cell is the whole role's, so this spec runs in the matrix-exclusive project,
 * one journey at a time (playwright.config.ts).
 *
 * The Hard Rule 6 journey names the task with `GOLD-CANARY-6610` and the
 * leader `NAME-CANARY`, then calls the eight member management endpoints as
 * an annotator with the CSRF header: every answer is a 403 that carries
 * neither canary nor any Email. Waits are web-first assertions or expect.poll.
 */
import type { APIRequestContext, APIResponse, Browser, Page } from "@playwright/test";

import { createAccount, type TestAccount } from "../shared/accounts.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn, signedInDevice } from "../shared/fixtures/roles.ts";
import { REVIEWER_TABS, detailHref, tabNames, title } from "../shared/task-detail-page.ts";
import { DESKTOP } from "../shared/task-list-page.ts";
import { cellsOf, memberRow, memberRows, openMembers, rowButton } from "../shared/task-members.ts";
import {
  SINGLE_OUTPUT,
  apiOrigin,
  createConfiguredTask,
  csrfOf,
  dataOf,
  settingsApi,
  type TaskPayload,
} from "../shared/task-settings.ts";
import { addInvitations, setTaskCell, setTaskMember, type TestTask } from "../shared/tasks.ts";

const CANARY = "GOLD-CANARY-6610";
const NAME_CANARY = "NAME-CANARY";
const TASKS_API = "/api/v1/tasks";
/** A task id no task has. */
const NO_TASK = "00000000-0000-4000-8000-000000000000";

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

/** A project leader named `name`, signed in on a desktop, with a new draft task. */
async function leaderWith(
  page: Page,
  name = "成員權限負責人",
  payload: TaskPayload = SINGLE_OUTPUT,
): Promise<Leader> {
  await page.setViewportSize(DESKTOP);
  const account = createAccount({ name });
  await signIn(page, account);
  const task = await createConfiguredTask(page, payload);
  return { account, task };
}

/** A fresh account joined to `task` as `role`, signed in on its own device. */
async function joinAs(
  browser: Browser,
  task: TestTask,
  role: "reviewer" | "annotator",
  name: string,
): Promise<{ account: TestAccount; page: Page }> {
  const account = createAccount({ name });
  setTaskMember(task.id, account, { role, status: "active" });
  const { page } = await signedInDevice(browser, account, { viewport: DESKTOP });
  return { account, page };
}

/** The CSRF header of `request`'s session. */
async function csrfHeader(request: APIRequestContext): Promise<Record<string, string>> {
  const cookie = (await request.storageState()).cookies.find(
    (each) => each.name === "__Host-ls_csrf",
  );
  return { "X-CSRF-Token": cookie?.value ?? "" };
}

/** The member list's rows of `task` as the leader on `page` reads them. */
async function membersOf(page: Page, task: TestTask): Promise<unknown> {
  const origin = await apiOrigin(page);
  return dataOf(
    await page
      .context()
      .request.get(`${origin}${TASKS_API}/${task.id}/task-member-overview?limit=100`),
  );
}

/** The membership id of `name` as `role` in the leader's overview of `task`. */
async function membershipOf(
  page: Page,
  task: TestTask,
  name: string,
  role: string,
): Promise<string> {
  const overview = (await membersOf(page, task)) as {
    members: {
      items: {
        id: string;
        kind: string;
        name: string | null;
        email: string | null;
        taskRole: string;
      }[];
    };
  };
  const found = overview.members.items.find(
    (item) => (item.name === name || item.email === name) && item.taskRole === role,
  );
  if (found === undefined) throw new Error(`No row of ${name} as ${role}.`);
  return found.id;
}

/** A 404 body without its trace id and time, to compare two refusals. */
async function refusalOf(response: APIResponse): Promise<unknown> {
  expect(response.status(), await response.text()).toBe(404);
  const body = (await response.json()) as Record<string, unknown>;
  return { ...body, traceId: null, timestamp: null };
}

test("[03-03-S77] 審核員改不到成員資料", async ({ page, browser }) => {
  const { task } = await leaderWith(page);
  const annotator = createAccount({ name: "被改的標記員" });
  setTaskMember(task.id, annotator, { role: "annotator", status: "active" });
  const target = await membershipOf(page, task, annotator.name, "annotator");
  const outsider = createAccount({ name: "想加入的人" });
  const { page: reviewer } = await joinAs(browser, task, "reviewer", "繞過畫面的審核員");
  const before = await membersOf(page, task);
  const request = reviewer.context().request;
  const origin = await apiOrigin(page);
  const headers = await csrfHeader(request);
  const base = `${origin}${TASKS_API}/${task.id}`;

  const answers = [
    await request.post(`${base}/task-memberships`, {
      headers,
      data: { userId: outsider.id, taskRole: "annotator" },
    }),
    await request.put(`${base}/task-membership-statuses/${target}`, {
      headers,
      data: { status: "disabled" },
    }),
    await request.delete(`${base}/task-memberships/${target}`, { headers }),
    await request.post(`${base}/task-member-invitations`, {
      headers,
      data: { email: "outsider@example.com", taskRole: "annotator" },
    }),
  ];

  for (const answer of answers) {
    expect(answer.status()).toBe(403);
    const body = (await answer.json()) as { code: string; data: unknown };
    expect(body.code).toBe("PERMISSION_DENIED");
    expect(body.data).toBeNull();
  }
  expect(await membersOf(page, task)).toEqual(before);
  await reviewer.context().close();
});

test("[03-03-S159] 審核員進不了成員管理", async ({ page, browser }) => {
  const { task } = await leaderWith(page);
  const { page: reviewer } = await joinAs(browser, task, "reviewer", "分頁審核員");

  await reviewer.goto(detailHref(task.id));
  await expect(title(reviewer)).toHaveText(task.name);

  expect(await tabNames(reviewer)).toEqual([...REVIEWER_TABS]);
  const answer = await reviewer
    .context()
    .request.get(`${await apiOrigin(page)}${TASKS_API}/${task.id}/task-member-overview`);
  expect(answer.status()).toBe(403);
  await reviewer.context().close();
});

test("[06-02-S43] 失效的成員身分被拒絕", async ({ page, browser }) => {
  const { task } = await leaderWith(page);
  const { account: lapsed, page: lapsedPage } = await joinAs(
    browser,
    task,
    "reviewer",
    "被停用的審核員",
  );
  const { account: removed, page: removedPage } = await joinAs(
    browser,
    task,
    "reviewer",
    "被移除的審核員",
  );
  const origin = await apiOrigin(page);
  const settings = (id: string) => `${origin}${settingsApi(id, "task-settings-detail")}`;
  const missing = await refusalOf(await page.context().request.get(settings(NO_TASK)));
  expect((await lapsedPage.context().request.get(settings(task.id))).status()).toBe(200);

  await openMembers(page, task);
  await rowButton(page, "停用", lapsed.name, "審核員").click();
  await page.getByRole("alertdialog").getByRole("button", { name: "停用", exact: true }).click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(cellsOf(memberRow(page, lapsed.name, "審核員")).nth(4)).toHaveText("停用");
  await rowButton(page, "移除", removed.name, "審核員").click();
  await page.getByRole("alertdialog").getByRole("button", { name: "移除", exact: true }).click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(memberRow(page, removed.name, "審核員")).toHaveCount(0);

  const lapsedRequest = lapsedPage.context().request;
  expect(await refusalOf(await lapsedRequest.get(`${origin}${TASKS_API}/${task.id}`))).toEqual(
    missing,
  );
  expect(await refusalOf(await lapsedRequest.get(settings(task.id)))).toEqual(missing);
  expect(await refusalOf(await removedPage.context().request.get(settings(task.id)))).toEqual(
    missing,
  );
  // The page shows the same as a task that does not exist.
  await lapsedPage.goto(detailHref(task.id));
  await expect(lapsedPage.getByRole("heading", { level: 2, name: "找不到任務" })).toBeVisible();
  await lapsedPage.context().close();
  await removedPage.context().close();
});

test("管理任務成員那一格被關掉時專案負責人讀不到也改不了成員", async ({ page }) => {
  const { task, account } = await leaderWith(page);
  const outsider = createAccount({ name: "格關掉時想加入的人" });
  setTaskCell("project_leader", "task.members.manage", false);
  try {
    const origin = await apiOrigin(page);
    const base = `${origin}${TASKS_API}/${task.id}`;
    const read = await page.context().request.get(`${base}/task-member-overview`);
    const add = await page.context().request.post(`${base}/task-memberships`, {
      headers: { "X-CSRF-Token": await csrfOf(page) },
      data: { userId: outsider.id, taskRole: "annotator" },
    });
    for (const answer of [read, add]) {
      expect(answer.status()).toBe(403);
      expect(((await answer.json()) as { code: string }).code).toBe("PERMISSION_DENIED");
    }

    await page.goto(detailHref(task.id, "&tab=member-management"));
    await expect(title(page)).toHaveText(task.name);
    // Never a blank tab: the tab says there is no permission.
    await expect(page.getByRole("heading", { level: 2, name: "無權限管理任務成員" })).toBeVisible();
    await expect(page.getByRole("table", { name: "目前成員清單" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^(加入任務|寄送邀請)$/ })).toHaveCount(0);
  } finally {
    setTaskCell("project_leader", "task.members.manage", true);
  }
  await openMembers(page, task);
  await expect(memberRows(page)).toHaveCount(1);
  await expect(memberRow(page, account.name, "專案負責人")).toHaveCount(1);
});

test("標記員在八個端點都被擋在格那一步: eight 403s with the CSRF header, no canary and no Email in any answer", async ({
  page,
  browser,
}) => {
  const { task, account: leader } = await leaderWith(page, NAME_CANARY, {
    ...SINGLE_OUTPUT,
    name: `${CANARY} 標記`,
    reviewerGuidelineText: `${CANARY} the reviewers' reference`,
  });
  const reviewer = createAccount({ name: "答案審核員" });
  setTaskMember(task.id, reviewer, { role: "reviewer", status: "active" });
  const [invitation] = addInvitations(task.id, [`pending-${reviewer.id}@example.com`], "annotator");
  const target = await membershipOf(page, task, reviewer.name, "reviewer");
  const { account: annotator, page: annotatorPage } = await joinAs(
    browser,
    task,
    "annotator",
    "答案標記員",
  );
  const before = await membersOf(page, task);
  const request = annotatorPage.context().request;
  const headers = await csrfHeader(request);
  const base = `${await apiOrigin(page)}${TASKS_API}/${task.id}`;

  const answers = [
    await request.get(`${base}/task-member-overview`),
    await request.get(
      `${base}/task-member-search?keyword=${encodeURIComponent(reviewer.name)}&taskRole=annotator`,
    ),
    await request.post(`${base}/task-memberships`, {
      headers,
      data: { userId: reviewer.id, taskRole: "annotator" },
    }),
    await request.put(`${base}/task-membership-statuses/${target}`, {
      headers,
      data: { status: "disabled" },
    }),
    await request.delete(`${base}/task-memberships/${target}`, { headers }),
    await request.get(`${base}/task-membership-impacts/${target}`),
    await request.post(`${base}/task-member-invitations`, {
      headers,
      data: { email: "another@example.com", taskRole: "reviewer" },
    }),
    await request.delete(`${base}/task-member-invitations/${invitation?.id ?? ""}`, { headers }),
  ];

  for (const answer of answers) {
    const body = await answer.text();
    expect(answer.status(), body).toBe(403);
    const parsed = JSON.parse(body) as { code: string; data: unknown };
    expect(parsed.code).toBe("PERMISSION_DENIED");
    expect(parsed.data).toBeNull();
    for (const secret of [
      CANARY,
      NAME_CANARY,
      leader.email,
      reviewer.email,
      annotator.email,
      "@example.com",
      "task.members.manage",
    ]) {
      expect(body).not.toContain(secret);
    }
  }
  expect(await membersOf(page, task)).toEqual(before);
  // The leader's own answers carry no guideline or data content either.
  const leaderAnswers = [
    await page.context().request.get(`${base}/task-member-overview`),
    await page
      .context()
      .request.get(
        `${base}/task-member-search?keyword=${encodeURIComponent(reviewer.name)}&taskRole=annotator`,
      ),
    await page.context().request.get(`${base}/task-membership-impacts/${target}`),
  ];
  for (const answer of leaderAnswers) {
    expect(answer.status()).toBe(200);
    expect(await answer.text()).not.toContain(CANARY);
  }
  await annotatorPage.context().close();
});
