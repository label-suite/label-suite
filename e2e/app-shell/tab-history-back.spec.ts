/**
 * Back and Forward with several workspace tabs open, on the real pages against
 * the real backend (change tab-history-back; #1396; spec workspace-tabs 「上一頁
 * 與下一頁只走自己頁籤的紀錄」, 「不屬於自己頁籤的紀錄留在原地」). A journey moves
 * between the tabs inside the app, never by a page load: only there does the
 * browser keep one document. The shell keeps the router, and every listener
 * after its own, from hearing of an entry of another tab, so a step waits for
 * the entry itself: its place in the history. Nothing here is particular to
 * one browser engine, and there is no fixed sleep.
 */
import type { Browser, Page } from "@playwright/test";

import type { TestAccount } from "../shared/accounts.ts";
import { OUTPUTS, answeringTask, questions } from "../shared/annotation-answering.ts";
import {
  ENTRY_QUERY,
  LIST_PATH as ANNOTATION_LIST,
  infoCard,
  picker,
  publishedTask,
  signedInPerson,
} from "../shared/annotation-list-page.ts";
import {
  answerBlock,
  discardButton,
  keepButton,
  nextButton,
  openToAnswer,
  readOwnItems,
  sampleInAddress,
  saveState,
  unsavedDialog,
  workspaceAddress,
} from "../shared/annotation-workspace-page.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { detailTab, detailUrl, title, type DetailTabName } from "../shared/task-detail-page.ts";
import {
  DESKTOP,
  activeIndex,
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
import { setTaskMember, type TestTask } from "../shared/tasks.ts";
import { closeTab, urlIs } from "../shared/workspace-tabs.ts";

test.describe.configure({ timeout: 180_000 });

const WORK_LOG_TAB = "&tab=work-log";
const SWITCHED = "已切換至既有頁籤";
const CHANGED = "尚未儲存的變更";
const TYPED = "ANSWER-CANARY-1396";

/** Where the browser stands in its history, and whose entry it is. */
interface Entry {
  /** The entry's place. */
  idx: number;
  /** The tab it belongs to. */
  tabId: string;
}

/** What the current entry carries. */
function carried(page: Page): Promise<Record<string, unknown>> {
  return page.evaluate(() => ({ ...(history.state as Record<string, unknown>) }));
}

async function entry(page: Page): Promise<Entry> {
  const { idx, tabId } = await carried(page);
  return { idx: Number(idx), tabId: String(tabId) };
}

/** Presses Back or Forward; done once the browser stands there and the entry is the active tab's. */
async function press(page: Page, way: "back" | "forward"): Promise<void> {
  const before = await entry(page);
  await (way === "back" ? page.goBack() : page.goForward());
  await expect
    .poll(() => entry(page))
    .toEqual({ idx: before.idx + (way === "back" ? -1 : 1), tabId: before.tabId });
}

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

test("同種兩個頁籤按上一頁: its own step first, then nothing changes any more", async ({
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

test("別的頁籤的紀錄不動到打到一半的字, and 下一頁也是同一條規則", async ({ page }) => {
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

test("同一個任務的兩個頁籤: neither moves", async ({ page }) => {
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

test("已關閉的頁籤不會回來", async ({ page }) => {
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

test("重新整理之後按上一頁", async ({ page }) => {
  const tasks = await twoTasks(page);
  await visitFirst(page, tasks);
  await page.reload();
  await expect(inviteField(page)).toBeVisible();

  await press(page, "back");

  await expectOnSecond(page, tasks);
});

test("標記清單換任務之後按上一頁: the same tab is back at the tasks to pick", async ({
  browser,
  page,
}) => {
  await signIn(page, member("標記清單的負責人"));
  const { team, task } = await publishedTask(page);
  const person = await signedInPerson(browser, team.annotators[0]!);
  await person.page.goto(`${ANNOTATION_LIST}${ENTRY_QUERY}`);
  await picker(person.page)
    .getByRole("link", { name: `進入 ${task.name}（標記員）` })
    .click();
  await expect(infoCard(person.page).getByRole("heading", { name: task.name })).toBeVisible();
  const strip = await tabTitles(person.page);

  await press(person.page, "back");

  await expect(person.page).toHaveURL(urlIs(`${ANNOTATION_LIST}${ENTRY_QUERY}`));
  await expect(picker(person.page)).toBeVisible();
  expect(await tabTitles(person.page)).toEqual(strip);
});

/** An annotator with the workspaces of two tasks open; the entry before the second's is the first's. */
interface TwoWorkspaces {
  page: Page;
  account: TestAccount;
  /** The tab titles of the two. */
  first: string;
  second: string;
}

const answerBox = (page: Page) =>
  answerBlock(page, "自由文字").getByRole("textbox", { name: "請用一句話摘要" });

async function twoWorkspaces(browser: Browser, leaderPage: Page): Promise<TwoWorkspaces> {
  await signIn(leaderPage, member("兩個工作區的負責人"));
  const work = { outputs: [OUTPUTS.freeText], records: questions(4) };
  const one = await answeringTask(leaderPage, { name: "甲的作答", ...work });
  const account = one.team.annotators[0]!;
  const two = await answeringTask(leaderPage, {
    name: "乙的作答",
    ...work,
    beforeRound: async (made) => {
      setTaskMember(made.id, account, { role: "annotator", status: "active" });
    },
  });
  const { page } = await signedInPerson(browser, account);
  for (const { task } of [one, two]) {
    const [item] = await readOwnItems(page, { taskId: task.id });
    await openToAnswer(page, workspaceAddress({ taskId: task.id }, item!.datasetItemId));
  }
  const titles = { first: `標記 ${one.task.name}`, second: `標記 ${two.task.name}` };
  const strip = await tabTitles(page);
  const at = (name: string) => tabs(page).nth(strip.indexOf(name));
  // From here on one document: the first's workspace, the dashboard after it, and the second's instead.
  await at(titles.first).click();
  await expect(answerBox(page)).toBeVisible();
  await mainNav(page).getByRole("link", { name: "儀表板" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "儀表板" })).toBeVisible();
  await at(titles.second).click();
  await expect(answerBox(page)).toBeVisible();
  return { page, account, ...titles };
}

test("沒送出的作答留著, and the tab still asks before it closes", async ({
  browser,
  page: leader,
}) => {
  const { page, second } = await twoWorkspaces(browser, leader);
  const strip = await tabTitles(page);
  const address = page.url();
  await answerBox(page).fill(TYPED);
  await expect(saveState(page)).toHaveText(CHANGED);

  await press(page, "back");

  expect(page.url()).toBe(address);
  await expect(answerBox(page)).toHaveValue(TYPED);
  // The answers are kept beside the page, so only the focus tells that it was not drawn anew.
  await expect(answerBox(page)).toBeFocused();
  await expect(saveState(page)).toHaveText(CHANGED);
  expect(await tabTitles(page)).toEqual(strip);
  await closeTab(page, second);
  await expect(unsavedDialog(page)).toBeVisible();
  await keepButton(page).click();
  await expect(answerBox(page)).toHaveValue(TYPED);
  await closeTab(page, second);
  await discardButton(page).click();
  await expect.poll(() => tabTitles(page)).toEqual(strip.filter((each) => each !== second));
});

test("瀏覽紀錄只記頁籤的識別碼", async ({ browser, page: leader }) => {
  const { page, account, first, second } = await twoWorkspaces(browser, leader);
  const strip = await tabTitles(page);
  await answerBox(page).fill(TYPED);
  await expect(saveState(page)).toHaveText(CHANGED);

  const expectOnlyTheId = async (): Promise<string> => {
    const state = await carried(page);
    const routers = ["usr", "key", "idx", "masked"];
    expect(Object.keys(state).filter((key) => !routers.includes(key))).toEqual(["tabId"]);
    expect(state.tabId).toMatch(/^[0-9a-f-]{36}$/);
    const text = JSON.stringify(state);
    for (const secret of [TYPED, account.email, account.name, "甲的作答", "乙的作答"]) {
      expect(text).not.toContain(secret);
    }
    return String(state.tabId);
  };
  const ofSecond = await expectOnlyTheId();

  await tabs(page).nth(strip.indexOf(first)).click();
  await expect(answerBox(page)).toBeVisible();
  await expect.poll(async () => (await entry(page)).tabId).not.toBe(ofSecond);
  await expectOnlyTheId();

  await tabs(page).nth(strip.indexOf(second)).click();
  await expect(answerBox(page)).toHaveValue(TYPED);
  const item = sampleInAddress(page);
  await nextButton(page).click();
  await expect.poll(() => sampleInAddress(page)).not.toBe(item);
  await expect.poll(async () => (await entry(page)).tabId).toBe(ofSecond);
  await expectOnlyTheId();
});
