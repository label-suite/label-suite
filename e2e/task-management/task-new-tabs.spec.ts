/**
 * New Task as a workspace tab on its real route (task-new-basics tasks 6.2;
 * the 07-02 scenarios #725 handed over, which the /dev/tabs fixtures could
 * only stand in for). Task list tabs with different conditions are different
 * tabs, so a journey opens several by loading the list with different queries.
 * No journey writes the permission matrix: the access-loss ones live in
 * task-new-matrix.spec.ts. Waits are web-first assertions or expect.poll.
 */
import type { Page } from "@playwright/test";

import { expect, test } from "../shared/fixtures/index.ts";
import { LANDING_PATH, SIGN_IN_PATH, pathIs, signIn } from "../shared/fixtures/roles.ts";
import { datasetUpload } from "../shared/fixtures/task-new-datasets.ts";
import {
  DESKTOP,
  LIST_PATH,
  activeIndex,
  closeTabAt,
  mainNav,
  member,
  openList,
  openOverview,
  tabTitles,
} from "../shared/task-list-page.ts";
import {
  LEAVE_TITLE,
  NEW_PATH,
  action,
  fileRows,
  nameField,
  newTaskTab,
  openNew,
  roleOf,
  upload,
} from "../shared/task-new-page.ts";

test.describe.configure({ timeout: 120_000 });

/** Signs a new member in on a desktop. */
async function signedIn(page: Page): Promise<void> {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("新增任務頁籤旅程"));
}

/** Clicks 新增任務 on the task list's toolbar. */
async function newFromList(page: Page): Promise<void> {
  await page.getByRole("tabpanel").getByRole("link", { name: "新增任務" }).click();
  await expect(page).toHaveURL(pathIs(NEW_PATH));
  await expect(nameField(page)).toBeVisible();
}

/** Switches to the dashboard from the sidebar. */
async function toDashboard(page: Page): Promise<void> {
  await mainNav(page).getByRole("link", { name: "儀表板" }).click();
  await expect(page).toHaveURL(pathIs(LANDING_PATH));
}

/** The index of the New Task tab, or -1. */
async function newTaskIndex(page: Page): Promise<number> {
  return (await tabTitles(page)).indexOf("新增任務");
}

/** The stored workspace tab entry of New Task, as the tab layer saved it. */
async function storedNewTask(page: Page): Promise<Record<string, unknown> | null> {
  const stored = await page.evaluate(() =>
    window.sessionStorage.getItem("labelsuite.workspaceTabs"),
  );
  const data: unknown = JSON.parse(stored ?? "{}");
  const tabs: unknown = typeof data === "object" && data !== null ? Reflect.get(data, "tabs") : [];
  const entry = (Array.isArray(tabs) ? tabs : []).find(
    (each: unknown) =>
      typeof each === "object" && each !== null && Reflect.get(each, "url") === NEW_PATH,
  );
  return typeof entry === "object" && entry !== null
    ? Object.fromEntries(Object.entries(entry))
    : null;
}

/**
 * Opens eight tabs with New Task last: the dashboard, six task list tabs
 * (loaded with different keywords) and New Task. Loading a page anew empties
 * New Task's memory, so New Task is opened last and every later move stays
 * inside the app.
 */
async function openEightWithNewTaskLast(page: Page): Promise<void> {
  for (let n = 1; n <= 6; n += 1) await openList(page, `?keyword=k${String(n)}`);
  await openNew(page);
}

/** Visits every other tab by clicking it, so New Task becomes the least recently used. */
async function visitOtherTabs(page: Page): Promise<void> {
  const titles = await tabTitles(page);
  for (const [index, title] of titles.entries()) {
    if (title === "新增任務") continue;
    await page.getByTestId("workspace-tab-bar").getByRole("tab").nth(index).click();
    await expect.poll(() => activeIndex(page)).toBe(index);
  }
}

