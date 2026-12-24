/**
 * Back and Forward on the annotator's pages, on the real pages against the real
 * backend (change tab-history-back; #1396; spec workspace-tabs 「標記清單換任務
 * 之後按上一頁」, 「沒送出的作答留著」, 「瀏覽紀錄只記頁籤的識別碼」); the task
 * details are in tab-history-back.spec.ts. A journey moves between the tabs
 * inside the app, never by a page load: only there does the browser keep one
 * document. Nothing here is particular to one browser engine.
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
import { carried, entry, press } from "../shared/tab-history.ts";
import { mainNav, member, tabTitles, tabs } from "../shared/task-list-page.ts";
import { setTaskMember } from "../shared/tasks.ts";
import { closeTab, urlIs } from "../shared/workspace-tabs.ts";

test.describe.configure({ timeout: 180_000 });

const CHANGED = "尚未儲存的變更";
const TYPED = "ANSWER-CANARY-1396";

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

test("[07-02-S89] 沒送出的作答留著, two workspaces, and the tab still asks before it closes", async ({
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

test("關閉的確認開著時帶回別的頁籤: the question stays, and its answer still closes", async ({
  browser,
  page: leader,
}) => {
  const { page, second } = await twoWorkspaces(browser, leader);
  const strip = await tabTitles(page);
  await answerBox(page).fill(TYPED);
  await expect(saveState(page)).toHaveText(CHANGED);
  await closeTab(page, second);
  await expect(unsavedDialog(page)).toBeVisible();

  await press(page, "back");

  await expect(unsavedDialog(page)).toBeVisible();
  expect(await tabTitles(page)).toEqual(strip);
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
