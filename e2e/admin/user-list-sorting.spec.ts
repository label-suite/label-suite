/**
 * The account list's filter buttons and sorting in a real browser
 * (user-list-controls ui-design §版面與控制項對照, specs/user-management):
 * the layout at 1470 and 390 pixels, that the rows really change places, a
 * reload and the way back. Other journeys create accounts too, so an order is
 * checked on the accounts a keyword of this journey leaves.
 */
import type { Locator, Page } from "@playwright/test";

import { createAccount } from "../shared/accounts.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { pathIs, signIn } from "../shared/fixtures/roles.ts";
import {
  DESKTOP,
  PHONE,
  boxOf,
  chooseFilter,
  expectNoOverlap,
  expectNoSideScroll,
  filterButton,
  mainNav,
  sortButton,
  tabTitles,
  toolbarClear,
} from "../shared/task-list-page.ts";
import { journeyTag } from "../shared/tasks.ts";

// route.fetch interceptors must finish before the page closes.
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});

const PAGE_PATH = "/admin/user-management";
const USERS_API = "**/api/v1/users?*";

/** The words of the page in each language. */
const WORDS = {
  "zh-TW": {
    table: "使用者列表",
    role: "系統角色",
    status: "狀態",
    active: "啟用",
    search: "搜尋使用者",
    add: "新增使用者",
    clear: "清除篩選",
    sort: "建立時間：新到舊",
  },
  en: {
    table: "Users",
    role: "System Role",
    status: "Status",
    active: "Active",
    search: "Search users",
    add: "Add User",
    clear: "Clear Filters",
    sort: "Created At: newest first",
  },
} as const;

type Words = (typeof WORDS)[keyof typeof WORDS];

function table(page: Page, words: Words = WORDS["zh-TW"]): Locator {
  return page.getByRole("table", { name: words.table, exact: true });
}

/** Signs a system administrator in and opens the page at `query`. */
async function openAs(
  page: Page,
  viewport: { width: number; height: number },
  { query = "", language = "zh-TW" }: { query?: string; language?: string } = {},
): Promise<void> {
  await page.setViewportSize(viewport);
  await signIn(page, createAccount({ role: "super_admin" }));
  await page.goto(`${PAGE_PATH}${query}`);
  await expect(table(page).locator("tbody tr[data-user-id]").first()).toBeVisible();
  if (language !== "en") return;
  await page.getByRole("banner").getByTestId("lang-toggle").click();
  await expect(table(page, WORDS.en)).toBeVisible();
}

/** The toolbar's controls. */
function toolbar(page: Page, words: Words) {
  const bar = page.locator("[data-slot='list-toolbar']");
  return {
    bar,
    role: filterButton(page, words.role),
    status: filterButton(page, words.status),
    remove: bar.locator("[data-slot='filter-remove']"),
    clear: bar.getByRole("button", { name: words.clear, exact: true }),
    search: bar.getByRole("searchbox", { name: words.search }),
    add: bar.getByRole("button", { name: words.add }),
  };
}

