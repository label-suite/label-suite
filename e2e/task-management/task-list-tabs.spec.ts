/**
 * The workspace tabs on the real task list (task-list tasks 8.2: the 07-02 and
 * 07-01 scenarios handed over by #725 and #852, which the /dev/tabs fixtures
 * could only stand in for). Task list tabs with different conditions are
 * different tabs (07-02 §開啟頁籤與去重 同一性), so a journey opens several by
 * loading the list with different queries; every load is judged by the open
 * rule. No journey writes the permission matrix: the access-loss ones live in
 * task-list-matrix.spec.ts. Waits are web-first assertions or expect.poll.
 */
import type { Page } from "@playwright/test";

import { expect, test } from "../shared/fixtures/index.ts";
import { LANDING_PATH, pathIs, signIn } from "../shared/fixtures/roles.ts";
import {
  DESKTOP,
  LIST_PATH,
  PHONE,
  TABLET,
  activeIndex,
  chooseFilter,
  closeTabAt,
  expectNoSideScroll,
  filterButton,
  listHeading,
  listUrl,
  admin,
  member,
  openList,
  openOverview,
  rowOf,
  tabBar,
  tabTitles,
  tabs,
} from "../shared/task-list-page.ts";
import { createTasks, journeyTag } from "../shared/tasks.ts";

/** The conditions of distinct task list tabs, one per status. */
const STATUSES = [
  "draft",
  "dry_run_in_progress",
  "waiting_iaa_confirmation",
  "official_run_in_progress",
  "completed",
] as const;

/** Signs a member in on a desktop. */
async function signedIn(page: Page, viewport = DESKTOP): Promise<void> {
  await page.setViewportSize(viewport);
  await signIn(page, member());
}

/** Loads the list with each query in turn, each one its own tab. */
async function openListTabs(page: Page, queries: readonly string[]): Promise<void> {
  for (const query of queries) await openList(page, query);
}

/** Expects the active tab to be at `index` and the location to be `url`. */
async function expectActiveAt(page: Page, index: number, url: RegExp): Promise<void> {
  await expect.poll(() => activeIndex(page)).toBe(index);
  await expect(page).toHaveURL(url);
}

/** The overview menu's filter box. */
function overviewFilter(menu: ReturnType<Page["getByTestId"]>) {
  return menu.getByRole("combobox");
}

test.describe("the strip on every page", () => {
  test("[07-02-S01] 每一頁都看得到頁籤列", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page, admin());

    for (const [path, title] of [
      [LANDING_PATH, "儀表板"],
      [LIST_PATH, "任務列表"],
      ["/admin/user-management", "使用者管理"],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole("tabpanel").getByRole("heading", { level: 1 })).toBeVisible();
      await expect(tabBar(page)).toBeVisible();
      await expect(tabBar(page).getByRole("tab", { name: title, selected: true })).toBeVisible();
    }
  });

  test("英文介面的頁面名稱 (the task list item of 07-02-S65)", async ({ page }) => {
    await signedIn(page);
    await page.getByRole("banner").getByTestId("lang-toggle").click();

    await page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("link", { name: "Task Management" })
      .click();

    await expect(listHeading(page, "Task List")).toBeVisible();
    await expect(tabBar(page).getByRole("tab", { name: "Task List", selected: true })).toHaveText(
      "Task List",
    );
  });

  test("[07-02-S81] 不提供分割畫面", async ({ page }) => {
    await signedIn(page);
    await openListTabs(page, ["", "?status=draft"]);

    await expect(page.getByRole("tabpanel")).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  });
});

