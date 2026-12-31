/**
 * Locators and steps the task list journeys share (task-list tasks 8.2): the
 * page, its table and toast, the workspace tabs and the overview menu. Waits
 * are web-first assertions or expect.poll; there is no fixed sleep.
 */
import type { Locator, Page } from "@playwright/test";

import { createAccount, type TestAccount } from "./accounts.ts";
import { expect } from "./fixtures/index.ts";

export const LIST_PATH = "/task-management/task-list";
export const DESKTOP = { width: 1470, height: 900 };
export const PHONE = { width: 390, height: 844 };
export const TABLET = { width: 820, height: 1180 };
export const VIEW_NOTICE = "無權限檢視任務列表";
export const BLOCKED_TITLE = "無法開啟任務列表";
export const BLOCKED_DESCRIPTION =
  "目前的權限設定讓你無法使用這一頁。請聯絡平台維運人員檢查權限設定。";
/** What the task list says when the sidebar's 資料集分析 was blocked (07-01 Q32). */
export const DATASET_NOTICE = "資料集分析只開放給專案負責人，你目前不是任何任務的專案負責人。";

/** A platform member for one journey. */
export function member(name = "任務列表旅程"): TestAccount {
  return createAccount({ name });
}

/** A system administrator for one journey. */
export function admin(name = "任務列表管理員"): TestAccount {
  return createAccount({ name, role: "super_admin" });
}

/** Matches the list's path with exactly `query` (none by default). */
export function listUrl(query = ""): RegExp {
  const escaped = `${LIST_PATH}${query}`.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^[a-z]+://[^/]+${escaped}$`);
}

/** The list's own heading. */
export function listHeading(page: Page, name = "任務列表"): Locator {
  return page.getByRole("tabpanel").getByRole("heading", { level: 1, name, exact: true });
}

/** The task table. */
export function table(page: Page, name = "任務列表"): Locator {
  return page.getByRole("table", { name, exact: true });
}

/** The table row of the task named `name`. */
export function rowOf(page: Page, name: string): Locator {
  return table(page)
    .getByRole("row")
    .filter({ has: page.getByRole("link", { name, exact: true }) });
}

/** Opens the list at `query` and waits for its heading and its first answer. */
export async function openList(page: Page, query = ""): Promise<void> {
  await page.goto(`${LIST_PATH}${query}`);
  await expect(listHeading(page)).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "載入中" })).toHaveCount(0);
}

/** The toolbar with the filters above a list, of the task list and of the account list alike. */
function toolbar(page: Page): Locator {
  return page.getByRole("tabpanel").locator("[data-slot='list-toolbar']");
}

/** The list's filter named `label` (its column), whatever is chosen in it; the × has another name. */
export function filterButton(page: Page, label: string): Locator {
  return toolbar(page).getByRole("button", { name: new RegExp(`^${label}(：|: |$)`) });
}

/** Opens the filter `label` and chooses `option`, which closes it. */
export async function chooseFilter(page: Page, label: string, option: string): Promise<void> {
  await filterButton(page, label).click();
  await page.getByRole("listbox").getByRole("option", { name: option, exact: true }).click();
  await expect(page.getByRole("listbox")).toHaveCount(0);
}

/** Clears only the filter `label` with its ×. */
export async function clearFilter(page: Page, label: string): Promise<void> {
  await toolbar(page)
    .getByRole("button", { name: `清除${label}篩選`, exact: true })
    .click();
}

/** The toolbar's 「清除篩選」; the empty result has a button of its own. */
export function toolbarClear(page: Page): Locator {
  return toolbar(page).getByRole("button", { name: "清除篩選", exact: true });
}

/** The phone's sort button. */
export function sortButton(page: Page): Locator {
  return toolbar(page).getByRole("button", { name: /^(排序，|Sort, )/ });
}

