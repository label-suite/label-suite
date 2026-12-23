/**
 * The sidebar's third item and role label read from the real task-role source
 * (task-members-settings tasks 6.7; design D11): the role summary for every
 * task, and the task detail page's own read for the current task. Real
 * backend and Vite dev server; every journey signs in its own account, and
 * its tasks and memberships are written with shared/tasks.ts.
 *
 * Partial scenarios carry their ID and check this change's half only, as the
 * title says: 07-01-S03 (the third item reads 審核作業; matching the
 * annotation workspace's breadcrumb waits for #777, which builds it),
 * 07-01-S14 (not blocked and sent to the annotation list's address; the page
 * half, the list itself, is handed over to #773), and 07-01-S05 and S06 (the
 * sidebar half; the page where the current task is an annotator's is #773's).
 * An annotator cannot open task detail, the one page that names a current
 * task, so for S05 and S06 the detail read of a task the account reviews is
 * answered with `annotator` as its role (sidebar-task-role-disable tasks 6.1).
 * Waits are web-first assertions or expect.poll.
 */
import type { Locator, Page } from "@playwright/test";

import { createAccount, type TestAccount } from "../shared/accounts.ts";
import { fulfillError, gate } from "../shared/api-stubs.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn, taskRolesAnswered } from "../shared/fixtures/roles.ts";
import { openDetail } from "../shared/task-detail-page.ts";
import { DESKTOP, LIST_PATH, listUrl } from "../shared/task-list-page.ts";
import {
  ENTRY_QUERY,
  LIST_PATH as ANNOTATION_LIST_PATH,
  infoCard,
  listAddress,
  publishedTask,
  signedInPerson,
} from "../shared/annotation-list-page.ts";
import { createTask, type TaskRole, type TestTask } from "../shared/tasks.ts";
import { urlIs } from "../shared/workspace-tabs.ts";

const SUMMARY = "/api/v1/task-role-summary";
const BLOCKED_ANNOTATION = "你目前在任何任務都沒有標記或審核角色，所以還不能進入標記作業。";

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});

/** The main navigation. */
function mainNav(page: Page): Locator {
  return page.getByRole("navigation", { name: "主導覽" });
}

/** The sidebar's top-level items, in order. */
function navItems(page: Page): Locator {
  return mainNav(page).locator(
    ":scope > a, :scope > div > button, :scope > div > a, :scope > [data-nav-disabled]",
  );
}

/** The third item. */
function thirdItem(page: Page): Locator {
  return navItems(page).nth(2);
}

/** The role label in the user summary. */
function roleLabel(page: Page): Locator {
  return page.getByRole("link", { name: "前往個人設定" }).getByTestId("role-indicator");
}

/** A task whose only member besides its creator is `account` as `role`. */
function taskWith(account: TestAccount, role: TaskRole): TestTask {
  const creator = createAccount({ name: "角色來源建立者" });
  return createTask({
    creator,
    name: `角色來源任務 ${account.id.slice(0, 6)} ${role}`,
    members: [{ account, role }],
  });
}

/** Signs `account` in on a desktop and waits for the sidebar. */
async function signedIn(page: Page, account: TestAccount): Promise<void> {
  await page.setViewportSize(DESKTOP);
  await signIn(page, account);
  await expect(mainNav(page)).toBeVisible();
}

test("[07-01-S04] 專案負責人看到例外處置", async ({ page }) => {
  const account = createAccount({ name: "負責人側欄" });
  const task = taskWith(account, "project_leader");
  // A reviewer role elsewhere: only the current task decides the third item.
  taskWith(account, "reviewer");
  await signedIn(page, account);

  await openDetail(page, task.id, task.name);

  await expect(thirdItem(page)).toHaveText("例外處置");
  await expect(roleLabel(page)).toHaveText("專案負責人");
});

test("[07-01-S16] 專案負責人進得去標記作業", async ({ page }) => {
  const account = createAccount({ name: "負責人點第三項" });
  const task = taskWith(account, "project_leader");
  taskWith(account, "annotator");
  await signedIn(page, account);
  await openDetail(page, task.id, task.name);

  await thirdItem(page).click();

  await expect(page).toHaveURL(listUrl());
  expect(new URL(page.url()).pathname).not.toContain("annotation");
});

