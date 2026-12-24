/**
 * The shared list controls in a real browser (list-controls design D8): where
 * Tab goes from a panel that is drawn at the end of the page, where the panels
 * stand, the line at 768px, and the heights of the toolbar. No list uses the
 * controls yet, so the component gallery is the entry point; it needs no
 * sign-in and sends no backend request.
 */
import type { Locator, Page } from "@playwright/test";

import { expect, test } from "../shared/fixtures/index.ts";
import { DESKTOP, PHONE, boxOf, expectNoSideScroll } from "../shared/task-list-page.ts";

/** Every request the page sent to the backend API. */
let apiRequests: string[] = [];

test.beforeEach(({ page }) => {
  apiRequests = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/v1/")) apiRequests.push(request.url());
  });
});

test.afterEach(() => {
  expect(apiRequests, "the gallery asks the backend for nothing").toEqual([]);
});

async function openGallery(page: Page, size: { width: number; height: number }): Promise<void> {
  await page.setViewportSize(size);
  await page.goto("/dev/gallery#list-filter");
  await expect(page.getByRole("region", { name: "List Filter", exact: true })).toBeVisible();
}

function sample(page: Page, section: string, name: string): Locator {
  return page.locator(`[data-gallery-item="${section}:sample:${name}"]`);
}

/** The filter button of a List Filter sample. */
function filter(page: Page, name: string): Locator {
  return sample(page, "list-filter", name).locator("[data-slot=filter-trigger]");
}

/** The × of a List Filter sample. */
function remove(page: Page, name: string): Locator {
  return sample(page, "list-filter", name).locator("[data-slot=filter-remove]");
}

function toolbar(page: Page): Locator {
  return sample(page, "list-toolbar", "withFilters");
}

function sortButton(within: Locator): Locator {
  return within.locator("[data-slot=sort-menu-trigger]");
}

function panel(page: Page): Locator {
  return page.locator("[data-slot=popover-content]");
}

/** Opens the panel of `trigger` with the keyboard; `first` gets the focus. */
async function openByKeys(page: Page, trigger: Locator, first: Locator): Promise<void> {
  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await expect(first).toBeFocused();
}

/** Presses `key`; the panel is gone and `next` has the focus. */
async function leave(page: Page, trigger: Locator, key: string, next: Locator): Promise<void> {
  await page.keyboard.press(key);
  await expect(next).toBeFocused();
  await expect(panel(page)).toHaveCount(0);
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
}

test("鍵盤操作單選: Tab and Shift+Tab walk on from the button", async ({ page }) => {
  await openGallery(page, DESKTOP);
  const chosen = page.getByRole("option", { name: "試標中" });
  const set = filter(page, "set");

  await openByKeys(page, set, chosen);
  await leave(page, set, "Tab", remove(page, "set"));
  await openByKeys(page, set, chosen);
  await leave(page, set, "Shift+Tab", filter(page, "unset"));

  const unset = filter(page, "unset");
  await openByKeys(page, unset, page.getByRole("option", { name: "草稿" }));
  await leave(page, unset, "Tab", set);
  await openByKeys(page, unset, page.getByRole("option", { name: "草稿" }));
  await leave(page, unset, "Escape", unset);
});

test("鍵盤操作多選: Tab and Shift+Tab walk on from the button", async ({ page }) => {
  await openGallery(page, DESKTOP);
  const people = filter(page, "people");
  const first = page.getByRole("checkbox", { name: "丁語彤" });

  await openByKeys(page, people, first);
  await page.keyboard.press("Space");
  await expect(first).toBeFocused();
  await expect(first).toHaveAttribute("aria-checked", "false");
  await expect(people).toHaveText("林佳蓉");
  await leave(page, people, "Tab", remove(page, "people"));
  await openByKeys(page, people, page.getByRole("checkbox", { name: "林佳蓉" }));
  await leave(page, people, "Shift+Tab", filter(page, "disabled"));
});

test("鍵盤操作日期區間: Tab leaves past the ×, Shift+Tab ends on it", async ({ page }) => {
  await openGallery(page, DESKTOP);
  const range = filter(page, "dateRange");
  const start = page.getByRole("button", { name: "2026-12-07", exact: true });
  const previous = page.getByRole("button", { name: "上個月" });
  const next = page.getByRole("button", { name: "下個月" });

  await openByKeys(page, range, start);
  await leave(page, range, "Tab", page.getByRole("region", { name: "範例表格", exact: true }));

  await openByKeys(page, range, start);
  await page.keyboard.press("Shift+Tab");
  await expect(next).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(start).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(previous).toBeFocused();
  await leave(page, range, "Shift+Tab", remove(page, "dateRange"));

  // Without a value there is no ×: back is the button itself, and on is the same as before.
  await page.keyboard.press("Enter");
  await expect(range).toHaveText("日期");
  await expect(range).toBeFocused();
  const today = page.getByRole("button", { name: "2026-12-20", exact: true });
  await openByKeys(page, range, today);
  await previous.focus();
  await leave(page, range, "Shift+Tab", range);
  await openByKeys(page, range, today);
  await leave(page, range, "Tab", page.getByRole("region", { name: "範例表格", exact: true }));
});