test.describe("opening and switching", () => {
  test("[07-02-S03] 同一頁再點一次切到既有頁籤", async ({ page }) => {
    await signedIn(page);
    const nav = page.getByRole("navigation", { name: "主導覽" });
    await nav.getByRole("link", { name: "任務管理" }).click();
    await expect(listHeading(page)).toBeVisible();
    await nav.getByRole("link", { name: "儀表板" }).click();
    await expect(page).toHaveURL(pathIs(LANDING_PATH));

    await nav.getByRole("link", { name: "任務管理" }).click();

    await expectActiveAt(page, 1, listUrl());
    await expect.poll(() => tabTitles(page)).toEqual(["儀表板", "任務列表"]);
  });

  test("[07-02-S04] 新頁籤插在作用中頁籤右邊", async ({ page }) => {
    await signedIn(page);
    await openList(page);
    await tabs(page).nth(0).click();
    await expect(page).toHaveURL(pathIs(LANDING_PATH));

    await page.getByRole("link", { name: "前往個人設定" }).click();

    await expect.poll(() => tabTitles(page)).toEqual(["儀表板", "個人設定", "任務列表"]);
    await expect.poll(() => activeIndex(page)).toBe(1);
  });

  test("[07-02-S05] 按住 Ctrl 點擊交給瀏覽器", async ({ page, context }) => {
    await signedIn(page);
    await openList(page);
    const before = await tabTitles(page);

    const opened = context.waitForEvent("page");
    await page
      .getByRole("tabpanel")
      .getByRole("link", { name: "新增任務" })
      .click({ modifiers: ["ControlOrMeta"] });

    await (await opened).close();
    await expect(page).toHaveURL(listUrl());
    expect(await tabTitles(page)).toEqual(before);
  });

  test("上一頁只在同一個頁籤內移動（列表端）(the list end of 07-02-S25)", async ({ page }) => {
    const owner = member();
    createTasks({
      creator: owner,
      name: `分頁 ${journeyTag()}`,
      count: 25,
      members: [{ account: owner, role: "annotator" }],
    });
    await page.setViewportSize(DESKTOP);
    await signIn(page, owner);
    await page
      .getByRole("navigation", { name: "主導覽" })
      .getByRole("link", { name: "任務管理" })
      .click();
    await expect(listHeading(page)).toBeVisible();
    const panel = page.getByRole("tabpanel");
    await chooseFilter(page, "狀態", "草稿");
    await panel.getByRole("button", { name: "任務名稱" }).click();
    await expect(page).toHaveURL(listUrl("?status=draft&sort=task_name.asc"));
    await panel.getByRole("button", { name: "下一頁" }).click();
    await expect(page).toHaveURL(listUrl("?status=draft&sort=task_name.asc&page=2"));

    await page.goBack();

    await expect.poll(() => activeIndex(page)).toBe(1);
    await expect.poll(() => tabTitles(page)).toEqual(["儀表板", "任務列表"]);
    await expect(page).toHaveURL(listUrl("?status=draft&sort=task_name.asc&page=2"));
  });
});

test.describe("switching back restores the view", () => {
  test("[07-02-S19] 切回頁籤還原子分頁與捲動", async ({ page }) => {
    const owner = member();
    const tag = journeyTag();
    createTasks({
      creator: owner,
      name: `還原 ${tag}`,
      count: 45,
      members: [{ account: owner, role: "annotator" }],
    });
    await page.setViewportSize({ width: 1280, height: 600 });
    await signIn(page, owner);
    await openList(page, `?keyword=${tag}&status=draft`);
    await page.getByRole("tabpanel").getByRole("button", { name: "下一頁" }).click();
    await expect(page.getByText("共 45 筆 · 第 2 / 3 頁")).toBeVisible();
    await page.evaluate(() => {
      window.scrollTo(0, 400);
    });
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(400);

    await tabs(page).nth(0).click();
    await expect(page).toHaveURL(pathIs(LANDING_PATH));
    await tabs(page).nth(1).click();

    await expect(page).toHaveURL(listUrl(`?keyword=${tag}&status=draft&page=2`));
    await expect(page.getByText("共 45 筆 · 第 2 / 3 頁")).toBeVisible();
    await expect(filterButton(page, "狀態")).toHaveText("草稿");
    await expect(page.getByRole("searchbox")).toHaveValue(tag);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(400);
  });

  test("[07-02-S20] 已載入過的頁籤不顯示載入中", async ({ page }) => {
    const owner = member();
    const name = `已載入 ${journeyTag()}`;
    createTasks({ creator: owner, name, members: [{ account: owner, role: "annotator" }] });
    await signedInAs(page, owner);
    await openList(page);
    await expect(rowOf(page, name)).toBeVisible();
    await tabs(page).nth(0).click();
    await expect(page).toHaveURL(pathIs(LANDING_PATH));
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/api/v1/tasks?**", async (route) => {
      await held;
      await route.fallback();
    });

    await tabs(page).nth(1).click();

    // The re-check is held back; the last answer is already on screen, no skeleton.
    await expect(rowOf(page, name)).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "載入中" })).toHaveCount(0);
    release();
    await page.unrouteAll({ behavior: "wait" });
  });

  test("[07-02-S82] 表格翻頁不受影響", async ({ page }) => {
    const owner = member();
    const tag = journeyTag();
    createTasks({
      creator: owner,
      name: `翻頁 ${tag}`,
      count: 25,
      members: [{ account: owner, role: "annotator" }],
    });
    await signedInAs(page, owner);
    await openList(page, `?keyword=${tag}`);
    const panel = page.getByRole("tabpanel");
    await panel.getByRole("button", { name: "下一頁" }).click();
    await expect(panel.getByText("共 25 筆 · 第 2 / 2 頁")).toBeVisible();

    await tabs(page).nth(0).click();
    await tabs(page).nth(1).click();
    await expect(panel.getByText("共 25 筆 · 第 2 / 2 頁")).toBeVisible();
    await panel.getByRole("button", { name: "上一頁" }).click();

    await expect(panel.getByText("共 25 筆 · 第 1 / 2 頁")).toBeVisible();
    await expect(page).toHaveURL(listUrl(`?keyword=${tag}`));
    await expect.poll(() => tabTitles(page)).toEqual(["儀表板", "任務列表"]);
  });
});

