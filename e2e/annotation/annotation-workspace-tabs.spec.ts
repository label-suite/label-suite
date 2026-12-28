/**
 * The workspace's tab among the others (annotation-workspace-open task 8.5; spec
 * 07-02 §開啟頁籤與去重, §權限或資料失效, §頁籤的標題; spec 07-01 §進入模組的條件),
 * with the real list and the real workspace. A role taken away meanwhile is
 * written into the database with `setTaskMember`, since no page does it yet.
 *
 * Partial scenarios carry their ID and check this change's half only, as the
 * title says: 07-01-S104 (the annotator in the workspace; in the list it is
 * e2e/app-shell/sidebar-task-roles.spec.ts, the reviewer in the workspace is
 * #1228's) and 07-02-S64 (`Annotate`; the other chips are settled in #782).
 * Waits are web-first assertions or expect.poll; there is no fixed sleep.
 */
import type { Page } from "@playwright/test";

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
  picker,
  signedInPerson,
} from "../shared/annotation-list-page.ts";
import {
  currentRow,
  expectPlace,
  questionCard,
  readOwnItems,
  readableTask,
  sampleColumn,
  workspaceAddress,
  type OwnItem,
} from "../shared/annotation-workspace-page.ts";
import type { TestAccount } from "../shared/accounts.ts";
import { title } from "../shared/task-detail-page.ts";
import { member, mainNav } from "../shared/task-list-page.ts";
import { NEW_PATH, nameField as newTaskName } from "../shared/task-new-page.ts";
import {
  SINGLE_OUTPUT,
  createConfiguredTask,
  nameField as storedTaskName,
  startEdit,
} from "../shared/task-settings.ts";
import { runHelper, setTaskMember } from "../shared/tasks.ts";
import {
  closeTab,
  expectActive,
  expectTitles,
  openOverview,
  panel,
  tab,
  urlIs,
} from "../shared/workspace-tabs.ts";

const LIST = "標記清單";
/** The words of a page the platform's settings close; a lost role never shows them. */
const DENIED_TITLE = "無法開啟標記工作區";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("工作區頁籤負責人"));
});

/** Presses 「編輯」 of an item in the list and waits for its question. */
async function edit(page: Page, item: OwnItem, total: number): Promise<void> {
  await listTable(page).locator(`a[href*="sample_id=${item.datasetItemId}&"]`).click();
  await expectPlace(page, item.position, total);
}

/** The item at a place of her own share, from 1. */
function itemAt(items: readonly OwnItem[], position: number): OwnItem {
  const found = items[position - 1];
  if (found === undefined) throw new Error(`Her share has no item ${String(position)}.`);
  return found;
}

/** Takes the annotator role in `taskId` from `account` and leaves her other roles. */
function loseAnnotatorRole(taskId: string, account: TestAccount): void {
  setTaskMember(taskId, account, { role: "annotator", status: "removed", keepOtherRoles: true });
}

/** Expects 「重開剛關閉的」 to have nothing to reopen. */
async function expectNothingToReopen(page: Page): Promise<void> {
  const menu = await openOverview(page);
  await expect(menu.getByRole("button", { name: "重開剛關閉的" })).toBeDisabled();
}

