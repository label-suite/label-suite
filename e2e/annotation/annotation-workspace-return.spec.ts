/**
 * From the annotation list into the workspace and back (annotation-workspace-open
 * task 8.4; spec 04-01 §任務資訊卡, §清單檢視狀態往返工作區): which item 「快速繼續」
 * opens, that the list's view goes with the person and comes back with him, and
 * by which ways. Everything is reached by clicking; only the completion state and
 * the search text of a view come from the address: choosing them by hand is
 * annotation-list-search.spec.ts's. The word is in every item, so it hides none. Waits are web-first assertions or expect.poll; there is no fixed sleep.
 */
import type { Browser, Page } from "@playwright/test";

import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import {
  DESKTOP,
  NOT_FOUND_TITLE,
  infoCard,
  listAddress,
  listTable,
  openAnnotationList,
  pageBar,
  signedInPerson,
  type PublishedTask,
} from "../shared/annotation-list-page.ts";
import { doWork } from "../shared/annotation-work.ts";
import {
  crumb,
  currentRow,
  expectPlace,
  nextButton,
  questionText,
  readOwnItems,
  readableTask,
  sampleInAddress,
  workspaceAddress,
  type OwnItem,
} from "../shared/annotation-workspace-page.ts";
import { member, mainNav } from "../shared/task-list-page.ts";
import { setTaskMember } from "../shared/tasks.ts";
import { endRound } from "../shared/round-end.ts";
import { publishRound, startOfficialRun, submitWork } from "../shared/trial-rounds.ts";
import { expectTitles, tab, urlIs } from "../shared/workspace-tabs.ts";

/** The four view states: pending, a search text, 50 a page, the second page. */
const VIEW = "&status=pending&q=%E7%AF%84%E4%BE%8B&limit=50&page=2";
/** How many items the round of {@link openView} lists, and how many of them are submitted. */
const LISTED = 60;
const SUBMITTED = 2;
const VIEW_BAR = `共 ${String(LISTED - SUBMITTED)} 筆 · 第 2 / 2 頁`;

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("往返工作區負責人"));
});

/** Presses 「編輯」 of an item in the list. The id shown is the row's first cell. */
async function edit(page: Page, itemId: string): Promise<void> {
  await listTable(page).locator(`a[href*="sample_id=${itemId}&"]`).click();
}

/** Presses 「快速繼續」 on the task's card. */
async function goOn(page: Page): Promise<void> {
  await infoCard(page).getByRole("link", { name: "快速繼續" }).click();
}

/** Expects the workspace to show `item` everywhere: address, breadcrumb, left column, question. */
async function expectItem(page: Page, item: OwnItem, total: number): Promise<void> {
  await expectPlace(page, item.position, total);
  await expect.poll(() => sampleInAddress(page)).toBe(item.datasetItemId);
  await expect(currentRow(page)).toHaveAttribute("data-dataset-item-id", item.datasetItemId);
  // The question is short enough to be its own summary, so the row's text is the item's.
  await expect(questionText(page)).toHaveText(item.summary ?? "");
}

/** Her tabs, the list's one and the task's one. */
async function expectListAndWorkspace(page: Page, taskName: string): Promise<void> {
  await expectTitles(page, ["儀表板", "標記清單", `標記 ${taskName}`]);
}

/** The item at a place of her own share, from 1. */
function itemAt(items: readonly OwnItem[], position: number): OwnItem {
  const found = items[position - 1];
  if (found === undefined) throw new Error(`Her share has no item ${String(position)}.`);
  return found;
}

/** What {@link openView} opened. */
interface OpenedView {
  /** The annotator's page, on the list. */
  page: Page;
  /** The task and its people. */
  made: PublishedTask;
  /** Her own items, in order. */
  items: OwnItem[];
  /** The list's address with the four view states. */
  address: string;
}