/** Signs `account` in on a desktop. */
async function signedInAs(page: Page, account: Parameters<typeof signIn>[1]): Promise<void> {
  await page.setViewportSize(DESKTOP);
  await signIn(page, account);
}

test.describe("one browser tab only", () => {
  test("[07-02-S21] 重新整理後頁籤還在", async ({ page }) => {
    await signedIn(page);
    await openListTabs(page, ["", "?status=draft"]);
    await tabs(page).nth(1).click();
    await expect(page).toHaveURL(listUrl());

    await page.reload();

    await expect(listHeading(page)).toBeVisible();
    await expect.poll(() => tabTitles(page)).toEqual(["儀表板", "任務列表", "任務列表"]);
    await expectActiveAt(page, 1, listUrl());
  });

  test("[07-02-S22] 另開瀏覽器分頁從空白開始", async ({ page, context }) => {
    await signedIn(page);
    await openListTabs(page, ["", "?status=draft"]);

    const other = await context.newPage();
    await other.setViewportSize(DESKTOP);
    await other.goto(`${LIST_PATH}?status=completed`);

    await expect(listHeading(other)).toBeVisible();
    await expect.poll(() => tabTitles(other)).toEqual(["任務列表"]);
    await other.close();
    await expect.poll(() => tabTitles(page)).toEqual(["儀表板", "任務列表", "任務列表"]);
  });
});

test.describe("recently closed", () => {
  test("[07-02-S31] 重開依後關的先出", async ({ page }) => {
    await signedIn(page);
    await openListTabs(page, ["?status=draft", "?status=completed"]);
    await closeTabAt(page, 1);
    await expect.poll(() => tabTitles(page)).toHaveLength(2);
    await closeTabAt(page, 1);
    await expect.poll(() => tabTitles(page)).toEqual(["儀表板"]);

    await (await openOverview(page)).getByRole("button", { name: "重開剛關閉的" }).click();
    await expect(page).toHaveURL(listUrl("?status=completed"));
    await (await openOverview(page)).getByRole("button", { name: "重開剛關閉的" }).click();

    await expect(page).toHaveURL(listUrl("?status=draft"));
  });

  test("[07-02-S32] 最近關閉的清單滿了丟最舊", async ({ page }) => {
    test.slow();
    await signedIn(page);
    const queries = [
      ...STATUSES.map((status) => `?status=${status}`),
      ...STATUSES.map((status) => `?status=${status}&limit=50`),
      "?limit=100",
    ];
    for (const query of queries) {
      await openList(page, query);
      await closeTabAt(page, await activeIndex(page));
      await expect.poll(() => tabTitles(page)).toEqual(["儀表板"]);
    }

    // The browser tab's stored copy holds the closed list (frontend-routes §工作頁籤).
    const closed = await page.evaluate(() => {
      const raw = window.sessionStorage.getItem("labelsuite.workspaceTabs") ?? "{}";
      const find = (value: unknown): unknown[] => {
        if (typeof value !== "object" || value === null) return [];
        if ("recentlyClosed" in value && Array.isArray(value.recentlyClosed)) {
          return value.recentlyClosed;
        }
        return Object.values(value).flatMap(find);
      };
      return find(JSON.parse(raw)).map((entry) =>
        typeof entry === "object" && entry !== null && "url" in entry ? String(entry.url) : "",
      );
    });
    expect(closed).toHaveLength(10);
    expect(closed[0]).toBe(`${LIST_PATH}?limit=100`);
    expect(closed).not.toContain(`${LIST_PATH}?status=draft`);

    await (await openOverview(page)).getByRole("button", { name: "重開剛關閉的" }).click();

    await expect(page).toHaveURL(listUrl("?limit=100"));
  });

  test("[07-02-S33] 重開撞到已開的頁籤", async ({ page }) => {
    await signedIn(page);
    await openList(page, "?status=draft");
    await closeTabAt(page, 1);
    await expect.poll(() => tabTitles(page)).toEqual(["儀表板"]);
    await openList(page, "?status=draft");
    await tabs(page).nth(0).click();
    await expect(page).toHaveURL(pathIs(LANDING_PATH));

    const menu = await openOverview(page);
    await menu.getByRole("button", { name: "重開剛關閉的" }).click();

    await expectActiveAt(page, 1, listUrl("?status=draft"));
    await expect.poll(() => tabTitles(page)).toEqual(["儀表板", "任務列表"]);
    await expect(
      (await openOverview(page)).getByRole("button", { name: "重開剛關閉的" }),
    ).toBeDisabled();
  });

  test("[07-02-S37] 全部關閉後可以逐一重開", async ({ page }) => {
    await signedIn(page);
    await openListTabs(page, ["?status=draft", "?status=completed"]);

    await (await openOverview(page)).getByRole("button", { name: "全部關閉" }).click();
    await expect(tabs(page)).toHaveCount(0);
    const back: string[] = [];
    for (let n = 0; n < 3; n += 1) {
      await (await openOverview(page)).getByRole("button", { name: "重開剛關閉的" }).click();
      await expect(page.getByRole("tabpanel").getByRole("heading", { level: 1 })).toBeVisible();
      back.push(new URL(page.url()).pathname + new URL(page.url()).search);
    }

    expect(back).toEqual(
      [LANDING_PATH, `${LIST_PATH}?status=draft`, `${LIST_PATH}?status=completed`].reverse(),
    );
    await expect(tabs(page)).toHaveCount(3);
  });
});