test("[07-02-S36] 全部關閉後焦點落在被跳過的: the workspace on screen is closed, and the focus is on the first tab with unsaved work", async ({
  browser,
  page,
}) => {
  const { team, task } = await readableTask(page);
  const { page: hers } = await signedInPerson(browser, team.annotators[0]!);
  // The unsaved work is in the two pages that have any today: a new task and a task's settings.
  const draft = await createConfiguredTask(hers, { ...SINGLE_OUTPUT, name: "還沒發布的任務" });
  await mainNav(hers).getByRole("link", { name: "任務管理" }).click();
  await panel(hers).getByRole("link", { name: "新增任務" }).click();
  await expect(hers).toHaveURL(urlIs(NEW_PATH));
  await newTaskName(hers).fill("寫到一半的任務");
  await tab(hers, "任務列表").click();
  await panel(hers).getByRole("link", { name: draft.name }).click();
  await expect(title(hers)).toHaveText(draft.name);
  await hers.getByRole("tab", { name: "設定", exact: true }).click();
  await startEdit(hers, "基本資料");
  await storedTaskName(hers).fill("改到一半的名稱");
  await tab(hers, "任務列表").click();
  await mainNav(hers).getByRole("link", { name: "標記作業" }).click();
  await picker(hers)
    .getByRole("link", { name: `進入 ${task.name}（標記員）` })
    .click();
  await infoCard(hers).getByRole("link", { name: "快速繼續" }).click();
  await expectPlace(hers, 10, 10);
  await closeTab(hers, "儀表板");
  const workspace = `標記 ${task.name}`;
  const settings = `詳情 ${draft.name}`;
  await expectTitles(hers, ["任務列表", LIST, workspace, settings, "新增任務"]);
  await expectActive(hers, workspace);

  await (await openOverview(hers)).getByRole("button", { name: "全部關閉" }).click();

  await expect(hers.getByText("2 個頁籤有未儲存變更，沒有關閉。", { exact: true })).toBeVisible();
  await expectTitles(hers, [settings, "新增任務"]);
  await expect(tab(hers, settings)).toBeFocused();
  await expectActive(hers, settings);
  await expect(storedTaskName(hers)).toHaveValue("改到一半的名稱");
  await expect(questionCard(hers)).toHaveCount(0);
});

test("[07-02-S64] 英文介面的小標籤 (this change's part: the workspace's tab reads Annotate before the same task name)", async ({
  browser,
  page,
}) => {
  const { team, task } = await readableTask(page);
  const { page: hers } = await signedInPerson(browser, team.annotators[0]!);
  await openAnnotationList(hers, listAddress({ taskId: task.id }));
  await infoCard(hers).getByRole("link", { name: "快速繼續" }).click();
  await expectTitles(hers, ["儀表板", LIST, `標記 ${task.name}`]);

  await hers.getByRole("banner").getByTestId("lang-toggle").click();

  await expectTitles(hers, ["Dashboard", "Annotation List", `Annotate ${task.name}`]);
  await expect(tab(hers, `Annotate ${task.name}`).locator("[data-tone]")).toHaveText("Annotate");
});

test("[07-02-S86] 標記工作區失去網址上的角色顯示找不到: also as a reviewer of the task, (1) without a reload and (2) after a reload on another tab", async ({
  browser,
  page,
}) => {
  const { team, task } = await readableTask(page);
  for (const [account, reload] of [
    [team.annotators[0]!, false],
    [team.annotators[1]!, true],
  ] as const) {
    runHelper(["add-members", "--task", task.id, "--member", `${account.email}:reviewer`]);
    const { context, page: hers } = await signedInPerson(browser, account);
    const item = itemAt(await readOwnItems(hers, { taskId: task.id }), 2);
    await openAnnotationList(hers, listAddress({ taskId: task.id }));
    await edit(hers, item, 10);
    const address = workspaceAddress({ taskId: task.id }, item.datasetItemId);
    const titles = ["儀表板", LIST, `標記 ${task.name}`];
    await tab(hers, "儀表板").click();
    await expect(hers).toHaveURL(urlIs("/dashboard/dashboard"));
    if (reload) {
      await hers.reload();
      await expectTitles(hers, titles);
      await expectActive(hers, "儀表板");
    }
    loseAnnotatorRole(task.id, account);

    await tab(hers, `標記 ${task.name}`).click();

    await expect(panel(hers).getByRole("heading", { name: NOT_FOUND_TITLE })).toBeVisible();
    await expect(questionCard(hers)).toHaveCount(0);
    await expect(sampleColumn(hers)).toHaveCount(0);
    await expect(panel(hers)).not.toContainText(item.summary ?? task.name);
    await expect(panel(hers)).not.toContainText(task.name);
    await expect(hers.getByText(DENIED_TITLE)).toHaveCount(0);
    await expect(panel(hers).getByText("審核作業")).toHaveCount(0);
    await expect(hers).toHaveURL(urlIs(address));
    await expectActive(hers, `標記 ${task.name}`);
    await expectTitles(hers, titles);
    await context.close();
  }
});

