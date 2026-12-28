/**
 * Back and Forward with two task details open, on the real pages against the
 * real backend (change tab-history-back; #1396; spec workspace-tabs 「上一頁與
 * 下一頁只走自己頁籤的紀錄」, 「不屬於自己頁籤的紀錄留在原地」); the annotator's
 * pages are in tab-history-annotation.spec.ts. A journey moves between the tabs
 * inside the app, not by a page load: only there does the browser keep one
 * document. The journey of a typed address is about the page load itself. Nothing here is particular to one browser engine.
 */
import type { Page } from "@playwright/test";

import { expect, test } from "../shared/fixtures/index.ts";
import { LANDING_PATH, SIGN_IN_PATH, pathIs, signIn } from "../shared/fixtures/roles.ts";
import { registerCard } from "../shared/registration.ts";
import { entry, press } from "../shared/tab-history.ts";
import { detailTab, detailUrl, title, type DetailTabName } from "../shared/task-detail-page.ts";
import {
  DESKTOP,
  activeIndex,
  admin,
  closeTabAt,
  listHeading,
  mainNav,
  member,
  rowOf,
  tabTitles,
  tabs,
} from "../shared/task-list-page.ts";
import { MEMBERS_TAB, inviteField } from "../shared/task-members.ts";
import { SINGLE_OUTPUT, createConfiguredTask } from "../shared/task-settings.ts";
import type { TestTask } from "../shared/tasks.ts";

test.describe.configure({ timeout: 180_000 });

const WORK_LOG_TAB = "&tab=work-log";
const USERS = "/admin/user-management";
const SWITCHED = "已切換至既有頁籤";

/** Two tasks led by the signed-in person, each in a tab of its own. */
interface TwoTasks {
  /** Its tab is the fourth. */
  first: TestTask;
  /** Its tab is the third, and the active one. */
  second: TestTask;
}

/** The two tabs' places: the dashboard and the task list come first. */
const SECOND = 2;
const FIRST = 3;

async function openFromList(page: Page, task: TestTask): Promise<void> {
  await mainNav(page).getByRole("link", { name: "任務管理" }).click();
  await expect(listHeading(page)).toBeVisible();
  await rowOf(page, task.name).getByRole("link", { name: task.name }).click();
  await expect(title(page)).toHaveText(task.name);
}

async function chooseInner(page: Page, name: DetailTabName): Promise<void> {
  await detailTab(page, name).click();
  await expect(detailTab(page, name)).toHaveAttribute("aria-selected", "true");
}

/** Opens the first task and leaves it on the work log, then the second and leaves it on its members. */
async function twoTasks(page: Page): Promise<TwoTasks> {
  await page.setViewportSize({ width: DESKTOP.width, height: 560 });
  await signIn(page, member("上一頁的負責人"));
  const first = await createConfiguredTask(page, SINGLE_OUTPUT);
  const second = await createConfiguredTask(page, SINGLE_OUTPUT);
  await openFromList(page, first);
  await chooseInner(page, "工時紀錄");
  await openFromList(page, second);
  await chooseInner(page, "成員管理");
  await expect(inviteField(page)).toBeVisible();
  await expect.poll(() => tabTitles(page)).toEqual(titlesOf({ first, second }));
  return { first, second };
}

function titlesOf({ first, second }: TwoTasks): string[] {
  return ["儀表板", "任務列表", `詳情 ${second.name}`, `詳情 ${first.name}`];
}

/** The strip and the address are as they were left: the second task, on its members. */
async function expectOnSecond(page: Page, tasks: TwoTasks): Promise<void> {
  await expect(page).toHaveURL(detailUrl(tasks.second.id, MEMBERS_TAB));
  await expect(title(page)).toHaveText(tasks.second.name);
  expect(await tabTitles(page)).toEqual(titlesOf(tasks));
  expect(await activeIndex(page)).toBe(SECOND);
  await expect(page.getByText(SWITCHED)).toHaveCount(0);
}

/** Goes to the first task by the tab strip and back again, so the two entries before this one are the first's. */
async function visitFirst(page: Page, { first, second }: TwoTasks): Promise<void> {
  await tabs(page).nth(FIRST).click();
  await expect(title(page)).toHaveText(first.name);
  await chooseInner(page, "概覽");
  await chooseInner(page, "標記進度");
  await tabs(page).nth(SECOND).click();
  await expect(title(page)).toHaveText(second.name);
  await expect(inviteField(page)).toBeVisible();
}

