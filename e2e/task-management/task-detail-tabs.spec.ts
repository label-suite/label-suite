/**
 * The task detail as a workspace tab, on the real routes (task-detail-overview
 * tasks 6.4; design D11): the journey #725 could only walk on the /dev/tabs
 * fixtures (opening from the task list, one tab per view state, switching away
 * and back by the address, the tab kept when access is lost), the arrival end
 * of the task list's and New Task's ways in (03-01, 03-02), and the 07-01 and
 * 07-02 scenarios that need a tab titled with a real task's name.
 *
 * Every journey creates its own account and task and signs in through the
 * real sign-in page. A membership changed while the page is open is written
 * through shared/task_db.py; no journey writes the permission matrix. The
 * stage chips are checked in Chinese only; 07-02-S64 (the English chips) is
 * not claimed here. Waits are web-first assertions or expect.poll.
 */
import type { Page } from "@playwright/test";

import type { TestAccount } from "../shared/accounts.ts";
import { gate } from "../shared/api-stubs.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { LANDING_PATH, pathIs, signIn } from "../shared/fixtures/roles.ts";
import { recordsUpload } from "../shared/fixtures/task-new-datasets.ts";
import {
  DENIED_TITLE,
  countTaskReads,
  detailHref,
  detailTab,
  detailUrl,
  header,
  holdReads,
  openDetail,
  selectTab,
  tabRow,
  title,
} from "../shared/task-detail-page.ts";
import {
  DESKTOP,
  PHONE,
  activeIndex,
  boxOf,
  chooseFilter,
  chooseSort,
  closeTabAt,
  expectAboveBottomNav,
  expectNoOverlap,
  expectNoSideScroll,
  filterButton,
  listHeading,
  listUrl,
  mainNav,
  member,
  openList,
  openOverview,
  rowOf,
  sortButton,
  tabBar,
  tabTitles,
  tabs,
  toast,
} from "../shared/task-list-page.ts";
import {
  action,
  fillStepOne,
  newTaskTab,
  openNew,
  toLabelConfig,
} from "../shared/task-new-page.ts";
import {
  createTask,
  createTasks,
  journeyTag,
  setTaskMember,
  type TestTask,
} from "../shared/tasks.ts";

test.describe.configure({ timeout: 120_000 });

const GOING = "前往任務詳情…";

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});

/** A member leading one task, signed in at `viewport`. */
async function leaderWithTask(
  page: Page,
  viewport = DESKTOP,
): Promise<{ account: TestAccount; task: TestTask }> {
  const account = member("任務詳情頁籤旅程");
  const task = createTask({
    creator: account,
    name: `客服對話意圖標記 ${journeyTag()}`,
    members: [{ account, role: "project_leader" }],
  });
  await page.setViewportSize(viewport);
  await signIn(page, account);
  return { account, task };
}

/** The active workspace tab. */
function activeTab(page: Page) {
  return tabBar(page).getByRole("tab", { selected: true, includeHidden: true });
}

/** From the sidebar, opens the task list in its own tab. */
async function listFromSidebar(page: Page): Promise<void> {
  await mainNav(page).getByRole("link", { name: "任務管理" }).click();
  await expect(listHeading(page)).toBeVisible();
}

/** Expects the strip, the page and the overview menu to hold nothing of `name`. */
async function expectBlankStrip(page: Page, name: string): Promise<void> {
  await expect.poll(() => tabTitles(page)).toEqual(["儀表板"]);
  await expect(page.getByText(name)).toHaveCount(0);
  const menu = await openOverview(page);
  await expect(menu).not.toContainText(name);
  await expect(menu.getByRole("button", { name: "重開剛關閉的" })).toBeDisabled();
}