test.describe("opening", () => {
  test("在目前頁籤右邊新開: New Task opens right of the task list tab", async ({ page }) => {
    await signedIn(page);
    await openList(page);

    await newFromList(page);

    expect(await tabTitles(page)).toEqual(["儀表板", "任務列表", "新增任務"]);
    expect(await activeIndex(page)).toBe(2);
  });

  test("[07-02-S08] 新增任務只能開一個: the list and the address both switch to the one tab", async ({
    page,
  }) => {
    await signedIn(page);
    await openNew(page);
    await nameField(page).fill("情感分類");
    await mainNav(page).getByRole("link", { name: "任務管理" }).click();
    await expect(page).toHaveURL(pathIs(LIST_PATH));

    await newFromList(page);
    await expect(nameField(page)).toHaveValue("情感分類");
    expect((await tabTitles(page)).filter((title) => title === "新增任務")).toHaveLength(1);

    // Typing the address loads the app anew; the tab is still the one New Task tab.
    await page.goto(NEW_PATH);
    await expect(nameField(page)).toBeVisible();
    expect((await tabTitles(page)).filter((title) => title === "新增任務")).toHaveLength(1);
  });

  test("切回還原: the sidebar switches without asking; back in the tab everything is there", async ({
    page,
  }) => {
    await signedIn(page);
    await openNew(page);
    await nameField(page).fill("情感分類");
    await upload(page, datasetUpload("array"));
    await roleOf(page, "label").selectOption("output");
    await page.getByRole("checkbox", { name: "分類" }).click();
    await page.getByRole("radio", { name: "單一標籤" }).click();
    await page.getByRole("radio", { name: "單一項目" }).click();

    await toDashboard(page);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await newTaskTab(page).click();

    await expect(page.getByTestId("task-new-skeleton")).toHaveCount(0);
    await expect(nameField(page)).toHaveValue("情感分類");
    await expect(fileRows(page)).toContainText("array.json");
    await expect(roleOf(page, "label")).toHaveValue("output");
    await expect(page.getByRole("checkbox", { name: "分類" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expect(page.getByRole("radio", { name: "單一標籤" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });
});

test.describe("leaving", () => {
  test("[03-02-S61] 取消會先確認, focus on 繼續編輯", async ({ page }) => {
    await signedIn(page);
    await openNew(page);
    await nameField(page).fill("情感分類");

    await action(page, "取消").click();

    const dialog = page.getByRole("dialog", { name: LEAVE_TITLE });
    await expect(
      dialog.getByText("你有尚未儲存的變更，離開將會遺失所有已填寫的內容。"),
    ).toBeVisible();
    await expect(dialog.getByRole("button", { name: "繼續編輯" })).toBeFocused();
    await expect(dialog.getByRole("button", { name: "離開" })).toBeVisible();
  });

  test("[03-02-S62] 選離開就不建立任務: the list, no New Task tab, and New Task is blank again", async ({
    page,
  }) => {
    await signedIn(page);
    await openNew(page);
    await nameField(page).fill("情感分類");
    await action(page, "取消").click();

    await page.getByRole("button", { name: "離開" }).click();

    await expect(page).toHaveURL(pathIs(LIST_PATH));
    expect(await tabTitles(page)).not.toContain("新增任務");
    await expect(page.getByText("尚無任務")).toBeVisible();
    await newFromList(page);
    await expect(nameField(page)).toHaveValue("");
  });

  test("[03-02-S65] 什麼都沒改就取消不確認", async ({ page }) => {
    await signedIn(page);
    await openNew(page);

    await action(page, "取消").click();

    await expect(page).toHaveURL(pathIs(LIST_PATH));
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("關閉頁籤也會先確認 with the page's own dialog; 離開 closes it", async ({ page }) => {
    await signedIn(page);
    await openNew(page);
    await nameField(page).fill("情感分類");
    await toDashboard(page);

    await closeTabAt(page, await newTaskIndex(page));

    const dialog = page.getByRole("dialog", { name: LEAVE_TITLE });
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(pathIs(NEW_PATH));
    await dialog.getByRole("button", { name: "繼續編輯" }).click();
    expect(await tabTitles(page)).toContain("新增任務");

    await closeTabAt(page, await newTaskIndex(page));
    await page.getByRole("button", { name: "離開" }).click();

    await expect.poll(() => tabTitles(page)).toEqual(["儀表板"]);
    await expect(page).toHaveURL(pathIs(LANDING_PATH));
  });

  test("什麼都沒填就關閉新增任務的頁籤", async ({ page }) => {
    await signedIn(page);
    await openNew(page);

    await closeTabAt(page, await newTaskIndex(page));

    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect.poll(() => tabTitles(page)).toEqual(["儀表板"]);
  });
});

test.describe("unsaved work on the strip", () => {
  test("切到別的頁籤後仍記得未儲存: still marked, and closing it from afar switches first", async ({
    page,
  }) => {
    await signedIn(page);
    await openNew(page);
    await nameField(page).fill("情感分類");

    await toDashboard(page);

    await expect.poll(async () => (await storedNewTask(page))?.unsaved).toBe(true);
    await closeTabAt(page, await newTaskIndex(page));
    await expect(page.getByRole("dialog", { name: LEAVE_TITLE })).toBeVisible();
    await expect(page).toHaveURL(pathIs(NEW_PATH));
  });

  test("[07-02-S13] 有未儲存變更的頁籤不被淘汰: the oldest New Task with a name stays", async ({
    page,
  }) => {
    await signedIn(page);
    await openEightWithNewTaskLast(page);
    await nameField(page).fill("情感分類");
    await visitOtherTabs(page);
    expect(await tabTitles(page)).toHaveLength(8);

    await mainNav(page).getByRole("link", { name: "個人設定" }).click();

    await expect.poll(() => tabTitles(page)).toContain("個人設定");
    const titles = await tabTitles(page);
    expect(titles).toHaveLength(8);
    expect(titles).toContain("新增任務");
    expect(titles).not.toContain("儀表板");
    await newTaskTab(page).click();
    await expect(nameField(page)).toHaveValue("情感分類");
  });

  test("[07-02-S11] 達上限時淘汰最久沒用的: an untouched New Task goes, and the next one is blank", async ({
    page,
  }) => {
    await signedIn(page);
    await openEightWithNewTaskLast(page);
    await visitOtherTabs(page);

    await mainNav(page).getByRole("link", { name: "個人設定" }).click();

    await expect.poll(() => tabTitles(page)).toContain("個人設定");
    expect(await tabTitles(page)).not.toContain("新增任務");
    await mainNav(page).getByRole("link", { name: "任務管理" }).click();
    await newFromList(page);
    await expect(nameField(page)).toHaveValue("");
    await expect(fileRows(page)).toHaveCount(0);
  });

  test("[07-02-S35] 全部關閉跳過未儲存的, and closes an untouched New Task", async ({ page }) => {
    await signedIn(page);
    await openList(page);
    await openNew(page);
    await nameField(page).fill("情感分類");

    let menu = await openOverview(page);
    await menu.getByRole("button", { name: "全部關閉" }).click();

    await expect.poll(() => tabTitles(page)).toEqual(["新增任務"]);
    await expect(page.getByText("1 個頁籤有未儲存變更，沒有關閉。", { exact: true })).toBeVisible();
    await expect(nameField(page)).toHaveValue("情感分類");

    await nameField(page).fill("");
    menu = await openOverview(page);
    await menu.getByRole("button", { name: "全部關閉" }).click();

    await expect.poll(() => tabTitles(page)).toEqual([]);
  });
});

test.describe("memory only", () => {
  test("登出後下一位看不到上一位的內容", async ({ page }) => {
    await signedIn(page);
    await openNew(page);
    await nameField(page).fill("上一位的任務");
    await upload(page, datasetUpload("array"));

    await page.getByRole("button", { name: "登出" }).click();
    await expect(page).toHaveURL(pathIs(SIGN_IN_PATH));
    await signIn(page, member("下一位"));
    await openNew(page);

    await expect(nameField(page)).toHaveValue("");
    await expect(fileRows(page)).toHaveCount(0);
  });

  test("頁籤保存的資料不含資料集內容: nothing in sessionStorage, localStorage or IndexedDB", async ({
    page,
  }) => {
    await signedIn(page);
    await openNew(page);
    await nameField(page).fill("機密任務");
    await upload(page, datasetUpload("cues"));

    const stored = await page.evaluate(async () => {
      const databases = "databases" in indexedDB ? await indexedDB.databases() : [];
      return [
        JSON.stringify({ ...window.sessionStorage }),
        JSON.stringify({ ...window.localStorage }),
        JSON.stringify(databases),
      ].join("\n");
    });
    for (const secret of ["機密任務", "gold_label", "ctx1", "gold_entities"]) {
      expect(stored).not.toContain(secret);
    }
    expect((await storedNewTask(page))?.url).toBe(NEW_PATH);
  });

  test("英文介面頁籤名稱 New Task", async ({ page }) => {
    await signedIn(page);
    await page.getByRole("banner").getByTestId("lang-toggle").click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");

    await page.goto(NEW_PATH);

    await expect(page.getByRole("heading", { level: 1, name: "New Task" })).toBeVisible();
    await expect.poll(() => tabTitles(page)).toContain("New Task");
  });
});