test("鍵盤操作手機的排序按鈕: Tab and Shift+Tab walk on from the button", async ({ page }) => {
  await openGallery(page, PHONE);
  const sort = sortButton(toolbar(page));
  const current = page.getByRole("option", { name: "更新時間：新到舊" });

  await openByKeys(page, sort, current);
  await leave(page, sort, "Tab", toolbar(page).getByRole("button", { name: "清除篩選" }));
  await openByKeys(page, sort, current);
  await leave(page, sort, "Shift+Tab", toolbar(page).locator("[data-slot=filter-remove]"));
});

test("面板不超出畫面: at 390 every panel is under its button and 16px from both sides", async ({
  page,
}) => {
  await openGallery(page, PHONE);
  const triggers = ["unset", "set", "missing", "people", "dateRange"].map((name) =>
    filter(page, name),
  );
  for (const trigger of [...triggers, sortButton(toolbar(page))]) {
    // The button at the bottom of the window leaves no room under it.
    await trigger.evaluate((element) => {
      element.scrollIntoView({ block: "end" });
    });
    await trigger.click();
    await expect(panel(page)).toBeVisible();
    await expect(async () => {
      const [button, open] = [await boxOf(trigger), await boxOf(panel(page))];
      expect(Math.abs(open.y - (button.y + button.height) - 6)).toBeLessThanOrEqual(1);
      expect(open.x).toBeGreaterThanOrEqual(16);
      expect(open.x + open.width).toBeLessThanOrEqual(PHONE.width - 16);
    }).toPass({ timeout: 5_000 });
    const items = panel(page).getByRole("button").or(panel(page).getByRole("option"));
    for (const item of await items.or(panel(page).getByRole("checkbox")).all()) {
      expect((await boxOf(item)).height).toBeGreaterThanOrEqual(44);
    }
    await expectNoSideScroll(page);
    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
  }
});

test("面板在按鈕下方: at 1470 it starts where the button does", async ({ page }) => {
  await openGallery(page, DESKTOP);
  await filter(page, "dateRange").click();
  await expect(async () => {
    const [button, open] = [await boxOf(filter(page, "dateRange")), await boxOf(panel(page))];
    expect(Math.abs(open.x - button.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(open.y - (button.y + button.height) - 6)).toBeLessThanOrEqual(1);
    expect(open.width).toBe(292);
  }).toPass({ timeout: 5_000 });
});

/** The parts of the filter toolbar that are there, from its start to its end. */
function partsOf(page: Page) {
  const bar = toolbar(page);
  return {
    filter: bar.locator("[data-slot=filter-trigger]"),
    clear: bar.getByRole("button", { name: "清除篩選" }),
    search: bar.getByRole("searchbox"),
    action: bar.getByRole("button", { name: "新增任務" }),
  };
}

test("篩選在左的排列: one row of 36px at 1470", async ({ page }) => {
  await openGallery(page, DESKTOP);
  const parts = partsOf(page);
  const boxes = {
    filter: await boxOf(parts.filter),
    clear: await boxOf(parts.clear),
    search: await boxOf(parts.search),
    action: await boxOf(parts.action),
  };
  for (const box of Object.values(boxes)) {
    expect(box.height).toBe(36);
    expect(box.y).toBe(boxes.filter.y);
  }
  expect(boxes.filter.x).toBeLessThan(boxes.clear.x);
  expect(boxes.clear.x + boxes.clear.width).toBeLessThan(boxes.search.x);
  expect(boxes.search.x + boxes.search.width).toBeLessThan(boxes.action.x);
  expect(boxes.search.width).toBeLessThanOrEqual(260);
  const bar = await boxOf(toolbar(page));
  expect(Math.abs(boxes.action.x + boxes.action.width - (bar.x + bar.width))).toBeLessThanOrEqual(
    1,
  );
});

test("篩選在左的排列: the search box on a line of its own at 390, all 44px", async ({ page }) => {
  await openGallery(page, PHONE);
  const { filter: status, clear, search, action } = partsOf(page);
  const [bar, box] = [await boxOf(toolbar(page)), await boxOf(search)];
  expect(Math.abs(box.width - bar.width)).toBeLessThanOrEqual(1);
  for (const part of [status, clear, action, sortButton(toolbar(page))]) {
    const each = await boxOf(part);
    expect(each.height).toBe(44);
    expect(each.y).toBeGreaterThanOrEqual(box.y + box.height);
  }
  expect(box.height).toBe(44);
  const last = await boxOf(action);
  expect(Math.abs(last.x + last.width - (bar.x + bar.width))).toBeLessThanOrEqual(1);
  await expectNoSideScroll(page);
});

test("桌面沒有排序按鈕: it is there at 767 and gone at 768", async ({ page }) => {
  await openGallery(page, { width: 767, height: 900 });
  const only = sample(page, "list-toolbar", "sortOnly");
  await expect(sortButton(toolbar(page))).toBeVisible();
  await expect(sortButton(only)).toBeVisible();

  for (const width of [768, DESKTOP.width]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(sortButton(toolbar(page))).toBeHidden();
    await expect(only.locator("[data-slot=list-toolbar]")).toBeHidden();
    await expect(page.getByRole("button", { name: /^排序，/ })).toHaveCount(0);
  }
});