test.describe("工具列", () => {
  for (const [language, words] of Object.entries(WORDS)) {
    test(`工具列（1470，${language}）：兩顆篩選在左、搜尋框與新增使用者靠右，同一列；選了狀態右邊不動`, async ({
      page,
    }) => {
      await openAs(page, DESKTOP, { language });
      const { bar, role, status, remove, clear, search, add } = toolbar(page, words);
      const boxes = await Promise.all([role, status, search, add].map(boxOf));
      const barBox = await boxOf(bar);
      for (const [i, box] of boxes.entries()) {
        expect(box.height).toBe(36);
        expect(box.y).toBe(boxes[0]?.y);
        if (i > 0) expect(box.x).toBeGreaterThan(boxes[i - 1]?.x ?? 0);
      }
      const [searchBox, addBox] = [await boxOf(search), await boxOf(add)];
      expect(searchBox.width).toBe(260);
      expect(addBox.x - searchBox.x - searchBox.width).toBeLessThan(12);
      expect(Math.abs(addBox.x + addBox.width - barBox.x - barBox.width)).toBeLessThan(1);
      await expect(clear).toHaveCount(0);
      await expect(sortButton(page)).toBeHidden();
      await expect(bar).not.toContainText(/全部|All/);
      await expectNoSideScroll(page);

      await chooseFilter(page, words.status, words.active);

      const statusBox = await boxOf(status);
      const removeBox = await boxOf(remove);
      const clearBox = await boxOf(clear);
      expect(Math.abs(removeBox.x - statusBox.x - statusBox.width)).toBeLessThanOrEqual(1);
      expect(clearBox.y).toBe(statusBox.y);
      expect(clearBox.x - removeBox.x - removeBox.width).toBeLessThan(12);
      expect(await boxOf(search)).toEqual(searchBox);
      expect(await boxOf(add)).toEqual(addBox);
      await expectNoSideScroll(page);
    });

    test(`工具列（390，${language}）：搜尋框在最上面滿一行，兩顆篩選在第二行，新增使用者靠右不撐滿，都高 44px`, async ({
      page,
    }) => {
      await openAs(page, PHONE, { language });
      const { bar, role, status, clear, search, add } = toolbar(page, words);
      const barBox = await boxOf(bar);
      const searchBox = await boxOf(search);
      expect(Math.abs(searchBox.width - barBox.width)).toBeLessThanOrEqual(1);
      const boxes = await Promise.all([search, role, status, sortButton(page), add].map(boxOf));
      for (const box of boxes) expect(box.height).toBe(44);
      const [, roleBox, statusBox, sortBox, addBox] = boxes;
      expect(roleBox?.y).toBeGreaterThanOrEqual(searchBox.y + searchBox.height);
      expect(statusBox?.y).toBe(roleBox?.y);
      if (language === "zh-TW") {
        // The sort button and 「新增使用者」 share the third line.
        expect(sortBox?.y).toBeGreaterThan(roleBox?.y ?? 0);
        expect(addBox?.y).toBe(sortBox?.y);
      }
      await expect(sortButton(page)).toHaveText(words.sort);
      await expect(clear).toHaveCount(0);
      await expectNoSideScroll(page);

      await chooseFilter(page, words.status, words.active);

      const row = [search, role, status, sortButton(page), clear, add];
      await expectNoOverlap(row);
      if (language === "zh-TW") {
        const [sorted, cleared] = [await boxOf(sortButton(page)), await boxOf(clear)];
        expect(cleared.y).toBe(sorted.y);
        expect(cleared.x).toBeGreaterThan(sorted.x);
      }
      const last = await boxOf(add);
      expect(Math.abs(last.x + last.width - barBox.x - barBox.width)).toBeLessThan(1);
      expect(last.width).toBeLessThan(barBox.width / 2);
      await expectNoSideScroll(page);
    });
  }

  test("排序按鈕只在手機出現: at 767 pixels, not at 768", async ({ page }) => {
    await openAs(page, { width: 767, height: 900 });
    await expect(sortButton(page)).toBeVisible();

    await page.setViewportSize({ width: 768, height: 900 });

    await expect(sortButton(page)).toBeHidden();
    await expect(table(page).getByRole("button", { name: "姓名" })).toBeVisible();
  });
});

for (const [label, viewport, height] of [
  ["1470", DESKTOP, 36],
  ["390", PHONE, 44],
] as const) {
  test(`狀態的選單（${label}）：在按鈕正下方、左緣對齊，三個選項，啟用有打勾，不超出螢幕`, async ({
    page,
  }) => {
    await openAs(page, viewport, { query: "?status=active" });
    const button = filterButton(page, "狀態");
    await button.click();
    const panel = page.locator("[data-slot='popover-content']");
    const options = page.getByRole("listbox").getByRole("option");
    await expect(options).toHaveText(["啟用", "停用", "已刪除"]);
    await expect(options.nth(0)).toHaveAttribute("aria-selected", "true");
    await expect(options.nth(0).locator("svg")).toBeVisible();

    await expect
      .poll(async () => {
        const [box, buttonBox] = [await boxOf(panel), await boxOf(button)];
        return [
          Math.abs(box.x - buttonBox.x) < 1,
          box.y >= buttonBox.y + buttonBox.height && box.y < buttonBox.y + buttonBox.height + 12,
          box.x + box.width <= viewport.width,
        ];
      })
      .toEqual([true, true, true]);
    for (const n of [0, 1, 2]) {
      expect((await boxOf(options.nth(n))).height).toBeGreaterThanOrEqual(height - 0.5);
    }
  });

  test(`表頭（${label}）：高 42px、13px、不轉大寫，三欄有箭頭，文字對齊下面的列，骨架時相同`, async ({
    page,
  }) => {
    await openAs(page, viewport, { language: "en" });
    const heads = table(page, WORDS.en).getByRole("columnheader");
    const look = () =>
      heads.evaluateAll((all) =>
        all.map((each) => {
          const style = getComputedStyle(each);
          return [
            each.textContent,
            each.getBoundingClientRect().height,
            style.fontSize,
            style.textTransform,
            style.backgroundColor,
            each.querySelector("svg") !== null,
          ];
        }),
      );
    const shared = [42, "13px", "none", "rgba(0, 0, 0, 0)"];
    const expected = [
      ["Name", ...shared, true],
      ["Email", ...shared, true],
      ["System Role", ...shared, false],
      ["Status", ...shared, false],
      ["Created At", ...shared, true],
      ["Actions", ...shared, false],
    ];
    expect(await look()).toEqual(expected);

    // The first text of a head starts where the text of the cell under it does.
    const offsets = await table(page, WORDS.en).evaluate((element) => {
      const left = (node: Element | null | undefined): number => {
        const range = document.createRange();
        if (node) range.selectNodeContents(node);
        return range.getBoundingClientRect().x;
      };
      const cells = element.querySelectorAll("tbody tr:first-child td");
      return [0, 1, 4].map(
        (n) =>
          left(element.querySelectorAll("th").item(n).querySelector("button")) -
          left(cells.item(n)),
      );
    });
    for (const offset of offsets) expect(Math.abs(offset)).toBeLessThan(1);

    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(USERS_API, async (route) => {
      await held;
      await route.fallback();
    });
    await page.reload();
    await expect(table(page, WORDS.en).locator("[data-slot='skeleton']").first()).toBeVisible();
    expect(await look()).toEqual(expected);
    release();
    await expect(table(page, WORDS.en).locator("tbody tr[data-user-id]").first()).toBeVisible();
  });
}