/** Opens the phone's sort button and chooses `option`. */
export async function chooseSort(page: Page, option: string): Promise<void> {
  await sortButton(page).click();
  await page.getByRole("listbox").getByRole("option", { name: option, exact: true }).click();
  await expect(page.getByRole("listbox")).toHaveCount(0);
}

/** The shell's one toast. */
export function toast(page: Page): Locator {
  return page.locator("[data-slot='toast']");
}

/** The main navigation: the sidebar on a desktop, the bottom bar on a phone. */
export function mainNav(page: Page): Locator {
  return page.getByRole("navigation", { name: "主導覽" });
}

/** The workspace tab strip. */
export function tabBar(page: Page): Locator {
  return page.getByTestId("workspace-tab-bar");
}

/** Every workspace tab, left to right. */
export function tabs(page: Page): Locator {
  return tabBar(page).getByRole("tab", { includeHidden: true });
}

/** The tab titles, left to right. */
export async function tabTitles(page: Page): Promise<string[]> {
  return tabs(page).evaluateAll((all) => all.map((each) => each.getAttribute("title") ?? ""));
}

/** The index of the active tab. */
export async function activeIndex(page: Page): Promise<number> {
  return tabs(page).evaluateAll((all) =>
    all.findIndex((each) => each.getAttribute("aria-selected") === "true"),
  );
}

/** Closes the tab at `index` with its close button. */
export async function closeTabAt(page: Page, index: number): Promise<void> {
  const target = tabs(page).nth(index);
  await target.hover();
  const title = (await target.getAttribute("title")) ?? "";
  await target
    .locator("xpath=..")
    .getByRole("button", { name: `關閉 ${title}`, exact: true })
    .click();
}

/** Opens the overview menu and returns it. */
export async function openOverview(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: /^(已開啟 \d+ 頁|\d+ tabs? open)$/ }).click();
  const menu = page.getByTestId("workspace-tab-overview-menu");
  await expect(menu).toBeVisible();
  return menu;
}

/** The document is no wider than the window. */
export async function expectNoSideScroll(page: Page): Promise<void> {
  // The page lays itself out anew after the window has changed, so it may take a moment.
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const { scrollWidth, clientWidth } = document.documentElement;
          return scrollWidth - clientWidth;
        }),
      { message: "the page has no horizontal scrollbar" },
    )
    .toBeLessThanOrEqual(0);
}

/** The box of a visible locator. */
export async function boxOf(locator: Locator): Promise<{
  x: number;
  y: number;
  width: number;
  height: number;
}> {
  const box = await locator.boundingBox();
  if (box === null) throw new Error(`no box for ${locator.toString()}`);
  return box;
}

/** No two of `locators` overlap. */
export async function expectNoOverlap(locators: readonly Locator[]): Promise<void> {
  const boxes = await Promise.all(locators.map(boxOf));
  for (const [i, a] of boxes.entries()) {
    for (const b of boxes.slice(i + 1)) {
      const apart =
        a.x + a.width <= b.x + 0.5 ||
        b.x + b.width <= a.x + 0.5 ||
        a.y + a.height <= b.y + 0.5 ||
        b.y + b.height <= a.y + 0.5;
      expect(apart, `${JSON.stringify(a)} and ${JSON.stringify(b)} overlap`).toBe(true);
    }
  }
}

/**
 * Scrolls `locator` to the middle of the window (or the page to its end when it
 * cannot get there) and expects it clear of the phone's bottom navigation.
 */
export async function expectAboveBottomNav(page: Page, locator: Locator): Promise<void> {
  await locator.evaluate((element) => {
    element.scrollIntoView({ block: "center" });
  });
  const nav = await boxOf(mainNav(page));
  const box = await boxOf(locator);
  expect(
    box.y + box.height,
    `${locator.toString()} sits above the bottom navigation`,
  ).toBeLessThanOrEqual(nav.y + 0.5);
  expect(box.y).toBeGreaterThanOrEqual(0);
}