test("[07-02-S25] 同種兩個頁籤按上一頁: its own step first, then nothing changes any more", async ({
  page,
}) => {
  const tasks = await twoTasks(page);
  await inviteField(page).pressSequentially("some");

  await press(page, "back");
  await expect(page).toHaveURL(detailUrl(tasks.second.id));
  await expect(detailTab(page, "概覽")).toHaveAttribute("aria-selected", "true");

  // The task list, then the first task's two entries, then its way there.
  for (let times = 0; times < 4; times += 1) {
    await press(page, "back");
    await expect(page).toHaveURL(detailUrl(tasks.second.id));
    await expect(title(page)).toHaveText(tasks.second.name);
    expect(await tabTitles(page)).toEqual(titlesOf(tasks));
    expect(await activeIndex(page)).toBe(SECOND);
  }
  await expect(page.getByText(SWITCHED)).toHaveCount(0);

  await tabs(page).nth(FIRST).click();
  await expect(title(page)).toHaveText(tasks.first.name);
  await expect(page).toHaveURL(detailUrl(tasks.first.id, WORK_LOG_TAB));
});

test("[07-02-S89] 別的頁籤的紀錄不動到打到一半的字, and 下一頁也是同一條規則: two task details", async ({
  page,
}) => {
  const tasks = await twoTasks(page);
  await visitFirst(page, tasks);
  await inviteField(page).click();
  await page.keyboard.type("someone@exam", { delay: 30 });
  // The shell knows of it once the browser has told, which nobody's hand outruns but a script does.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        window.addEventListener(
          "scroll",
          () => {
            resolve();
          },
          { once: true },
        );
        window.scrollTo(0, 90);
      }),
  );

  const expectUntouched = async (): Promise<void> => {
    await expectOnSecond(page, tasks);
    await expect(inviteField(page)).toHaveValue("someone@exam");
    await expect(inviteField(page)).toBeFocused();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(90);
  };
  for (const way of ["back", "back", "forward", "back", "forward", "forward"] as const) {
    await press(page, way);
    await expectUntouched();
  }
  // Whoever types goes on where he was.
  await page.keyboard.type("ple.com");
  await expect(inviteField(page)).toHaveValue("someone@example.com");
});

test("[07-02-S90] 同一個任務的兩個頁籤: neither moves", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("同一個任務的負責人"));
  const task = await createConfiguredTask(page, SINGLE_OUTPUT);
  await openFromList(page, task);
  await chooseInner(page, "工時紀錄");
  // The first tab has left the overview, so the list opens another one beside it.
  await openFromList(page, task);
  await chooseInner(page, "成員管理");
  const strip = ["儀表板", "任務列表", `詳情 ${task.name}`, `詳情 ${task.name}`];
  await expect.poll(() => tabTitles(page)).toEqual(strip);
  await tabs(page).nth(FIRST).click();
  await expect(page).toHaveURL(detailUrl(task.id, WORK_LOG_TAB));
  await chooseInner(page, "設定");
  await tabs(page).nth(SECOND).click();
  await expect(page).toHaveURL(detailUrl(task.id, MEMBERS_TAB));

  await press(page, "back");

  await expect(page).toHaveURL(detailUrl(task.id, MEMBERS_TAB));
  await expect(detailTab(page, "成員管理")).toHaveAttribute("aria-selected", "true");
  expect(await tabTitles(page)).toEqual(strip);
  expect(await activeIndex(page)).toBe(SECOND);
  await tabs(page).nth(FIRST).click();
  await expect(page).toHaveURL(detailUrl(task.id, "&tab=settings"));
});

test("[07-02-S91] 已關閉的頁籤不會回來", async ({ page }) => {
  const tasks = await twoTasks(page);
  await visitFirst(page, tasks);
  await closeTabAt(page, FIRST);
  const strip = titlesOf(tasks).slice(0, FIRST);
  await expect.poll(() => tabTitles(page)).toEqual(strip);

  await press(page, "back");

  await expect(title(page)).toHaveText(tasks.second.name);
  await expect(page).toHaveURL(detailUrl(tasks.second.id, MEMBERS_TAB));
  expect(await tabTitles(page)).toEqual(strip);
});

test("[07-02-S95] 重新整理之後按上一頁", async ({ page }) => {
  const tasks = await twoTasks(page);
  await visitFirst(page, tasks);
  await page.reload();
  await expect(inviteField(page)).toBeVisible();

  await press(page, "back");

  await expectOnSecond(page, tasks);
});

