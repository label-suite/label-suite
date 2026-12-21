/**
 * The task list when the real permission matrix closes 「檢視任務列表」 (spec
 * task-list 「沒有會被切到的任務列表頁籤時那一格關掉就帶回儀表板」, 「已開著的任務
 * 列表頁籤在那一格關掉後換成無權限畫面」; tasks 8.2). The cell is closed through
 * the real role settings page by a second administrator device; a missing row,
 * which no API can produce, is written by shared/task_db.py. The cell gates
 * every journey that opens the task list, so this file runs in its own
 * Playwright project after every other journey (playwright.config.ts), one
 * journey after another, and every journey puts the cells back.
 */
import type { Browser, Locator, Page, Response } from "@playwright/test";

import type { TestAccount } from "../shared/accounts.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { LANDING_PATH, pathIs, signIn, signedInDevice } from "../shared/fixtures/roles.ts";
import { signInDrawnClickable } from "../shared/sidebar-roles.ts";
import {
  BLOCKED_DESCRIPTION,
  BLOCKED_TITLE,
  DATASET_NOTICE,
  DESKTOP,
  LIST_PATH,
  PHONE,
  VIEW_NOTICE,
  activeIndex,
  admin,
  boxOf,
  closeTabAt,
  expectNoSideScroll,
  listHeading,
  listUrl,
  mainNav,
  member,
  openList,
  rowOf,
  tabTitles,
  tabs,
} from "../shared/task-list-page.ts";
import {
  createTask,
  dropCell,
  journeyTag,
  restoreCell,
  setCellOnRoleSettings,
  showTask,
  type TestTask,
} from "../shared/tasks.ts";

test.describe.configure({ mode: "serial", timeout: 120_000 });

const KEY = "task.list.view";
const MEMBER_CELL = "平台成員 × 檢視任務列表";
const ADMIN_CELL = "系統管理員 × 檢視任務列表";

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
  // Whatever happened, the next journey (and every later run) starts with both cells open.
  restoreCell("user", KEY);
  restoreCell("super_admin", KEY);
});

/** Closes (or opens) `cell` through the role settings page of a separate administrator device. */
async function setCell(browser: Browser, cell: string, allowed: boolean): Promise<void> {
  const { context, page } = await signedInDevice(browser, admin("矩陣管理員"), {
    viewport: { width: 1470, height: 900 },
  });
  await setCellOnRoleSettings(page, cell, allowed);
  await context.close();
}

/** A member with one task they annotate, signed in on a desktop. */
async function memberWithTask(page: Page): Promise<{ account: TestAccount; task: TestTask }> {
  const account = member();
  const task = createTask({
    creator: account,
    name: `矩陣旅程 ${journeyTag()}`,
    members: [{ account, role: "annotator" }],
  });
  await page.setViewportSize(DESKTOP);
  await signIn(page, account);
  return { account, task };
}

/** Records every answer of the list read, to show no task ever came back. */
function listAnswers(page: Page): Response[] {
  const answers: Response[] = [];
  page.on("response", (response) => {
    if (new URL(response.url()).pathname === "/api/v1/tasks") answers.push(response);
  });
  return answers;
}

/** The blocked screen in the tab's content area. */
function blockedScreen(page: Page): Locator {
  return page.locator("section[data-kind='denied']");
}

/** Expects the blocked screen alone: no header, toolbar, table, pagination or task. */
async function expectBlocked(page: Page, task?: TestTask): Promise<void> {
  const card = blockedScreen(page);
  await expect(card.getByRole("heading", { level: 1, name: BLOCKED_TITLE })).toBeVisible();
  await expect(card.getByText(BLOCKED_DESCRIPTION)).toBeVisible();
  await expect(card.getByRole("link", { name: "回儀表板" })).toBeVisible();
  await expect(page.getByRole("search")).toHaveCount(0);
  await expect(page.getByRole("table")).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "分頁" })).toHaveCount(0);
  if (task !== undefined) await expect(page.getByText(task.name)).toHaveCount(0);
}