test.describe("arriving from the task list and New Task", () => {
  test("[03-01-S50] 點任務列進入任務詳情: the notice at the bottom right, then the task's tab, and the notice leaves by itself", async ({
    page,
  }) => {
    const { task } = await leaderWithTask(page);
    await openList(page);

    await rowOf(page, task.name).getByRole("cell").nth(3).click();

    const notice = toast(page).filter({ hasText: GOING });
    await expect(notice).toBeVisible();
    await expect
      .poll(async () => {
        const box = await boxOf(notice);
        return [
          Math.round(DESKTOP.width - (box.x + box.width)),
          Math.round(DESKTOP.height - (box.y + box.height)),
        ];
      })
      .toEqual([24, 24]);
    await expect(title(page)).toHaveText(task.name);
    await expect(page).toHaveURL(detailUrl(task.id));
    await expect(activeTab(page)).toHaveAttribute("title", `詳情 ${task.name}`);
    await expect(notice).toBeHidden({ timeout: 10_000 });
  });

  test("[03-01-S51] 點編輯進入任務詳情, and the same row later switches back to that tab", async ({
    page,
  }) => {
    const { task } = await leaderWithTask(page);
    await listFromSidebar(page);

    await rowOf(page, task.name).getByRole("link", { name: "編輯" }).click();

    await expect(title(page)).toHaveText(task.name);
    await expect(page).toHaveURL(detailUrl(task.id));
    const count = (await tabTitles(page)).length;
    await tabs(page).nth(1).click();
    await expect(listHeading(page)).toBeVisible();
    await rowOf(page, task.name).getByRole("link", { name: task.name }).click();
    await expect(title(page)).toHaveText(task.name);
    await expect.poll(() => tabTitles(page)).toHaveLength(count);
    await expect(activeTab(page)).toHaveAttribute("title", `詳情 ${task.name}`);
  });

  test("[03-01-S67] 手機能完整操作: the list's controls and notice clear of the navigation, then the task detail", async ({
    page,
  }) => {
    const a = member("手機旅程");
    const tag = journeyTag();
    createTasks({
      creator: a,
      name: `手機任務 ${tag}`,
      count: 25,
      members: [{ account: a, role: "project_leader" }],
    });
    await page.setViewportSize(PHONE);
    await signIn(page, a);
    await openList(page);
    const panel = page.getByRole("tabpanel");
    const search = panel.getByRole("searchbox", { name: "搜尋任務名稱、輸出類型、標記階段與狀態" });
    await search.fill(tag);
    await expect(page).toHaveURL(listUrl(`?keyword=${tag}`));
    await chooseFilter(page, "輸出類型", "單一標籤");
    await chooseFilter(page, "標記階段", "試標");
    await panel.getByRole("button", { name: "清除標記階段篩選" }).click();
    await chooseFilter(page, "狀態", "草稿");
    await chooseSort(page, "任務名稱：筆劃多到少");
    await expect(page).toHaveURL(
      listUrl(`?keyword=${tag}&output_type=single_label&status=draft&sort=task_name.desc`),
    );
    await panel.getByRole("button", { name: "下一頁" }).click();
    await expect(page.getByRole("navigation", { name: "分頁" }).getByText(/^共 \d+ 筆/)).toHaveText(
      "共 25 筆 · 第 2 / 2 頁",
    );
    const controls = [
      search,
      filterButton(page, "輸出類型"),
      filterButton(page, "標記階段"),
      filterButton(page, "狀態"),
      sortButton(page),
      panel.getByRole("link", { name: "新增任務" }),
    ];
    for (const control of controls) await expectAboveBottomNav(page, control);
    await expectAboveBottomNav(page, page.getByRole("navigation", { name: "分頁" }));
    await page.evaluate(() => {
      window.scrollTo(0, 0);
    });
    await expectNoOverlap(controls);
    await expectNoSideScroll(page);

    await rowOf(page, `手機任務 ${tag} 05`).getByRole("cell").nth(3).click();

    const notice = toast(page).filter({ hasText: GOING });
    await expect(notice).toBeVisible();
    const box = await boxOf(notice);
    const nav = await boxOf(mainNav(page));
    expect(box.y + box.height).toBeLessThanOrEqual(nav.y);
    await expect(title(page)).toHaveText(`手機任務 ${tag} 05`);
    await expect(tabRow(page)).toBeVisible();
    await expectNoSideScroll(page);
  });

  test("[03-02-S203] 建立成功後前往任務詳情: the task's tab and header, and no New Task tab", async ({
    page,
  }) => {
    const name = `新建任務 ${journeyTag()}`;
    await page.setViewportSize(DESKTOP);
    await signIn(page, member("建立後前往旅程"));
    await openNew(page);
    await fillStepOne(page, recordsUpload(10), name);
    await toLabelConfig(page);
    await action(page, "下一步").click();
    await expect(page.getByRole("heading", { level: 2, name: "啟動設定" })).toBeVisible();
    await page.getByRole("spinbutton", { name: "每回合抽樣筆數" }).fill("1");
    await action(page, "下一步").click();
    await expect(page.getByRole("heading", { level: 2, name: "標記說明" })).toBeVisible();

    await action(page, "建立任務").click();

    await expect(title(page)).toHaveText(name);
    await expect(page).toHaveURL(/\/task-management\/task-detail\?task_id=[0-9a-f-]{36}$/);
    await expect(activeTab(page)).toHaveAttribute("title", `詳情 ${name}`);
    await expect(newTaskTab(page)).toHaveCount(0);
    await expect(header(page).getByText("草稿", { exact: true })).toBeVisible();
  });
});

