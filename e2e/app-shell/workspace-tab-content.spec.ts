/**
 * Tabs whose page changes its content (spec workspace-tabs, change
 * workspace-tab-content; #1287), on the item list and the item workspace
 * fixtures under /dev/tabs, which exist only in development mode. The
 * journeys on the real workspace belong to #1279, so no title carries a
 * Scenario id. Waits are web-first assertions, expect.poll or waitForURL;
 * there is no fixed sleep.
 */
import type { Page } from "@playwright/test";

import { expect, test } from "../shared/fixtures/index.ts";
import {
  DESKTOP,
  NEWS,
  closeTab,
  expectActive,
  expectTitles,
  heading,
  openOverview,
  panel,
  signIn,
  tab,
  typeDraft,
  urlIs,
} from "../shared/workspace-tabs.ts";

const LIST = "換筆清單";
const LIST_PATH = "/dev/tabs/item-list";
const ANNOTATE = `標記 ${NEWS}`;
const REVIEW = `審核 ${NEWS}`;
const OTHER = "標記 客服意圖分類";
const NOT_FOUND = "找不到這個任務";
const SWITCHED = "已切換至既有頁籤";

/** Item `sample` of `task` in the item workspace. */
function itemPath(sample: number | string, task = "T-1001", role = "annotator"): string {
  return `/dev/tabs/item-workspace?task_id=${task}&role=${role}&sample_id=${String(sample)}`;
}

/** Opens the item list by its address (a page load). */
async function openList(page: Page): Promise<void> {
  await page.goto(LIST_PATH);
  await expect(heading(page, LIST)).toBeVisible();
}

/** Goes back to the list by its tab. */
async function toList(page: Page): Promise<void> {
  await tab(page, LIST).click();
  await expect(heading(page, LIST)).toBeVisible();
}

/** Follows the link `name` on the page on screen. */
async function follow(page: Page, name: string): Promise<void> {
  await panel(page).getByRole("link", { name, exact: true }).click();
}

/** Presses the button `name` on the page on screen. */
async function press(page: Page, name: string): Promise<void> {
  await panel(page).getByRole("button", { name, exact: true }).click();
}

/** Expects item `n` on screen and in the address. */
async function expectItem(page: Page, n: number, path = itemPath(n)): Promise<void> {
  await expect(page.getByTestId("fixture-item")).toHaveText(`第 ${String(n)} 筆`);
  await expect(page).toHaveURL(urlIs(path));
}

/** Whether the section that is not in the address is open. */
async function expectSection(page: Page, open: boolean): Promise<void> {
  await expect(panel(page).getByRole("button", { name: "可展開的區段" })).toHaveAttribute(
    "aria-expanded",
    String(open),
  );
}

function scrollY(page: Page): Promise<number> {
  return page.evaluate(() => window.scrollY);
}

async function scrollTo(page: Page, y: number): Promise<void> {
  await page.evaluate((top) => {
    window.scrollTo(0, top);
  }, y);
  await expect.poll(() => scrollY(page)).toBe(y);
}

/** Records, from now on, whether the page ever draws its whole-page loading text. */
async function recordLoading(page: Page): Promise<void> {
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { __loading: seen });
    new MutationObserver(() => {
      const text = document.querySelector('[role="tabpanel"]')?.textContent ?? "";
      if (text === "" || text === "載入中") seen.push(text);
    }).observe(document.body, { subtree: true, childList: true });
  });
}

async function loadingSeen(page: Page): Promise<unknown> {
  return page.evaluate((): unknown => Reflect.get(window, "__loading"));
}

/** Expects 「重開剛關閉的」 to have nothing to reopen. */
async function expectNothingToReopen(page: Page): Promise<void> {
  const menu = await openOverview(page);
  await expect(menu.getByRole("button", { name: "重開剛關閉的" })).toBeDisabled();
}