/** Expects the dashboard with the one-time notice once and no task list tab. */
async function expectSentBack(page: Page, task?: TestTask): Promise<void> {
  await expect(page).toHaveURL(pathIs(LANDING_PATH));
  await expect(page.getByRole("alert").filter({ hasText: VIEW_NOTICE })).toHaveCount(1);
  if (task !== undefined) await expect(page.getByText(task.name)).toHaveCount(0);
}

test.describe("sent back to the dashboard", () => {
  test("[03-01-S04] 那一格關掉就進不來 (a platform member from the sidebar)", async ({
    page,
    browser,
  }) => {
    const { task } = await memberWithTask(page);
    const answers = listAnswers(page);
    await setCell(browser, MEMBER_CELL, false);

    await mainNav(page).getByRole("link", { name: "任務管理" }).click();

    await expectSentBack(page, task);
    expect(await tabTitles(page)).toEqual(["儀表板"]);
    expect(answers.every((response) => response.status() === 403)).toBe(true);
    await expect(page.getByText(/共 \d+ 筆/)).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "儀表板" })).toBeVisible();
    await expect(page.getByText(VIEW_NOTICE)).toHaveCount(0);
    expect(new URL(page.url()).search).toBe("");
  });

  test("[03-01-S04] 那一格關掉就進不來 (a system administrator by the address)", async ({
    page,
    browser,
  }) => {
    const boss = admin();
    const task = createTask({ creator: boss, name: `全平台任務 ${journeyTag()}` });
    await page.setViewportSize(DESKTOP);
    await signIn(page, boss);
    const answers = listAnswers(page);
    await setCell(browser, ADMIN_CELL, false);

    await page.goto(LIST_PATH);

    await expectSentBack(page, task);
    expect(answers.every((response) => response.status() === 403)).toBe(true);
    expect(await tabTitles(page)).not.toContain("任務列表");
  });

  test("[03-01-S05] 那一格缺列也進不來", async ({ page }) => {
    const { task } = await memberWithTask(page);
    const answers = listAnswers(page);
    dropCell("user", KEY);

    await mainNav(page).getByRole("link", { name: "任務管理" }).click();

    await expectSentBack(page, task);
    expect(answers.every((response) => response.status() === 403)).toBe(true);
    expect(await tabTitles(page)).toEqual(["儀表板"]);
  });

  test("資料集分析被擋下又失去檢視任務列表時只顯示一句 (the list end of 07-03-S10)", async ({
    page,
    browser,
  }) => {
    await page.setViewportSize(DESKTOP);
    // 資料集分析 is drawn clickable for a project lead, who is no longer one by the click.
    await signInDrawnClickable(page, "project_leader");
    await setCell(browser, MEMBER_CELL, false);

    await mainNav(page).getByRole("link", { name: "資料集分析" }).click();

    await expectSentBack(page);
    await expect(page.getByText(DATASET_NOTICE)).toHaveCount(0);
    await expect(blockedScreen(page)).toHaveCount(0);
  });

  test("[03-01-S77] 只開著帶條件的頁籤時點側欄被帶回儀表板", async ({ page, browser }) => {
    const { task } = await memberWithTask(page);
    await openList(page, "?status=draft");
    await tabs(page).nth(0).click();
    await expect(page).toHaveURL(pathIs(LANDING_PATH));
    await setCell(browser, MEMBER_CELL, false);

    await mainNav(page).getByRole("link", { name: "任務管理" }).click();

    await expectSentBack(page, task);
    await expect.poll(() => tabTitles(page)).toEqual(["儀表板", "任務列表"]);
  });

  test("[03-01-S78] 之後切回帶條件的頁籤顯示無權限畫面", async ({ page, browser }) => {
    const { task } = await memberWithTask(page);
    await openList(page, "?status=draft");
    await tabs(page).nth(0).click();
    await setCell(browser, MEMBER_CELL, false);
    await mainNav(page).getByRole("link", { name: "任務管理" }).click();
    await expectSentBack(page, task);

    await tabs(page).nth(1).click();

    await expectBlocked(page, task);
    await expect(page).toHaveURL(listUrl("?status=draft"));
    await expect.poll(() => tabTitles(page)).toEqual(["儀表板", "任務列表"]);
  });
});