test("[07-02-S92] 下一頁也留在同一個頁籤: the entry ahead is the other task's", async ({
  page,
}) => {
  const tasks = await twoTasks(page);
  await tabs(page).nth(FIRST).click();
  await expect(title(page)).toHaveText(tasks.first.name);
  await chooseInner(page, "標記進度");
  await press(page, "back");
  await expect(page).toHaveURL(detailUrl(tasks.first.id, WORK_LOG_TAB));
  await tabs(page).nth(SECOND).click();
  await inviteField(page).pressSequentially("some");

  await press(page, "forward");

  await expectOnSecond(page, tasks);
  await expect(inviteField(page)).toHaveValue("some");
  await tabs(page).nth(FIRST).click();
  await expect(page).toHaveURL(detailUrl(tasks.first.id, WORK_LOG_TAB));
});

test("[07-02-S93] 別種頁面的紀錄也不離開頁籤: the task list, and 登入前看過的頁面", async ({
  page,
}) => {
  const person = member("先看過註冊頁的負責人");
  await page.setViewportSize(DESKTOP);
  await page.goto(SIGN_IN_PATH);
  await page.getByRole("link", { name: "前往註冊" }).click();
  await registerCard(page).getByRole("link", { name: "返回登入" }).click();
  await page.getByLabel("電子郵件").fill(person.email);
  await page.getByLabel("密碼", { exact: true }).fill(person.passphrase);
  await page.getByRole("button", { name: "登入", exact: true }).click();
  await expect(page).toHaveURL(pathIs(LANDING_PATH));
  const task = await createConfiguredTask(page, SINGLE_OUTPUT);
  await openFromList(page, task);
  const strip = ["儀表板", "任務列表", `詳情 ${task.name}`];
  await expect.poll(() => tabTitles(page)).toEqual(strip);
  const { idx } = await entry(page);

  // The task list, the dashboard, the register page and the sign-in page: one press each.
  for (let place = idx; place > 0; place -= 1) {
    await press(page, "back");
    await expect(page).toHaveURL(detailUrl(task.id));
    await expect(title(page)).toHaveText(task.name);
    await expect(registerCard(page)).toHaveCount(0);
    expect(await tabTitles(page)).toEqual(strip);
    expect(await activeIndex(page)).toBe(SECOND);
  }
  expect(idx).toBeGreaterThanOrEqual(4);
});

test("[07-02-S94] 輸入網址之後按上一頁", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, admin("輸入網址的管理員"));
  await expect.poll(() => tabTitles(page)).toEqual(["儀表板"]);
  await page.goto(USERS);
  await expect.poll(() => tabTitles(page)).toEqual(["儀表板", "使用者管理"]);

  await page.goBack();

  await expect(page).toHaveURL(pathIs(LANDING_PATH));
  await expect(page.getByRole("heading", { level: 1, name: "儀表板" })).toBeVisible();
  expect(await tabTitles(page)).toEqual(["儀表板", "使用者管理"]);
  expect(await activeIndex(page)).toBe(0);
  await tabs(page).nth(1).click();
  await expect(page).toHaveURL(pathIs(USERS));
});

test("[07-02-S96] 自己的上一個狀態開在另一個頁籤: stays, without a jump", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("同一個概覽的負責人"));
  const task = await createConfiguredTask(page, SINGLE_OUTPUT);
  await openFromList(page, task);
  await chooseInner(page, "工時紀錄");
  await openFromList(page, task);
  await expect(page).toHaveURL(detailUrl(task.id));
  const strip = ["儀表板", "任務列表", `詳情 ${task.name}`, `詳情 ${task.name}`];
  await expect.poll(() => tabTitles(page)).toEqual(strip);
  await tabs(page).nth(FIRST).click();
  await expect(page).toHaveURL(detailUrl(task.id, WORK_LOG_TAB));

  // The task list, its own work log, and its own overview, where the other tab is.
  for (let times = 0; times < 3; times += 1) {
    await press(page, "back");
    await expect(page).toHaveURL(detailUrl(task.id, WORK_LOG_TAB));
    await expect(detailTab(page, "工時紀錄")).toHaveAttribute("aria-selected", "true");
    expect(await tabTitles(page)).toEqual(strip);
    expect(await activeIndex(page)).toBe(FIRST);
  }
  await expect(page.getByText(SWITCHED)).toHaveCount(0);
  await tabs(page).nth(SECOND).click();
  await expect(page).toHaveURL(detailUrl(task.id));
});