test.describe("another item of an open workspace", () => {
  test("從清單點另一筆", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openList(page);
    await follow(page, "T-1001 第 2 筆");
    await expectItem(page, 2);
    await expectTitles(page, ["儀表板", LIST, ANNOTATE]);
    await scrollTo(page, 600);

    await toList(page);
    await follow(page, "T-1001 第 5 筆");

    await expectItem(page, 5);
    await expectActive(page, ANNOTATE);
    await expectTitles(page, ["儀表板", LIST, ANNOTATE]);
    await expect.poll(() => scrollY(page)).toBe(0);
    await expect(page.getByText(SWITCHED)).toHaveCount(0);

    // The same address again: where it was left.
    await scrollTo(page, 600);
    await toList(page);
    await follow(page, "T-1001 第 5 筆");
    await expectItem(page, 5);
    await expect.poll(() => scrollY(page)).toBe(600);

    for (const [name, query] of [
      ["T-1001 第 5 筆，不帶角色", "?task_id=T-1001&sample_id=5"],
      ["T-1001 第 5 筆，不認得的角色", "?task_id=T-1001&role=nobody&sample_id=5"],
    ] as const) {
      await toList(page);
      await follow(page, name);
      await expectItem(page, 5, `/dev/tabs/item-workspace${query}`);
      await expectTitles(page, ["儀表板", LIST, ANNOTATE]);
    }
  });

  test("用網址開啟已開著的標記工作區", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openList(page);
    await follow(page, "T-1001 第 2 筆");
    await expectItem(page, 2);
    await toList(page);

    await page.goto(itemPath(5));

    await expectItem(page, 5);
    await expectActive(page, ANNOTATE);
    await expectTitles(page, ["儀表板", LIST, ANNOTATE]);
  });

  for (const width of [1440, 390]) {
    test(`在頁面裡換一筆，視窗寬度 ${String(width)}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await signIn(page);
      await openList(page);
      await follow(page, "T-1001 第 2 筆");
      await expectItem(page, 2);
      await press(page, "可展開的區段");
      await typeDraft(page, "還沒送出");
      await recordLoading(page);

      await press(page, "下一筆");

      await expectItem(page, 3);
      await expect(panel(page).getByRole("button", { name: "下一筆", exact: true })).toBeFocused();
      await expectSection(page, true);
      await expect(panel(page).getByLabel("示意作答欄")).toHaveValue("還沒送出");
      expect(await loadingSeen(page)).toEqual([]);
      await expect(page.getByRole("button", { name: "已開啟 3 頁" })).toBeVisible();

      // 點頁籤停在目前那一筆.
      for (const title of [LIST, ANNOTATE]) {
        const menu = await openOverview(page);
        await menu.getByRole("option", { name: title }).click();
      }
      await expectItem(page, 3);
    });
  }
});

test.describe("the address of the item workspace", () => {
  test("上一頁回到前一筆，不換成別的任務", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openList(page);
    await follow(page, "T-1001 第 1 筆");
    await expectItem(page, 1);
    await follow(page, "下一筆（留下紀錄）");
    await expectItem(page, 2);
    await follow(page, "下一筆（留下紀錄）");
    await expectItem(page, 3);
    await press(page, "可展開的區段");

    await page.goBack();

    await expectItem(page, 2);
    await expectSection(page, true);
    await expectTitles(page, ["儀表板", LIST, ANNOTATE]);

    await follow(page, "T-1002 第 1 筆");
    await expectItem(page, 1, itemPath(1, "T-1002"));
    await expectSection(page, false);
    await expectTitles(page, ["儀表板", LIST, ANNOTATE, OTHER]);

    // The entry is the other task's: the address never changes, so wait for the browser to stand there.
    const place = () => page.evaluate(() => (history.state as { idx: number }).idx);
    const before = await place();
    await page.goBack();
    await expect.poll(place).toBe(before - 1);

    await expectItem(page, 1, itemPath(1, "T-1002"));
    await expectActive(page, OTHER);
    await expectTitles(page, ["儀表板", LIST, ANNOTATE, OTHER]);
    await tab(page, ANNOTATE).click();
    await expectItem(page, 2);
  });

  test("點已開著的另一種模式", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openList(page);
    await follow(page, "T-1001 第 2 筆");
    await expectItem(page, 2);
    await follow(page, "T-1001 審核第 1 筆");
    await expectItem(page, 1, itemPath(1, "T-1001", "reviewer"));
    await press(page, "下一筆");
    await press(page, "下一筆");
    await expectItem(page, 3, itemPath(3, "T-1001", "reviewer"));
    await tab(page, ANNOTATE).click();
    await expectItem(page, 2);

    await follow(page, "T-1001 審核第 1 筆");

    await expectItem(page, 1, itemPath(1, "T-1001", "reviewer"));
    await expectActive(page, REVIEW);
    await expectTitles(page, ["儀表板", LIST, ANNOTATE, REVIEW]);
    await expect(page.getByText(SWITCHED)).toHaveCount(0);
    await tab(page, ANNOTATE).click();
    await expectItem(page, 2);
  });
});

test.describe("a workspace that cannot be entered", () => {
  test("進不去的標記工作區不留頁籤", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openList(page);

    const reached = page.waitForURL(urlIs(itemPath(1, "T-9999")));
    await follow(page, "不存在的任務 T-9999");
    await reached;

    await expect(page).toHaveURL(urlIs(LIST_PATH));
    await expectActive(page, LIST);
    await expectTitles(page, ["儀表板", LIST]);
    await expectNothingToReopen(page);
  });

  test("在標記工作區的頁籤上重新整理而進不去", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openList(page);
    await follow(page, "T-1001 第 2 筆");
    await expectItem(page, 2);
    await press(page, "換到讀不到的一筆");
    await expect(heading(page, NOT_FOUND)).toBeVisible();
    await expect(page).toHaveURL(urlIs(itemPath("missing")));
    await expectTitles(page, ["儀表板", LIST, ANNOTATE]);

    await page.reload();

    await expect(page).toHaveURL(urlIs(LIST_PATH));
    await expect(heading(page, LIST)).toBeVisible();
    await expectTitles(page, ["儀表板", LIST]);
    await expectNothingToReopen(page);
  });

  test("用網址開啟已開著的標記工作區而進不去", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openList(page);
    await follow(page, "T-1001 第 2 筆");
    await expectItem(page, 2);
    await toList(page);
    await expectTitles(page, ["儀表板", LIST, ANNOTATE]);

    await page.goto(itemPath("missing"));

    await expect(page).toHaveURL(urlIs(LIST_PATH));
    await expect(heading(page, LIST)).toBeVisible();
    await expectTitles(page, ["儀表板", LIST]);
  });

  for (const reload of [false, true]) {
    const how = reload ? "在清單重新整理過" : "沒有重新整理";
    test(`標記工作區失去網址上的角色顯示找不到，${how}`, async ({ page }) => {
      await page.setViewportSize(DESKTOP);
      await signIn(page);
      await openList(page);
      await follow(page, "T-1001 第 2 筆");
      await expectItem(page, 2);
      await toList(page);
      if (reload) {
        await page.reload();
        await expect(heading(page, LIST)).toBeVisible();
      }
      await press(page, "收回權限 T-1001");

      await tab(page, ANNOTATE).click();

      await expect(heading(page, NOT_FOUND)).toBeVisible();
      await expect(page).toHaveURL(urlIs(itemPath(2)));
      await expectActive(page, ANNOTATE);
      await expectTitles(page, ["儀表板", LIST, ANNOTATE]);
    });
  }

  test("還沒讀完就切走再切回", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openList(page);
    await press(page, "讓讀取停住");
    await follow(page, "T-1001 第 2 筆");
    await expect(panel(page).getByRole("status")).toHaveText("載入中");
    await expectActive(page, "標記 T-1001");
    await toList(page);
    await press(page, "收回權限 T-1001");
    await press(page, "放行讀取");

    await tab(page, "標記 T-1001").click();

    await expect(heading(page, NOT_FOUND)).toBeVisible();
    await expect(page).toHaveURL(urlIs(itemPath(2)));
    await expectTitles(page, ["儀表板", LIST, "標記 T-1001"]);
  });
});

test.describe("closing while the content changes", () => {
  test("確認對話開著時按上一頁", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openList(page);
    await follow(page, "T-1001 第 1 筆");
    await expectItem(page, 1);
    await follow(page, "下一筆（留下紀錄）");
    await expectItem(page, 2);
    await typeDraft(page);
    await closeTab(page, ANNOTATE);
    const dialog = page.getByRole("dialog", { name: "要捨棄還沒送出的內容嗎？" });
    await expect(dialog).toBeVisible();

    await page.goBack();

    await expectItem(page, 1);
    await expect(dialog).toHaveCount(0);
    await expectTitles(page, ["儀表板", LIST, ANNOTATE]);

    await closeTab(page, ANNOTATE);
    await dialog.getByRole("button", { name: "捨棄並關閉" }).click();
    await expectTitles(page, ["儀表板", LIST]);
  });
});

test.describe("every tab is a page of its own", () => {
  test("點頁籤在兩個任務之間切換", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openList(page);
    await follow(page, "T-1001 第 2 筆");
    await expectItem(page, 2);
    await follow(page, "T-1002 第 1 筆");
    await expectItem(page, 1, itemPath(1, "T-1002"));
    await tab(page, ANNOTATE).click();
    await expectItem(page, 2);
    await press(page, "可展開的區段");
    await typeDraft(page, "還沒送出");

    await tab(page, OTHER).click();

    await expectItem(page, 1, itemPath(1, "T-1002"));
    await expectSection(page, false);
    await expect(panel(page).getByLabel("示意作答欄")).toHaveValue("");

    // Closed from the other task: its own page asks, and the way back is that task.
    await closeTab(page, ANNOTATE);
    const dialog = page.getByRole("dialog", { name: "要捨棄還沒送出的內容嗎？" });
    await expect(dialog).toBeVisible();
    await expectActive(page, ANNOTATE);
    await expectItem(page, 2);
    await dialog.getByRole("button", { name: "捨棄並關閉" }).click();
    await expectTitles(page, ["儀表板", LIST, OTHER]);
    await expectActive(page, OTHER);
    await expectItem(page, 1, itemPath(1, "T-1002"));
    await closeTab(page, OTHER);
    await expectTitles(page, ["儀表板", LIST]);
    await expect(dialog).toHaveCount(0);
  });

  test("重開時同一個頁籤已開著就停在目前那一筆", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openList(page);
    await follow(page, "T-1001 第 2 筆");
    await expectItem(page, 2);
    await closeTab(page, ANNOTATE);
    await expectTitles(page, ["儀表板", LIST]);
    await follow(page, "T-1001 第 5 筆");
    await expectItem(page, 5);
    await toList(page);

    const menu = await openOverview(page);
    await menu.getByRole("button", { name: "重開剛關閉的" }).click();

    await expectItem(page, 5);
    await expectActive(page, ANNOTATE);
    await expectTitles(page, ["儀表板", LIST, ANNOTATE]);
  });

  test("沒帶任務代碼不算任何任務", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openList(page);
    await follow(page, "T-1001 第 2 筆");
    await expectItem(page, 2);

    await page.goto("/dev/tabs/item-workspace?role=annotator&sample_id=5");

    // No task can be entered there, so that arrival goes back to the list.
    await expect(heading(page, LIST)).toBeVisible();
    await expectTitles(page, ["儀表板", LIST, ANNOTATE]);
    await tab(page, ANNOTATE).click();
    await expectItem(page, 2);
  });

  test("從清單切到已開著的標記工作區而進不去", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openList(page);
    await follow(page, "T-1001 第 2 筆");
    await expectItem(page, 2);
    await toList(page);
    await press(page, "收回權限 T-1001");

    await follow(page, "T-1001 第 5 筆");

    await expect(heading(page, NOT_FOUND)).toBeVisible();
    await expect(page).toHaveURL(urlIs(itemPath(5)));
    await expectActive(page, ANNOTATE);
    await expectTitles(page, ["儀表板", LIST, ANNOTATE]);
  });
});