test.describe("an open tab turns into the blocked screen", () => {
  for (const how of ["the tab", "the sidebar"] as const) {
    test(`[03-01-S69] 切回失權的任務列表頁籤 (by ${how})`, async ({ page, browser }) => {
      const { task } = await memberWithTask(page);
      await openList(page);
      await tabs(page).nth(0).click();
      await setCell(browser, MEMBER_CELL, false);

      if (how === "the tab") await tabs(page).nth(1).click();
      else await mainNav(page).getByRole("link", { name: "任務管理" }).click();

      await expectBlocked(page, task);
      await expect(page).toHaveURL(listUrl());
      await expect.poll(() => tabTitles(page)).toEqual(["儀表板", "任務列表"]);
      await expect.poll(() => activeIndex(page)).toBe(1);
      await blockedScreen(page).getByRole("link", { name: "回儀表板" }).click();
      await expect(page).toHaveURL(pathIs(LANDING_PATH));
    });
  }

  test("[07-02-S26] 切回時沒有權限", async ({ page, browser }) => {
    const { task } = await memberWithTask(page);
    await openList(page);
    await tabs(page).nth(0).click();
    await setCell(browser, MEMBER_CELL, false);

    await tabs(page).nth(1).click();

    await expectBlocked(page, task);
    await expect.poll(() => tabTitles(page)).toEqual(["儀表板", "任務列表"]);
  });

  test("[07-02-S28] 切回已載入過的頁籤時發現失去權限", async ({ page, browser }) => {
    const { task } = await memberWithTask(page);
    await openList(page);
    await expect(rowOf(page, task.name)).toBeVisible();
    await tabs(page).nth(0).click();
    await setCell(browser, MEMBER_CELL, false);
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/api/v1/tasks?**", async (route) => {
      await held;
      await route.fallback();
    });

    await tabs(page).nth(1).click();

    // The last content shows first, while the check is under way.
    await expect(rowOf(page, task.name)).toBeVisible();
    release();
    await expectBlocked(page, task);
    await expect.poll(() => tabTitles(page)).toEqual(["儀表板", "任務列表"]);
  });

  test("[07-02-S29] 不主動推播權限變更", async ({ page, browser }) => {
    const { task } = await memberWithTask(page);
    await openList(page);
    await tabs(page).nth(0).click();
    await setCell(browser, MEMBER_CELL, false);
    await tabs(page).nth(1).click();
    await expectBlocked(page, task);
    const answers = listAnswers(page);

    await setCell(browser, MEMBER_CELL, true);
    // What a background refresh would listen to: the window regaining focus and coming back online.
    await page.evaluate(() => {
      window.dispatchEvent(new Event("focus"));
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("online"));
    });

    await expectBlocked(page, task);
    expect(answers).toHaveLength(0);
    await expect.poll(() => tabTitles(page)).toEqual(["儀表板", "任務列表"]);
    await tabs(page).nth(0).click();
    await tabs(page).nth(1).click();
    await expect(rowOf(page, task.name)).toBeVisible();
  });

  test("[07-02-S80] 多個頁籤同時失效", async ({ page, browser }) => {
    const { task } = await memberWithTask(page);
    await openList(page);
    await openList(page, "?status=draft");
    await tabs(page).nth(0).click();
    await setCell(browser, MEMBER_CELL, false);

    await tabs(page).nth(1).click();
    await expectBlocked(page, task);
    await tabs(page).nth(2).click();
    await expectBlocked(page, task);
    await expect(page).toHaveURL(listUrl("?status=draft"));

    await closeTabAt(page, 2);
    await expect.poll(() => tabTitles(page)).toEqual(["儀表板", "任務列表"]);
    await tabs(page).nth(1).click();
    await expectBlocked(page, task);
  });

  test("[03-01-S06] 系統管理員的全平台範圍也要過那一格 (the confirmed delete)", async ({
    page,
    browser,
  }) => {
    const boss = admin();
    const task = createTask({ creator: boss, name: `管理員草稿 ${journeyTag()}` });
    await page.setViewportSize(DESKTOP);
    await signIn(page, boss);
    await openList(page, `?keyword=${task.name.split(" ")[1] ?? ""}`);
    await rowOf(page, task.name).getByRole("button", { name: "刪除" }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toBeVisible();
    await setCell(browser, ADMIN_CELL, false);
    const deletes: Response[] = [];
    page.on("response", (response) => {
      if (response.request().method() === "DELETE") deletes.push(response);
    });

    await dialog.getByRole("button", { name: "刪除" }).click();

    await expectBlocked(page, task);
    await expect(dialog).toHaveCount(0);
    expect(deletes.map((response) => response.status())).toEqual([403]);
    expect(showTask(task.id)).toEqual(
      expect.objectContaining({ archived: false, status: "draft" }),
    );
    await expect(page.getByText("任務已移至封存")).toHaveCount(0);
  });
});