test("沒有符合的（1470）：沒有表格與分頁列，工具列與空狀態各有一顆清除篩選", async ({ page }) => {
  await openAs(page, DESKTOP);

  await page.getByRole("searchbox", { name: "搜尋使用者" }).fill(`nobody-${journeyTag()}`);

  await expect(page.getByText("找不到符合條件的使用者")).toBeVisible();
  await expect(table(page)).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "分頁" })).toHaveCount(0);
  await expect(toolbarClear(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "清除篩選", exact: true })).toHaveCount(2);
});

test.describe("排序", () => {
  /** From the first to the last by name; by Email they are the other way round. */
  const ORDERED = ["Amy", "bob", "丁語彤", "林佳蓉", "陳思妤"];

  /** Creates the five accounts, and returns the word only their names have. */
  function withNames(): string {
    const tag = journeyTag();
    const made = ["陳思妤", "Amy", "丁語彤", "林佳蓉", "bob"];
    for (const name of made) {
      const place = ORDERED.length - ORDERED.indexOf(name);
      createAccount({ name: `${name} ${tag}`, emailPrefix: `${String(place)}-${tag}` });
    }
    return tag;
  }

  async function expectOrder(page: Page, names: readonly string[], tag: string): Promise<void> {
    await expect(table(page).locator("tbody tr td:first-child")).toHaveText(
      names.map((name) => `${name} ${tag}`),
    );
  }

  test("[06-01-S105] 姓名依數字、英文、筆劃排序: a press on the head turns the rows", async ({
    page,
  }) => {
    const tag = withNames();
    await openAs(page, DESKTOP, { query: `?q=${tag}` });
    const head = table(page).getByRole("button", { name: "姓名" });

    await head.click();
    await expectOrder(page, ORDERED, tag);
    await head.click();

    await expectOrder(page, ORDERED.toReversed(), tag);
    await expect(page).toHaveURL(new RegExp(`\\?q=${tag}&sort=name\\.desc$`));
  });

  test("[06-01-S108] 使用者管理重新整理還原排序", async ({ page }) => {
    const tag = withNames();
    await openAs(page, DESKTOP, { query: `?q=${tag}&sort=email.desc` });
    await expectOrder(page, ORDERED, tag);

    await page.reload();

    await expectOrder(page, ORDERED, tag);
    await expect(page).toHaveURL(new RegExp(`\\?q=${tag}&sort=email\\.desc$`));
    await expect(table(page).getByRole("columnheader", { name: "電子郵件" })).toHaveAttribute(
      "aria-sort",
      "descending",
    );
  });

  test("換排序不留瀏覽紀錄: Back stays on the tab with the last conditions", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page, createAccount({ role: "super_admin" }));
    // Enough accounts for a second page, whatever the database holds.
    await page.route(USERS_API, async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as { data: Record<string, unknown> };
      const data: Record<string, unknown> = { ...body.data, total: 45, totalPages: 3 };
      if (new URL(route.request().url()).searchParams.get("offset") !== "0") {
        const first = new URL(route.request().url());
        first.searchParams.set("offset", "0");
        const page1 = (await (await route.fetch({ url: first.href })).json()) as {
          data: Record<string, unknown>;
        };
        data.items = page1.data.items;
      }
      await route.fulfill({ response, json: { ...body, data } });
    });
    await mainNav(page).getByRole("button", { name: "系統管理" }).click();
    await page.getByRole("link", { name: "使用者管理" }).click();
    await expect(page).toHaveURL(pathIs(PAGE_PATH));
    await expect(table(page).locator("tbody tr[data-user-id]").first()).toBeVisible();

    await chooseFilter(page, "狀態", "啟用");
    await table(page).getByRole("button", { name: "姓名" }).click();
    await expect(page).toHaveURL(/\?status=active&sort=name\.asc$/);
    await page.getByRole("button", { name: "下一頁" }).click();
    await expect(page).toHaveURL(/\?status=active&sort=name\.asc&page=2$/);
    const titles = await tabTitles(page);

    await page.goBack();

    await expect(page).toHaveURL(/\?status=active&sort=name\.asc&page=2$/);
    expect(await tabTitles(page)).toEqual(titles);
  });
});