/**
 * The list of an annotator with {@link LISTED} items, two of them submitted, filtered and
 * searched, 50 a page and on the second page: the size and the page are chosen by hand.
 */
async function openView(browser: Browser, leaderPage: Page): Promise<OpenedView> {
  const made = await readableTask(leaderPage, { samples: LISTED });
  const { team, task } = made;
  submitWork(task.id, SUBMITTED, { member: team.annotators[0]! });
  const { page } = await signedInPerson(browser, team.annotators[0]!);
  const items = await readOwnItems(page, { taskId: task.id });
  expect(items).toHaveLength(LISTED);

  await openAnnotationList(
    page,
    listAddress({ taskId: task.id, more: "&status=pending&q=%E7%AF%84%E4%BE%8B" }),
  );
  await pageBar(page).getByRole("combobox", { name: "每頁筆數" }).selectOption("50");
  await pageBar(page).getByRole("button", { name: "下一頁" }).click();
  const address = listAddress({ taskId: task.id, more: VIEW });
  await expectView(page, address);
  return { page, made, items, address };
}

/** Expects the list to show its second page of the pending items, 50 a page. */
async function expectView(page: Page, address: string): Promise<void> {
  await expect(page).toHaveURL(urlIs(address));
  await expect(pageBar(page).getByText(VIEW_BAR)).toBeVisible();
  await expect(pageBar(page).getByRole("combobox", { name: "每頁筆數" })).toHaveValue("50");
  await expect(listTable(page).locator("tbody tr")).toHaveCount(LISTED - SUBMITTED - 50);
  await expect(listTable(page).getByText("待處理", { exact: true })).toHaveCount(
    LISTED - SUBMITTED - 50,
  );
}

test("[04-01-S04] 清單上的快速繼續同行為: it opens the workspace on the latest unfinished item, not the first and not the last", async ({
  browser,
  page,
}) => {
  const { team, task } = await readableTask(page);
  const account = team.annotators[0]!;
  const person = await signedInPerson(browser, account);
  const items = await readOwnItems(person.page, { taskId: task.id });
  await doWork(person.page, { taskId: task.id }, 1, {
    items: [itemAt(items, 10).datasetItemId],
  });
  await openAnnotationList(person.page, listAddress({ taskId: task.id }));

  await goOn(person.page);

  const latest = itemAt(items, 9);
  await expectItem(person.page, latest, 10);
  await expect(person.page).toHaveURL(
    urlIs(workspaceAddress({ taskId: task.id }, latest.datasetItemId)),
  );
});

test("檢視狀態帶進工作區: the four values go along, and the open tab moves to the item just clicked", async ({
  browser,
  page,
}) => {
  const view = await openView(browser, page);
  const { task } = view.made;
  await edit(view.page, itemAt(view.items, 53).datasetItemId);
  await expectItem(view.page, itemAt(view.items, 53), LISTED);
  await tab(view.page, "標記清單").click();
  await expectView(view.page, view.address);

  const clicked = itemAt(view.items, 57);
  await edit(view.page, clicked.datasetItemId);

  await expectItem(view.page, clicked, LISTED);
  await expect(view.page).toHaveURL(
    urlIs(workspaceAddress({ taskId: task.id, more: VIEW }, clicked.datasetItemId)),
  );
  await expectListAndWorkspace(view.page, task.name);
});

test("[04-01-S23] 從工作區返回還原: after moving on a few items the filter, the search, the page size and the page are as they were", async ({
  browser,
  page,
}) => {
  const view = await openView(browser, page);
  await edit(view.page, itemAt(view.items, 53).datasetItemId);
  await expectItem(view.page, itemAt(view.items, 53), LISTED);
  for (const position of [54, 55]) {
    await nextButton(view.page).click();
    await expectItem(view.page, itemAt(view.items, position), LISTED);
  }

  await crumb(view.page, 1).getByRole("link").click();

  await expectView(view.page, view.address);
  await expectListAndWorkspace(view.page, view.made.task.name);
});