test("[07-01-S18] 只當專案負責人的人看到例外處置", async ({ page }) => {
  const account = createAccount({ name: "只當負責人" });
  taskWith(account, "project_leader");
  await signedIn(page, account);

  await expect(thirdItem(page)).toHaveText("例外處置");
  await thirdItem(page).click();

  await expect(page).toHaveURL(new RegExp(`^[^?#]*${LIST_PATH.replaceAll("/", "\\/")}$`));
  await expect(page.getByText(BLOCKED_ANNOTATION)).toHaveCount(0);
});

test("[07-01-S03] 審核員看到審核作業 (this change's half: the third item reads 審核作業 in the current task; matching the annotation workspace's breadcrumb waits for #777)", async ({
  page,
}) => {
  const account = createAccount({ name: "審核員側欄" });
  const task = taskWith(account, "reviewer");
  await signedIn(page, account);

  await openDetail(page, task.id, task.name);

  await expect(thirdItem(page)).toHaveText("審核作業");
  await expect(roleLabel(page)).toHaveText("審核員");
});

/** Records every main-frame address `page` visits from now on. */
function visitedUrls(page: Page): string[] {
  const visited: string[] = [];
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) visited.push(frame.url());
  });
  return visited;
}

/** Clicks the third item and expects to pass through the annotation list's address, unblocked. */
async function clickThroughToAnnotation(page: Page): Promise<void> {
  const visited = visitedUrls(page);

  await thirdItem(page).click();

  await expect
    .poll(() => visited.some((url) => /\/annotation\/annotation-list\?entry=nav$/.test(url)))
    .toBe(true);
  await expect(page.getByText(BLOCKED_ANNOTATION)).toHaveCount(0);
}

test("[07-01-S14] 在別的任務有角色時點擊標記作業: not blocked, the annotation list opens with the tasks to pick", async ({
  page,
}) => {
  const account = createAccount({ name: "別的任務的標記員" });
  taskWith(account, "annotator");
  // The click comes after the role summary has answered, so the answer is what lets it through.
  const answered = taskRolesAnswered(page);
  await signedIn(page, account);
  await answered;
  await expect(thirdItem(page)).toHaveText("標記作業");

  await clickThroughToAnnotation(page);
  await expect(page.getByText("選一個任務，查看它的資料清單。")).toBeVisible();
});

test("角色來源還在讀取時點擊標記作業不被擋: not blocked while the summary has not answered", async ({
  page,
}) => {
  const account = createAccount({ name: "讀取中的標記員" });
  taskWith(account, "annotator");
  // Hold every role summary until the click has been judged.
  const held = gate();
  let asked = 0;
  await page.route(`**${SUMMARY}`, async (route) => {
    asked += 1;
    await held.opened;
    await route.continue();
  });

  try {
    await signedIn(page, account);
    await expect.poll(() => asked).toBeGreaterThan(0);
    await expect(thirdItem(page)).toHaveText("標記作業");

    await clickThroughToAnnotation(page);
  } finally {
    held.open();
  }
});

test("有任務角色而沒有目前任務時角色標示讀作一般使用者", async ({ page }) => {
  const account = createAccount({ name: "沒有目前任務" });
  taskWith(account, "reviewer");
  await signedIn(page, account);

  await expect(roleLabel(page)).toHaveText("一般使用者");
});

test("任務角色彙總 500 時側欄照常", async ({ page }) => {
  const account = createAccount({ name: "彙總失敗側欄" });
  taskWith(account, "project_leader");
  await page.route(`**${SUMMARY}`, (route) => fulfillError(route, 500, "INTERNAL_ERROR"));

  await signedIn(page, account);

  await expect(navItems(page)).toHaveText([
    "儀表板",
    "任務管理",
    "標記作業",
    "資料集分析",
    "個人設定",
  ]);
  await expect(roleLabel(page)).toHaveText("一般使用者");
  await navItems(page).nth(1).click();
  await expect(page).toHaveURL(listUrl());
});

/** The role label of `page`'s own sidebar. */
function labelOf(page: Page): Locator {
  return page.getByRole("link", { name: "前往個人設定" }).getByTestId("role-indicator");
}

test("[07-01-S05] 標記員看到標記作業: in the list of her task the third item reads 標記作業 and is a link to her own address", async ({
  browser,
  page,
}) => {
  await signedIn(page, createAccount({ name: "標記員側欄負責人" }));
  const { team, task } = await publishedTask(page);
  const person = await signedInPerson(browser, team.annotators[0]!);
  const address = listAddress({ taskId: task.id });

  await person.page.goto(address);
  await expect(infoCard(person.page)).toBeVisible();

  await expect(thirdItem(person.page)).toHaveText("標記作業");
  await expect(thirdItem(person.page)).toHaveAttribute("href", address);
});