test.describe("the overview menu", () => {
  test("[07-02-S43] 總覽選單的篩選", async ({ page }) => {
    await signedIn(page);
    await page.getByRole("banner").getByTestId("lang-toggle").click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Dashboard");
    await page.goto(`${LIST_PATH}?status=draft`);
    await expect(listHeading(page, "Task List")).toBeVisible();
    await page.goto("/account/profile");
    await expect(page.getByRole("tabpanel").getByRole("heading", { level: 1 })).toBeVisible();

    const menu = await openOverview(page);
    await overviewFilter(menu).fill("task list");

    await expect(menu.getByRole("option")).toHaveCount(1);
    await expect(menu.getByRole("option")).toHaveText(/Task List/);
  });

  test("[07-02-S45] 總覽選單不比對網址參數", async ({ page }) => {
    await signedIn(page);
    await openListTabs(page, ["?status=draft"]);

    const menu = await openOverview(page);
    await overviewFilter(menu).fill("draft");

    await expect(menu.getByRole("option")).toHaveCount(0);
  });

  test("[07-02-S46] 點總覽選單的項目切換頁籤", async ({ page }) => {
    await signedIn(page);
    await openListTabs(page, ["?status=draft"]);

    const menu = await openOverview(page);
    await menu.getByRole("option").nth(0).click();

    await expectActiveAt(page, 0, pathIs(LANDING_PATH));
    await expect(menu).toBeHidden();
  });

  test("[07-02-S76] 選單內 Enter 切換", async ({ page }) => {
    await signedIn(page);
    await openListTabs(page, ["?status=draft"]);

    const menu = await openOverview(page);
    await overviewFilter(menu).focus();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");

    await expectActiveAt(page, 0, pathIs(LANDING_PATH));
    await expect(menu).toBeHidden();
  });

  test("[07-02-S68] 小螢幕點選單切換頁籤", async ({ page }) => {
    await signedIn(page, PHONE);
    await openListTabs(page, ["?status=draft"]);

    const menu = await openOverview(page);
    await menu.getByRole("option").nth(0).click();

    await expect(page).toHaveURL(pathIs(LANDING_PATH));
    await expect(menu).toBeHidden();
  });

  test("[07-02-S69] 小螢幕開滿頁籤不需左右滑動", async ({ page }) => {
    test.slow();
    await signedIn(page, PHONE);
    await openListTabs(page, ["", ...STATUSES.map((status) => `?status=${status}`), "?limit=50"]);
    await expect(
      page.getByRole("banner").getByRole("button", { name: "已開啟 8 頁" }),
    ).toBeVisible();

    const menu = await openOverview(page);

    await expect(menu.getByRole("option")).toHaveCount(8);
    await expectNoSideScroll(page);
    expect(await menu.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  });

  test("[07-02-S47] 總覽按鈕不隨頁籤列捲動", async ({ page }) => {
    test.slow();
    await signedIn(page, TABLET);
    await openListTabs(page, ["", ...STATUSES.map((status) => `?status=${status}`), "?limit=50"]);
    await expect(tabs(page)).toHaveCount(8);
    const trigger = tabBar(page).getByTestId("workspace-tab-overview-trigger");
    const before = await trigger.boundingBox();

    await page.getByTestId("workspace-tab-strip").evaluate((strip) => {
      strip.scrollLeft = strip.scrollWidth;
    });

    await expect.poll(async () => (await trigger.boundingBox())?.x).toBe(before?.x);
    await expectNoSideScroll(page);
  });
});

test.describe("keyboard", () => {
  test("[07-02-S48] Alt 加數字切換頁籤", async ({ page }) => {
    await signedIn(page);
    await openListTabs(page, ["?status=draft"]);
    await page.locator("body").focus();

    await page.keyboard.press("Alt+Digit1");
    await expectActiveAt(page, 0, pathIs(LANDING_PATH));
    await page.keyboard.press("Alt+Digit2");
    await expectActiveAt(page, 1, listUrl("?status=draft"));
    await page.keyboard.press("Alt+Digit5");
    await expectActiveAt(page, 1, listUrl("?status=draft"));
  });

  test("[07-02-S49] 修飾鍵改變字元時仍能切換", async ({ page }) => {
    await signedIn(page);
    await openListTabs(page, ["?status=draft"]);
    await page.locator("body").focus();

    // A layout where Alt+1 types ¡: the key is the character, the code stays Digit1.
    await page.evaluate(() => {
      document.body.dispatchEvent(
        new KeyboardEvent("keydown", { code: "Digit1", key: "¡", altKey: true, bubbles: true }),
      );
    });

    await expectActiveAt(page, 0, pathIs(LANDING_PATH));
  });

  test("[07-02-S51] Alt+W 關閉作用中頁籤", async ({ page }) => {
    await signedIn(page);
    await openListTabs(page, ["?status=draft", "?status=completed"]);
    await tabs(page).nth(1).click();
    await expect(page).toHaveURL(listUrl("?status=draft"));
    await page.locator("body").focus();

    await page.keyboard.press("Alt+KeyW");

    await expect.poll(() => tabTitles(page)).toEqual(["儀表板", "任務列表"]);
    await expectActiveAt(page, 1, listUrl("?status=completed"));
    await expect(tabs(page).nth(1)).toBeFocused();
  });

  test("[07-02-S52] 輸入框內不攔截數字鍵", async ({ page }) => {
    await signedIn(page);
    await openListTabs(page, ["?status=draft"]);
    const search = page.getByRole("searchbox");
    await search.focus();

    await page.keyboard.press("Alt+Digit1");

    await expect(page).toHaveURL(listUrl("?status=draft"));
    await expect(search).toBeFocused();
  });

  test("[07-02-S71] 頁籤上按 Enter 才切換", async ({ page }) => {
    await signedIn(page);
    await openListTabs(page, ["?status=draft"]);
    await tabs(page).nth(1).focus();

    await page.keyboard.press("ArrowLeft");
    await expect(page).toHaveURL(listUrl("?status=draft"));
    await expect(tabs(page).nth(0)).toBeFocused();
    await page.keyboard.press("Enter");

    await expectActiveAt(page, 0, pathIs(LANDING_PATH));
  });
});

test.describe("closing and focus", () => {
  test("[07-01-S60] 關閉作用中的頁籤後焦點移動", async ({ page }) => {
    await signedIn(page);
    await openListTabs(page, ["?status=draft", "?status=completed"]);
    await tabs(page).nth(1).click();
    await expect(page).toHaveURL(listUrl("?status=draft"));

    await closeTabAt(page, 1);

    await expectActiveAt(page, 1, listUrl("?status=completed"));
    await expect(tabs(page).nth(1)).toBeFocused();
  });

  test("[07-01-S61] 關閉最右側的作用中頁籤後焦點移動", async ({ page }) => {
    await signedIn(page);
    await openListTabs(page, ["?status=draft", "?status=completed"]);

    await closeTabAt(page, 2);

    await expectActiveAt(page, 1, listUrl("?status=draft"));
    await expect(tabs(page).nth(1)).toBeFocused();
  });

  test("[07-01-S62] 關閉非作用中的頁籤不動焦點", async ({ page }) => {
    await signedIn(page);
    await openListTabs(page, ["?status=draft", "?status=completed"]);
    const search = page.getByRole("searchbox");
    await search.focus();

    // A pointer press that does not take focus, so where focus was can be checked.
    await tabBar(page)
      .getByRole("button", { name: "關閉 任務列表", includeHidden: true })
      .first()
      .dispatchEvent("click");

    await expect.poll(() => tabTitles(page)).toEqual(["儀表板", "任務列表"]);
    await expectActiveAt(page, 1, listUrl("?status=completed"));
    await expect(search).toBeFocused();
  });
});