test("[04-01-S24] 三條返回路徑都還原: the sidebar, the breadcrumb and the redirect of a task that cannot be found", async ({
  browser,
  page,
}) => {
  const view = await openView(browser, page);
  const { task, team } = view.made;
  const item = itemAt(view.items, 53);
  const enter = async () => {
    await edit(view.page, item.datasetItemId);
    await expectItem(view.page, item, LISTED);
  };

  await enter();
  await mainNav(view.page).getByRole("link", { name: "標記作業" }).click();
  await expectView(view.page, view.address);

  await enter();
  await crumb(view.page, 1).getByRole("link").click();
  await expectView(view.page, view.address);

  await enter();
  setTaskMember(task.id, team.annotators[0]!, { role: "annotator", status: "removed" });
  await view.page.reload();
  await expect(view.page).toHaveURL(urlIs(view.address));
  await expect(view.page.getByRole("heading", { name: NOT_FOUND_TITLE })).toBeVisible();
});

test("[04-01-S18] 麵包屑第二層回帶上下文: back in the list of the same task, role and stage, without the item", async ({
  browser,
  page,
}) => {
  const { team, task } = await readableTask(page);
  const person = await signedInPerson(browser, team.annotators[0]!);
  await doWork(person.page, { taskId: task.id }, 2);
  await endRound(page, task.id);
  await startOfficialRun(page, task.id);
  const official = { taskId: task.id, runType: "official_run" } as const;
  await openAnnotationList(person.page, listAddress(official));
  await goOn(person.page);
  await expect(crumb(person.page, 1)).toHaveText(`${task.name}（正式標記）`);

  await crumb(person.page, 1).getByRole("link").click();

  await expect(person.page).toHaveURL(urlIs(listAddress(official)));
  await expect(infoCard(person.page).getByRole("heading", { name: task.name })).toBeVisible();
  await expect(infoCard(person.page).getByText("正式標記", { exact: true })).toBeVisible();
  await expect(infoCard(person.page).getByRole("link", { name: "快速繼續" })).toBeVisible();
});

test("[04-01-S51] 返回時保留捲動位置: the list stands where it was left", async ({
  browser,
  page,
}) => {
  const { team, task } = await readableTask(page, { samples: 30 });
  const person = await signedInPerson(browser, team.annotators[0]!, { width: 1440, height: 500 });
  const items = await readOwnItems(person.page, { taskId: task.id });
  await openAnnotationList(person.page, listAddress({ taskId: task.id }));
  await expect(listTable(person.page).locator("tbody tr")).toHaveCount(20);
  const scrolled = () => person.page.evaluate(() => window.scrollY);
  const item = itemAt(items, 12);
  // The click scrolls to a row that is out of sight, so it is brought into sight first.
  await listTable(person.page)
    .locator(`a[href*="sample_id=${item.datasetItemId}&"]`)
    .scrollIntoViewIfNeeded();
  await expect.poll(scrolled).toBeGreaterThan(0);
  const before = await scrolled();

  await edit(person.page, item.datasetItemId);
  await expectItem(person.page, item, 30);
  await expect.poll(scrolled).toBe(0);
  await crumb(person.page, 1).getByRole("link").click();

  await expect(person.page).toHaveURL(urlIs(listAddress({ taskId: task.id })));
  await expect.poll(scrolled).toBe(before);
});

