/**
 * New Task when the real permission matrix closes 「建立新任務」 (spec
 * task-creation 「沒有建立任務權限的人被帶回任務列表」「已開著的新增任務頁籤失權時在
 * 頁籤內顯示無權限」; spec task-list 「邊界：被權限矩陣帶回的那一頁也擋下他」;
 * task-new-basics tasks 6.1, 6.2). The cells are closed through the real role
 * settings page by a second administrator device. They gate journeys in other
 * files, so this file runs in the matrix-exclusive project, one journey after
 * another, and every journey puts the cells back.
 */
import type { Browser, Page } from "@playwright/test";

import { expect, test } from "../shared/fixtures/index.ts";
import { LANDING_PATH, pathIs, signIn, signedInDevice } from "../shared/fixtures/roles.ts";
import {
  DESKTOP,
  LIST_PATH,
  VIEW_NOTICE,
  admin,
  closeTabAt,
  mainNav,
  member,
  tabTitles,
} from "../shared/task-list-page.ts";
import { restoreCell, setCellOnRoleSettings } from "../shared/tasks.ts";
import {
  CREATE_NOTICE,
  LEAVE_TITLE,
  NEW_BLOCKED_TITLE,
  NEW_PATH,
  nameField,
  newTaskTab,
  openNew,
  steps,
} from "../shared/task-new-page.ts";

test.describe.configure({ mode: "serial", timeout: 120_000 });

const CREATE_CELL = "平台成員 × 建立新任務";
const VIEW_CELL = "平台成員 × 檢視任務列表";
const BLOCKED_DESCRIPTION = "目前的權限設定讓你無法使用這一頁。請聯絡平台維運人員檢查權限設定。";

test.afterEach(() => {
  // Whatever happened, the next journey (and every later run) starts with the cells open.
  restoreCell("user", "task.create");
  restoreCell("user", "task.list.view");
});

/** Closes `cells` through the role settings page of a separate administrator device. */
async function closeCells(browser: Browser, ...cells: string[]): Promise<void> {
  const { context, page } = await signedInDevice(browser, admin("新增任務矩陣管理員"), {
    viewport: { width: 1470, height: 900 },
  });
  for (const cell of cells) await setCellOnRoleSettings(page, cell, false);
  await context.close();
}

/** A member signed in on a desktop. */
async function signedInMember(page: Page): Promise<void> {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("新增任務矩陣旅程"));
}

/** Opens New Task, types a name, then switches to the dashboard tab from the sidebar. */
async function fillThenLeave(page: Page): Promise<void> {
  await openNew(page);
  await nameField(page).fill("情感分類");
  await mainNav(page).getByRole("link", { name: "儀表板" }).click();
  await expect(page).toHaveURL(pathIs(LANDING_PATH));
}

test.describe("a new tab without the create cell", () => {
  test("[03-02-S03] 沒有權限的人進不來: back on the task list with the notice once", async ({
    page,
    browser,
  }) => {
    await signedInMember(page);
    await closeCells(browser, CREATE_CELL);

    await page.goto(NEW_PATH);

    await expect(page).toHaveURL(pathIs(LIST_PATH));
    await expect(page.getByRole("alert").filter({ hasText: CREATE_NOTICE })).toHaveCount(1);
    await expect(steps(page)).toHaveCount(0);
    expect(await tabTitles(page)).not.toContain("新增任務");
    await page.goBack();
    await expect(page).not.toHaveURL(pathIs(NEW_PATH));
  });

  test("重新整理後說明不再出現", async ({ page, browser }) => {
    await signedInMember(page);
    await closeCells(browser, CREATE_CELL);
    await page.goto(NEW_PATH);
    await expect(page.getByRole("alert").filter({ hasText: CREATE_NOTICE })).toHaveCount(1);

    await page.reload();

    await expect(page.getByRole("heading", { level: 1, name: "任務列表" })).toBeVisible();
    await expect(page.getByText(CREATE_NOTICE)).toHaveCount(0);
    expect(new URL(page.url()).search).toBe("");
  });

  test("[07-03-S10] 邊界：被權限矩陣帶回的那一頁也擋下他: on the dashboard with only the list notice", async ({
    page,
    browser,
  }) => {
    await signedInMember(page);
    await closeCells(browser, CREATE_CELL, VIEW_CELL);

    await page.goto(NEW_PATH);

    await expect(page).toHaveURL(pathIs(LANDING_PATH));
    await expect(page.getByRole("alert").filter({ hasText: VIEW_NOTICE })).toHaveCount(1);
    await expect(page.getByText(CREATE_NOTICE)).toHaveCount(0);
  });
});

test.describe("an open tab without the create cell", () => {
  test("[07-02-S26] 切回時沒有權限: the blocked screen in the tab, which stays and closes without asking", async ({
    page,
    browser,
  }) => {
    await signedInMember(page);
    await fillThenLeave(page);
    await closeCells(browser, CREATE_CELL);

    await newTaskTab(page).click();

    const card = page.locator("section[data-kind='denied']");
    await expect(card.getByRole("heading", { level: 1, name: NEW_BLOCKED_TITLE })).toBeVisible();
    await expect(card.getByText(BLOCKED_DESCRIPTION)).toBeVisible();
    await expect(card.getByRole("link", { name: "回任務列表" })).toBeVisible();
    await expect(steps(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "下一步" })).toHaveCount(0);
    expect(await tabTitles(page)).toEqual(["儀表板", "新增任務"]);

    await closeTabAt(page, 1);

    await expect(page.getByRole("dialog", { name: LEAVE_TITLE })).toHaveCount(0);
    await expect.poll(() => tabTitles(page)).toEqual(["儀表板"]);
  });

  test("[07-02-S28] 切回已載入過的頁籤時發現失去權限: the kept step one first, then the blocked screen", async ({
    page,
    browser,
  }) => {
    await signedInMember(page);
    await fillThenLeave(page);
    await closeCells(browser, CREATE_CELL);
    // Records whether the kept name was drawn before the blocked screen replaced it.
    await page.evaluate(() => {
      const seen: string[] = [];
      Object.assign(window, { keptName: seen });
      new MutationObserver(() => {
        const field = document.querySelector<HTMLInputElement>("input[aria-required='true']");
        if (field !== null && !seen.includes(field.value)) seen.push(field.value);
      }).observe(document.body, { subtree: true, childList: true });
    });

    await newTaskTab(page).click();

    await expect(page.getByRole("heading", { level: 1, name: NEW_BLOCKED_TITLE })).toBeVisible();
    const kept = await page.evaluate(() =>
      "keptName" in window && Array.isArray(window.keptName) ? window.keptName.map(String) : [],
    );
    expect(kept).toContain("情感分類");
    expect(await tabTitles(page)).toEqual(["儀表板", "新增任務"]);
  });

  test("點回任務列表", async ({ page, browser }) => {
    await signedInMember(page);
    await fillThenLeave(page);
    await closeCells(browser, CREATE_CELL);
    await newTaskTab(page).click();

    await page.getByRole("link", { name: "回任務列表" }).click();

    await expect(page).toHaveURL(pathIs(LIST_PATH));
  });
});