test("[07-01-S06] 標記員的角色標示讀作標記員: in the list of her task the label reads 標記員, and 一般使用者 once she leaves", async ({
  browser,
  page,
}) => {
  await signedIn(page, createAccount({ name: "標記員標示負責人" }));
  const { team, task } = await publishedTask(page);
  const person = await signedInPerson(browser, team.annotators[0]!);

  await person.page.goto(listAddress({ taskId: task.id }));
  await expect(infoCard(person.page)).toBeVisible();
  await expect(labelOf(person.page)).toHaveText("標記員");

  await mainNav(person.page).getByRole("link", { name: "儀表板" }).click();
  await expect(labelOf(person.page)).toHaveText("一般使用者");
});

test("[07-01-S17] 點標記作業進到的是清單頁: from the dashboard it opens the list with the entry mark and no task chosen", async ({
  browser,
  page,
}) => {
  await signedIn(page, createAccount({ name: "標記作業入口負責人" }));
  const { team } = await publishedTask(page);
  const person = await signedInPerson(browser, team.annotators[0]!);
  await expect(
    person.page.locator(`nav[aria-label="主導覽"] a[href="${ANNOTATION_LIST_PATH}${ENTRY_QUERY}"]`),
  ).toBeVisible();

  await thirdItem(person.page).click();

  await expect(person.page).toHaveURL(urlIs(`${ANNOTATION_LIST_PATH}${ENTRY_QUERY}`));
  await expect(person.page.getByText("未指定任務，請回到儀表板重新選擇任務。")).toHaveCount(0);
  await expect(person.page.getByText("選一個任務，查看它的資料清單。")).toBeVisible();
});

/**
 * Address with the task, the role, the stage, both identities and the view states that are not
 * defaults: the first page is the default and is never written, so the page keeps no `page=1`.
 */
function fullView(taskId: string, role: "annotator" | "reviewer"): string {
  return listAddress({
    taskId,
    role,
    more: "&annotator_id=a-1&reviewer_id=r-1&status=pending&q=%E5%AE%A2%E6%9C%8D&page=2",
  });
}

test("[07-01-S104] 在標記模組裡點標記作業保留目前的任務 ((1) 標記員、(3) 審核員、(5) 任務代碼不存在)", async ({
  browser,
  page,
}) => {
  await signedIn(page, createAccount({ name: "沿用任務負責人" }));
  const { team, task } = await publishedTask(page, 45);
  const annotator = await signedInPerson(browser, team.annotators[0]!);
  const reviewer = await signedInPerson(browser, team.reviewer);

  const mine = fullView(task.id, "annotator");
  await annotator.page.goto(mine);
  await expect(infoCard(annotator.page)).toBeVisible();
  // The second page is what the address names, and the link keeps it.
  await expect(annotator.page.getByText("共 45 筆 · 第 2 / 3 頁")).toBeVisible();
  await expect(thirdItem(annotator.page)).toHaveAttribute("href", mine);
  const tabs = await annotator.page.getByRole("tab").count();
  await thirdItem(annotator.page).click();
  await expect(annotator.page).toHaveURL(urlIs(mine));
  await expect(annotator.page.getByText("共 45 筆 · 第 2 / 3 頁")).toBeVisible();
  await expect(annotator.page.getByRole("tab")).toHaveCount(tabs);

  const theirs = fullView(task.id, "reviewer");
  await reviewer.page.goto(theirs);
  await expect(infoCard(reviewer.page)).toBeVisible();
  await expect(thirdItem(reviewer.page)).toHaveText("審核作業");
  await thirdItem(reviewer.page).click();
  await expect(reviewer.page).toHaveURL(urlIs(theirs));

  await annotator.page.goto(fullView("00000000-0000-4000-8000-000000000000", "annotator"));
  await expect(annotator.page.getByRole("heading", { name: "找不到這個任務" })).toBeVisible();
  await thirdItem(annotator.page).click();
  await expect(annotator.page).toHaveURL(urlIs(`${ANNOTATION_LIST_PATH}${ENTRY_QUERY}`));
  await expect(annotator.page.getByText("選一個任務，查看它的資料清單。")).toBeVisible();
});