test("[04-01-S52] 返回路徑也轉發身分: both identities are still in the list's address, beside the view", async ({
  browser,
  page,
}) => {
  const { team, task } = await readableTask(page);
  const [mine, reviewer] = [team.annotators[0]!, team.reviewer];
  const person = await signedInPerson(browser, mine);
  const [first] = await readOwnItems(person.page, { taskId: task.id });
  const more = `&annotator_id=${mine.id}&reviewer_id=${reviewer.id}&status=pending`;
  await openAnnotationList(person.page, listAddress({ taskId: task.id, more }));
  await edit(person.page, first!.datasetItemId);
  await expectItem(person.page, first!, 10);
  await expect(person.page).toHaveURL(
    urlIs(workspaceAddress({ taskId: task.id, more }, first!.datasetItemId)),
  );

  await crumb(person.page, 1).getByRole("link").click();

  await expect(person.page).toHaveURL(urlIs(listAddress({ taskId: task.id, more })));
  await expect(listTable(person.page).locator("tbody tr")).toHaveCount(10);
});

/** A state of one of five items: submitted, saved or not begun. */
type State = "submitted" | "saved" | "pending";

/**
 * Five items of one annotator in the given states, the other annotator's all still open;
 * presses 「快速繼續」 and expects the item at `position`.
 */
async function goOnAmongFive(
  browser: Browser,
  leaderPage: Page,
  states: readonly [State, State, State, State, State],
  position: number,
): Promise<void> {
  const { team, task } = await readableTask(leaderPage, { samples: 5 });
  const account = team.annotators[0]!;
  const person = await signedInPerson(browser, account);
  const items = await readOwnItems(person.page, { taskId: task.id });
  for (const [state, status] of [
    ["submitted", "submitted"],
    ["saved", "draft"],
  ] as const) {
    const named = items
      .filter((_, index) => states[index] === state)
      .map(({ datasetItemId }) => datasetItemId);
    if (named.length > 0) {
      await doWork(person.page, { taskId: task.id }, named.length, { status, items: named });
    }
  }
  const prepared = await readOwnItems(person.page, { taskId: task.id });
  expect(prepared.map(({ status }) => status)).toEqual(states);
  await openAnnotationList(person.page, listAddress({ taskId: task.id }));

  await goOn(person.page);

  await expectItem(person.page, itemAt(items, position), 5);
  await expect(person.page).toHaveURL(
    urlIs(workspaceAddress({ taskId: task.id }, itemAt(items, position).datasetItemId)),
  );
}

test("[04-01-S37] 最新未完成有優先序: the last pending item, the 4th, though the 5th is saved", async ({
  browser,
  page,
}) => {
  await goOnAmongFive(browser, page, ["submitted", "pending", "submitted", "pending", "saved"], 4);
});

test("[04-01-S38] 沒有待處理就取已儲存: the last saved item, the 3rd", async ({
  browser,
  page,
}) => {
  await goOnAmongFive(browser, page, ["submitted", "saved", "saved", "submitted", "submitted"], 3);
});

test("[04-01-S39] 全部做完就回退最後一筆: his 5th item, not the list and not an empty page", async ({
  browser,
  page,
}) => {
  await goOnAmongFive(
    browser,
    page,
    ["submitted", "submitted", "submitted", "submitted", "submitted"],
    5,
  );
});

test("[04-01-S213] 試標的快速繼續只看指定回合: the last of his ten in round 2, not an item of round 1", async ({
  browser,
  page,
}) => {
  const { team, task } = await readableTask(page);
  const account = team.annotators[0]!;
  const person = await signedInPerson(browser, account);
  const first = await readOwnItems(person.page, { taskId: task.id });
  await doWork(person.page, { taskId: task.id }, 10);
  await endRound(page, task.id);
  await publishRound(page, task.id);
  await doWork(person.page, { taskId: task.id }, 10);
  const second = await readOwnItems(person.page, { taskId: task.id });
  expect(second).toHaveLength(10);
  expect(second.every(({ status }) => status === "submitted")).toBe(true);
  const last = itemAt(second, 10);
  expect(first.map(({ datasetItemId }) => datasetItemId)).not.toContain(last.datasetItemId);
  await openAnnotationList(person.page, listAddress({ taskId: task.id }));

  await goOn(person.page);

  await expectItem(person.page, last, 10);
});