test.describe("one tab per view state", () => {
  test("工作頁籤的旅程 (#725 on the real route): dedupe, restore by the address, and the tab kept when access is lost", async ({
    page,
  }) => {
    const { account, task } = await leaderWithTask(page);
    await listFromSidebar(page);
    await rowOf(page, task.name).getByRole("link", { name: task.name }).click();
    await expect(title(page)).toHaveText(task.name);
    await expect.poll(() => tabTitles(page)).toEqual(["儀表板", "任務列表", `詳情 ${task.name}`]);

    // The same view state again switches to the open tab.
    await tabs(page).nth(1).click();
    await rowOf(page, task.name).getByRole("link", { name: task.name }).click();
    await expect.poll(() => activeIndex(page)).toBe(2);
    await expect.poll(() => tabTitles(page)).toHaveLength(3);

    // 切回頁籤時依網址還原分頁, reading the task again.
    await selectTab(page, "標記結果");
    await tabs(page).nth(0).click();
    await expect(page).toHaveURL(pathIs(LANDING_PATH));
    const reads = countTaskReads(page, task.id);
    await tabs(page).nth(2).click();
    await expect(page).toHaveURL(detailUrl(task.id, "&tab=annotation-results"));
    await expect(detailTab(page, "標記結果")).toHaveAttribute("aria-selected", "true");
    // The development build's StrictMode may read twice on the remount; a read happened either way.
    await expect.poll(reads).toBeGreaterThanOrEqual(1);

    // 切回頁籤時重新檢查: access lost while away shows the denied panel; the tab stays.
    await tabs(page).nth(0).click();
    await expect(page).toHaveURL(pathIs(LANDING_PATH));
    setTaskMember(task.id, account, { role: "annotator", status: "active" });
    await tabs(page).nth(2).click();
    await expect(page.getByRole("heading", { level: 2, name: DENIED_TITLE })).toBeVisible();
    await expect.poll(() => tabTitles(page)).toHaveLength(3);
    await expect.poll(() => activeIndex(page)).toBe(2);
  });

  test("階段小標跟著網址的階段: official, r2 and none are three tabs with the task's name", async ({
    page,
  }) => {
    const { task } = await leaderWithTask(page);

    await openDetail(page, task.id, task.name, "&ap_stage=official");
    await openDetail(page, task.id, task.name, "&ap_stage=r2");
    await openDetail(page, task.id, task.name);

    await expect
      .poll(() => tabTitles(page))
      .toEqual(["儀表板", `正式 ${task.name}`, `試標 R2 ${task.name}`, `詳情 ${task.name}`]);
  });

  test("名稱讀不到時退回任務編號, then the task's name", async ({ page }) => {
    const { task } = await leaderWithTask(page);
    const held = gate();
    await holdReads(page, task.id, held);

    await page.goto(detailHref(task.id));

    await expect(activeTab(page)).toHaveAttribute("title", `詳情 ${task.id}`);
    held.open();
    await expect(activeTab(page)).toHaveAttribute("title", `詳情 ${task.name}`);
  });

  test("任務詳情的瀏覽器標題 in Chinese and English, never the task's name", async ({ page }) => {
    const { task } = await leaderWithTask(page);

    await openDetail(page, task.id, task.name);
    await expect(page).toHaveTitle("Label Suite — 任務詳情");

    await page.getByRole("banner").getByTestId("lang-toggle").click();
    await expect(page).toHaveTitle("Label Suite — Task Detail");
  });

  test("[07-01-S11] 在任務詳情頁時任務管理是目前位置", async ({ page }) => {
    const { task } = await leaderWithTask(page);

    await openDetail(page, task.id, task.name);

    const current = mainNav(page).locator('[aria-current="page"]');
    await expect(current).toHaveCount(1);
    await expect(current).toHaveAccessibleName("任務管理");
  });

  test("[07-02-S25] 上一頁只在同一個頁籤內移動: two Backs walk the sub-tabs, the third stays in the tab", async ({
    page,
  }) => {
    const { task } = await leaderWithTask(page);
    await listFromSidebar(page);
    await rowOf(page, task.name).getByRole("link", { name: task.name }).click();
    await expect(title(page)).toHaveText(task.name);
    await closeTabAt(page, 1);
    await expect.poll(() => tabTitles(page)).toEqual(["儀表板", `詳情 ${task.name}`]);
    await selectTab(page, "設定");
    await selectTab(page, "標記進度");

    await page.goBack();
    await expect(detailTab(page, "設定")).toHaveAttribute("aria-selected", "true");
    await page.goBack();
    await expect(detailTab(page, "概覽")).toHaveAttribute("aria-selected", "true");
    await expect(page).toHaveURL(detailUrl(task.id));
    await page.goBack();

    await expect.poll(() => activeIndex(page)).toBe(1);
    await expect.poll(() => tabTitles(page)).toEqual(["儀表板", `詳情 ${task.name}`]);
    await expect(title(page)).toHaveText(task.name);
  });
});

test.describe("signing out clears the strip", () => {
  test("[07-02-S23] 登出後下一位從空白開始", async ({ page }) => {
    const { task } = await leaderWithTask(page);
    await openDetail(page, task.id, task.name);
    await expect(activeTab(page)).toHaveAttribute("title", `詳情 ${task.name}`);

    await page.getByRole("banner").getByRole("button", { name: "登出" }).click();
    await expect(page).toHaveURL(pathIs("/account/login"));
    await signIn(page, member("下一位"));

    await expectBlankStrip(page, task.name);
  });

  test("[07-02-S24] 登入狀態失效後頁籤清空", async ({ page, context }) => {
    const { account, task } = await leaderWithTask(page);
    await openDetail(page, task.id, task.name);
    await expect(activeTab(page)).toHaveAttribute("title", `詳情 ${task.name}`);

    await context.clearCookies();
    await mainNav(page).getByRole("link", { name: "儀表板" }).click();
    await expect(page).toHaveURL(pathIs("/account/login"));
    await signIn(page, account);

    await expectBlankStrip(page, task.name);
  });
});