test("[07-01-S104] 在標記模組裡點標記作業保留目前的任務 ((2) 標記員在標記工作區)", async ({
  browser,
  page,
}) => {
  const { team, task } = await readableTask(page, { samples: 45 });
  const [mine, reviewer] = [team.annotators[0]!, team.reviewer];
  const { page: hers } = await signedInPerson(browser, mine);
  const item = itemAt(await readOwnItems(hers, { taskId: task.id }), 23);
  const address = listAddress({
    taskId: task.id,
    more: `&annotator_id=${mine.id}&reviewer_id=${reviewer.id}&status=pending&q=%E7%AF%84%E4%BE%8B&page=2`,
  });
  await openAnnotationList(hers, address);
  await expect(pageBar(hers).getByText("共 45 筆 · 第 2 / 3 頁")).toBeVisible();
  await edit(hers, item, 45);
  const titles = ["儀表板", LIST, `標記 ${task.name}`];
  await expectTitles(hers, titles);

  await mainNav(hers).getByRole("link", { name: "標記作業" }).click();

  await expect(hers).toHaveURL(urlIs(address));
  await expect(infoCard(hers).getByRole("heading", { name: task.name })).toBeVisible();
  await expect(pageBar(hers).getByText("共 45 筆 · 第 2 / 3 頁")).toBeVisible();
  await expect(picker(hers)).toHaveCount(0);
  await expectTitles(hers, titles);
  await expectActive(hers, LIST);
});

test("真的清單與工作區只有一個頁籤: from the second item, clicking the fifth in the list shows the fifth in the same tab", async ({
  browser,
  page,
}) => {
  const { team, task } = await readableTask(page);
  const { page: hers } = await signedInPerson(browser, team.annotators[0]!);
  const items = await readOwnItems(hers, { taskId: task.id });
  await openAnnotationList(hers, listAddress({ taskId: task.id }));
  await edit(hers, itemAt(items, 2), 10);
  await tab(hers, LIST).click();

  await edit(hers, itemAt(items, 5), 10);

  const fifth = itemAt(items, 5).datasetItemId;
  await expect(currentRow(hers)).toHaveAttribute("data-dataset-item-id", fifth);
  await expect(hers).toHaveURL(urlIs(workspaceAddress({ taskId: task.id }, fifth)));
  await expectTitles(hers, ["儀表板", LIST, `標記 ${task.name}`]);
  await expectActive(hers, `標記 ${task.name}`);
});

test("在這個頁籤上重新整理算剛進來: without the role a reload goes to the list, which says not found, and the workspace's tab is gone", async ({
  browser,
  page,
}) => {
  const { team, task } = await readableTask(page);
  const account = team.annotators[0]!;
  const { page: hers } = await signedInPerson(browser, account);
  const items = await readOwnItems(hers, { taskId: task.id });
  await openAnnotationList(hers, listAddress({ taskId: task.id }));
  await edit(hers, itemAt(items, 2), 10);
  loseAnnotatorRole(task.id, account);

  await hers.reload();

  await expect(hers).toHaveURL(urlIs(listAddress({ taskId: task.id })));
  await expect(panel(hers).getByRole("heading", { name: NOT_FOUND_TITLE })).toBeVisible();
  await expectTitles(hers, ["儀表板", LIST]);
  await expectNothingToReopen(hers);
});

test("導回之後沒有打不開的頁籤: a workspace opened by its address that cannot be shown goes back to the open list and leaves nothing to reopen", async ({
  browser,
  page,
}) => {
  const { team, task } = await readableTask(page);
  const account = team.annotators[0]!;
  const { page: hers } = await signedInPerson(browser, account);
  const items = await readOwnItems(hers, { taskId: task.id });
  await openAnnotationList(hers, listAddress({ taskId: task.id }));
  await expect(infoCard(hers)).toBeVisible();
  loseAnnotatorRole(task.id, account);

  await hers.goto(workspaceAddress({ taskId: task.id }, itemAt(items, 2).datasetItemId));

  await expect(hers).toHaveURL(urlIs(listAddress({ taskId: task.id })));
  await expectActive(hers, LIST);
  await expect(panel(hers).getByRole("heading", { name: NOT_FOUND_TITLE })).toBeVisible();
  await expectTitles(hers, ["儀表板", LIST]);
  await expectNothingToReopen(hers);
});