test.describe("頁籤內的無權限畫面", () => {
  for (const [label, viewport] of [
    ["1470", DESKTOP],
    ["390", PHONE],
  ] as const) {
    test(`頁籤內的無權限畫面（${label}）：只有一張卡、按鈕不超出卡片、在底部導覽之上，頁籤沒有關閉`, async ({
      page,
      browser,
    }) => {
      const { task } = await memberWithTask(page);
      await page.setViewportSize(viewport);
      await openList(page);
      await setCell(browser, MEMBER_CELL, false);

      await page.reload();

      await expectBlocked(page, task);
      const card = await boxOf(blockedScreen(page));
      const back = await boxOf(blockedScreen(page).getByRole("link", { name: "回儀表板" }));
      expect(back.x).toBeGreaterThanOrEqual(card.x);
      expect(back.x + back.width).toBeLessThanOrEqual(card.x + card.width);
      await expect(page.getByRole("tabpanel").locator("section")).toHaveCount(1);
      if (viewport === PHONE) {
        const main = await boxOf(page.getByRole("main"));
        expect(card.width).toBeGreaterThan(main.width - 48);
        const nav = await boxOf(mainNav(page));
        expect(back.y + back.height).toBeLessThanOrEqual(nav.y);
        await expect(page.getByRole("button", { name: /已開啟 \d+ 頁/ })).toBeVisible();
      } else {
        await expect(page.getByRole("tab", { name: "任務列表", selected: true })).toBeVisible();
      }
      await expectNoSideScroll(page);
    });
  }

  test("頁籤內的無權限畫面（1470）：只開著帶條件的頁籤時點側欄停在儀表板、頁籤數不變；再點那個頁籤先出現上次的列表、重查後換成無權限畫面", async ({
    page,
    browser,
  }) => {
    const { task } = await memberWithTask(page);
    await openList(page, "?status=draft");
    await expect(rowOf(page, task.name)).toBeVisible();
    await tabs(page).nth(0).click();
    await setCell(browser, MEMBER_CELL, false);

    await mainNav(page).getByRole("link", { name: "任務管理" }).click();
    await expectSentBack(page, task);
    await expect.poll(() => tabTitles(page)).toEqual(["儀表板", "任務列表"]);

    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/api/v1/tasks?**", async (route) => {
      await held;
      await route.fallback();
    });
    await tabs(page).nth(1).click();
    await expect(rowOf(page, task.name)).toBeVisible();
    release();
    await expectBlocked(page, task);
    await expect(page).toHaveURL(listUrl("?status=draft"));
    await expect(listHeading(page)).toHaveCount(0);
  });
});
