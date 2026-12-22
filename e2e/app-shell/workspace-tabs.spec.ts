/**
 * The workspace tabs in a real browser (spec workspace-tabs; frontend-i18n
 * 「夾具頁沒有掛載時夾具頁籤的標題仍畫得出來」; workspace-tabs task 7.1). Real
 * backend and Vite dev server: the tab fixtures under /dev/tabs exist only in
 * development mode. Every journey signs in its own account. Waits are
 * web-first assertions or expect.poll; there is no fixed sleep.
 */
import type { Locator, Page } from "@playwright/test";

import { createAccount, type TestAccount } from "../shared/accounts.ts";
import { expect, test } from "../shared/fixtures/index.ts";

const LOGIN_PATH = "/account/login";
const LANDING_PATH = "/dashboard/dashboard";
const CATALOG = "頁籤夾具";
const DESKTOP = { width: 1280, height: 800 };
const TABLET = { width: 820, height: 1180 };
const PHONE = { width: 375, height: 667 };
const NEWS = "新聞情緒標記";
const HAN = /[㐀-鿿]/;

/** Matches a path on the base URL, optionally with an exact query. */
function urlIs(pathAndQuery: string): RegExp {
  const escaped = pathAndQuery.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^[a-z]+://[^/]+${escaped}$`);
}

/** Signs `account` in through the page in Chinese and waits for the landing page. */
async function signIn(page: Page, account: TestAccount = createAccount()): Promise<TestAccount> {
  await page.goto(LOGIN_PATH);
  await page.getByLabel("電子郵件").fill(account.email);
  await page.getByLabel("密碼", { exact: true }).fill(account.passphrase);
  await page.getByRole("button", { name: "登入", exact: true }).click();
  await expect(page).toHaveURL(urlIs(LANDING_PATH));
  await expect(page.getByRole("navigation", { name: "主導覽" })).toBeVisible();
  return account;
}

function tabBar(page: Page): Locator {
  return page.getByTestId("workspace-tab-bar");
}

function tab(page: Page, title: string): Locator {
  // includeHidden: a page's own modal dialog hides the strip from the accessibility tree.
  return tabBar(page).getByRole("tab", { name: title, exact: true, includeHidden: true });
}

function panel(page: Page): Locator {
  return page.getByRole("tabpanel");
}

function heading(page: Page, name: string): Locator {
  return panel(page).getByRole("heading", { level: 1, name, exact: true });
}

/** The tab titles, left to right. */
async function titles(page: Page): Promise<string[]> {
  return tabBar(page)
    .getByRole("tab")
    .evaluateAll((all) => all.map((each) => each.getAttribute("title") ?? ""));
}

async function expectTitles(page: Page, expected: string[]): Promise<void> {
  await expect.poll(() => titles(page)).toEqual(expected);
}

async function expectActive(page: Page, title: string): Promise<void> {
  await expect(tab(page, title)).toHaveAttribute("aria-selected", "true");
}

/** Opens the fixture catalog by URL (a page load) and waits for it. */
async function openCatalog(page: Page): Promise<void> {
  await page.goto("/dev/tabs");
  await expect(heading(page, CATALOG)).toBeVisible();
}

/** Switches to the catalog tab. */
async function toCatalog(page: Page): Promise<void> {
  await tab(page, CATALOG).click();
  await expect(heading(page, CATALOG)).toBeVisible();
}

/** The catalog's list item of sample task `id`. */
function taskItem(page: Page, id: string): Locator {
  return panel(page)
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { level: 3, name: new RegExp(`^${id}`) }) });
}

/** From the catalog tab, follows the link `name` (of task `id` when given). */
async function fromCatalog(page: Page, name: string, id?: string): Promise<void> {
  await toCatalog(page);
  const scope = id === undefined ? panel(page) : taskItem(page, id);
  await scope.getByRole("link", { name, exact: true }).click();
  await expect(heading(page, CATALOG)).toHaveCount(0);
}

/** From the catalog tab, presses a task control such as 收回權限. */
async function control(page: Page, label: string, id: string): Promise<void> {
  await toCatalog(page);
  await page.getByRole("button", { name: `${label} ${id}`, exact: true }).click();
}

/**
 * Clicks a tab's close button. An inactive tab shows it only on hover or
 * focus (it keeps its width with visibility), so hover the tab first.
 */
async function closeTab(page: Page, title: string): Promise<void> {
  await tab(page, title).hover();
  await tabBar(page)
    .getByRole("button", { name: `關閉 ${title}`, exact: true })
    .click();
}

/** Loads `path` and waits until its page is drawn in the tab panel. */
async function load(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect(panel(page).getByRole("heading", { level: 1 })).toBeVisible();
}

async function openOverview(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: /^已開啟 \d+ 頁$/ }).click();
  const menu = page.getByTestId("workspace-tab-overview-menu");
  await expect(menu).toBeVisible();
  return menu;
}

/** Opens six plain fixtures A–F from the catalog: with 儀表板 and the catalog, eight tabs. */
async function fillToEight(page: Page): Promise<void> {
  await openCatalog(page);
  for (const slot of ["A", "B", "C", "D", "E", "F"]) {
    await fromCatalog(page, `示範頁面 ${slot}`);
    await expect(heading(page, `示範頁面 ${slot}`)).toBeVisible();
  }
  await expect(tabBar(page).getByRole("tab")).toHaveCount(8);
}

/** Types into the sample answer field of the workspace or new-task fixture on screen. */
async function typeDraft(page: Page, text = "x"): Promise<void> {
  await panel(page).getByLabel("示意作答欄").fill(text);
}

/** Records, from now on, every level-one heading and loading status the page draws. */
async function recordDrawing(page: Page): Promise<void> {
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { __drawn: seen });
    const note = () => {
      const panelElement = document.querySelector('[role="tabpanel"]');
      const text = panelElement?.querySelector("h1")?.textContent ?? "";
      const loading = panelElement?.querySelector('[role="status"]') === null ? "" : "loading";
      const entry = `${text}|${loading}`;
      if (seen.at(-1) !== entry) seen.push(entry);
    };
    new MutationObserver(note).observe(document.body, { subtree: true, childList: true });
  });
}

async function drawn(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const value: unknown = Reflect.get(window, "__drawn");
    return Array.isArray(value) ? value.map(String) : [];
  });
}

test.describe("the tab strip everywhere", () => {
  test("每一頁都看得到頁籤列", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await expectTitles(page, ["儀表板"]);
    await expectActive(page, "儀表板");
    await page.getByRole("banner").getByRole("button", { name: "登出" }).click();
    await expect(page).toHaveURL(urlIs(LOGIN_PATH));

    await signIn(page, createAccount({ name: "管理員", role: "super_admin" }));
    await expect(tabBar(page)).toBeVisible();
    await openCatalog(page);
    await fromCatalog(page, "使用者管理");
    await expect(tabBar(page)).toBeVisible();
    await expectActive(page, "使用者管理");
    await fromCatalog(page, "角色設定");
    await expectActive(page, "角色設定");

    await page.getByRole("banner").getByRole("button", { name: "登出" }).click();
    await expect(page).toHaveURL(urlIs(LOGIN_PATH));
    await expect(tabBar(page)).toHaveCount(0);
    await expect(page.getByTestId("workspace-tab-overview-trigger")).toHaveCount(0);
  });

  test("英文介面的頁面名稱", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await page.getByRole("banner").getByTestId("lang-toggle").click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expectTitles(page, ["Dashboard"]);
    const pages = [
      ["profile", "Profile"],
      ["task-list", "Task List"],
      ["task-new", "New Task"],
      ["annotation-list", "Annotation List"],
      ["dataset-analysis-list", "Dataset Analysis List"],
      ["user-management", "User Management"],
      ["role-settings", "Role Settings"],
      ["data-import", "Data Import & Versions"],
    ] as const;

    // Opened one after another; the newest tab is always the one just opened
    // (nine pages exceed the cap of eight, so the oldest leaves at the end).
    for (const [key, name] of pages) {
      await page.goto(`/dev/tabs/pages/${key}`);
      await expect(tabBar(page).getByRole("tab").last()).toHaveAttribute("title", name);
      await expectActive(page, name);
      await expect(tab(page, name).locator("[data-tone]")).toHaveCount(0);
    }
  });

  test("資料匯入與版本沒有小標籤", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await page.goto("/dev/tabs/pages/data-import");

    await expectActive(page, "資料匯入與版本");
    await expect(tab(page, "資料匯入與版本").locator("[data-tone]")).toHaveCount(0);
    await page.getByRole("banner").getByTestId("lang-toggle").click();
    await expectActive(page, "Data Import & Versions");
  });

  test("[07-02-S02] 頁籤列與總覽按鈕只有一個", async ({ page }) => {
    await signIn(page);
    for (const viewport of [DESKTOP, TABLET]) {
      await page.setViewportSize(viewport);
      await expect(tabBar(page)).toBeVisible();
      await expect(
        page.getByRole("banner").getByTestId("workspace-tab-overview-trigger"),
      ).toHaveCount(0);
    }
    await page.setViewportSize(PHONE);
    await expect(tabBar(page)).toHaveCount(0);
    await expect(
      page.getByRole("banner").getByTestId("workspace-tab-overview-trigger"),
    ).toBeVisible();
  });

  test("[07-02-S05] 按住 Ctrl 點擊交給瀏覽器", async ({ page, context }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    const link = page
      .getByRole("navigation", { name: "主導覽" })
      .getByRole("link", { name: "任務管理" });

    for (const click of [
      () => link.click({ modifiers: ["ControlOrMeta"] }),
      () => link.click({ modifiers: ["Shift"] }),
      () => link.click({ button: "middle" }),
    ]) {
      const opened = context.waitForEvent("page");
      await click();
      const other = await opened;
      await other.close();
      await expectTitles(page, ["儀表板"]);
      await expect(page).toHaveURL(urlIs(LANDING_PATH));
    }
  });
});

test.describe("opening and switching", () => {
  test("同一頁再點一次切到既有頁籤", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openCatalog(page);
    await expectActive(page, CATALOG);

    await page
      .getByRole("navigation", { name: "主導覽" })
      .getByRole("link", { name: "儀表板" })
      .click();

    await expectActive(page, "儀表板");
    await expectTitles(page, ["儀表板", CATALOG]);
    await expect(page.getByText("已切換至既有頁籤")).toHaveCount(0);
  });

  test("新頁籤插在作用中頁籤右邊", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openCatalog(page);
    await fromCatalog(page, "示範頁面 A");
    await fromCatalog(page, "示範頁面 B");
    await toCatalog(page);

    await fromCatalog(page, "示範頁面 C");

    await expectTitles(page, ["儀表板", CATALOG, "示範頁面 C", "示範頁面 B", "示範頁面 A"]);
    await expectActive(page, "示範頁面 C");
  });

  test("頁內切換撞到已開的頁籤", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openCatalog(page);
    await fromCatalog(page, "示範頁面 A");
    await panel(page).getByRole("link", { name: "成員" }).click();
    await expect(page).toHaveURL(urlIs("/dev/tabs/plain/a?view=members"));
    await fromCatalog(page, "示範頁面 A");
    await panel(page).getByRole("link", { name: "總覽" }).click();
    await expect(page).toHaveURL(urlIs("/dev/tabs/plain/a?view=overview"));
    await expect(tabBar(page).getByRole("tab")).toHaveCount(4);

    await panel(page).getByRole("link", { name: "成員" }).click();

    await expect(page).toHaveURL(urlIs("/dev/tabs/plain/a?view=members"));
    await expect(page.getByText("已切換至既有頁籤", { exact: true })).toBeVisible();
    await expect(tabBar(page).getByRole("tab")).toHaveCount(4);
    const plain = tabBar(page).getByRole("tab", { name: "示範頁面 A" });
    // The second 示範頁面 A opened to the right of the catalog, before the first.
    await plain.nth(0).click();
    await expect(page).toHaveURL(urlIs("/dev/tabs/plain/a?view=overview"));
  });

  test("達上限時淘汰最久沒用的", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await fillToEight(page);

    await fromCatalog(page, "示範頁面 G");

    await expect(tabBar(page).getByRole("tab")).toHaveCount(8);
    await expect(tab(page, "儀表板")).toHaveCount(0);
    await expectActive(page, "示範頁面 G");
    await expect(page.locator('[data-slot="toast"]')).toHaveCount(0);
    await (await openOverview(page)).getByRole("button", { name: "重開剛關閉的" }).click();
    await expectActive(page, "儀表板");
  });

  test("全部都有未儲存變更時擋下", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openCatalog(page);
    await closeTab(page, "儀表板");
    const opened: [string, string][] = [
      ["標記", "T-1001"],
      ["審核", "T-1001"],
      ["例外處置", "T-1001"],
      ["標記", "T-1002"],
      ["審核", "T-1002"],
      ["例外處置", "T-1002"],
      ["標記", "T-1004"],
      ["審核", "T-1004"],
    ];
    for (const [mode, id] of opened) {
      await fromCatalog(page, mode, id);
      await typeDraft(page);
    }
    // The eighth unsaved tab evicted the catalog, the only tab without unsaved changes.
    await expect(tab(page, CATALOG)).toHaveCount(0);
    await expect(tabBar(page).getByRole("tab")).toHaveCount(8);
    const before = page.url();

    await page.goto("/dev/tabs/plain/a");

    await expect(page).toHaveURL(before);
    await expect(tabBar(page).getByRole("tab")).toHaveCount(8);
    await expect(
      page.getByText(
        "已開 8 個頁籤，而且每一個都有還沒送出的內容。請先送出或關閉其中一個，再開新的頁面。",
        { exact: true },
      ),
    ).toBeVisible();
  });

  test("審核還沒送出也算未儲存", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openCatalog(page);
    await fromCatalog(page, "審核", "T-1001");
    await typeDraft(page);
    await toCatalog(page);

    await closeTab(page, `審核 ${NEWS}`);

    await expectActive(page, `審核 ${NEWS}`);
    await expect(page.getByRole("dialog", { name: "要捨棄還沒送出的內容嗎？" })).toBeVisible();
  });
});

test.describe("switching back restores the view", () => {
  test("切回頁籤還原子分頁與捲動", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openCatalog(page);
    await fromCatalog(page, "示範頁面 A");
    await panel(page).getByRole("link", { name: "成員" }).click();
    await panel(page).getByRole("link", { name: "篩選 alpha" }).click();
    await panel(page).getByRole("link", { name: "下一頁" }).click();
    await panel(page).getByRole("link", { name: "下一頁" }).click();
    await expect(page).toHaveURL(urlIs("/dev/tabs/plain/a?view=members&q=alpha&page=3"));
    await page.evaluate(() => {
      window.scrollTo(0, 600);
    });
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(600);

    await toCatalog(page);
    await tab(page, "示範頁面 A").click();

    await expect(page).toHaveURL(urlIs("/dev/tabs/plain/a?view=members&q=alpha&page=3"));
    await expect(page.getByTestId("fixture-view-state")).toHaveText(
      "子分頁 members，篩選 alpha，第 3 頁",
    );
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(600);
  });

  test("leaving by a sidebar link keeps the scroll position for the way back", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openCatalog(page);
    await fromCatalog(page, "示範頁面 A");
    await page.evaluate(() => {
      window.scrollTo(0, 600);
    });
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(600);

    await page
      .getByRole("navigation", { name: "主導覽" })
      .getByRole("link", { name: "儀表板" })
      .click();
    await expectActive(page, "儀表板");
    await tab(page, "示範頁面 A").click();

    await expect(heading(page, "示範頁面 A")).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(600);
  });

  test("已載入過的頁籤不顯示載入中", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openCatalog(page);
    await fromCatalog(page, "任務詳情", "T-1001");
    await expect(heading(page, `任務詳情 ${NEWS}`)).toBeVisible();
    await toCatalog(page);
    await recordDrawing(page);

    await tab(page, `詳情 ${NEWS}`).click();

    await expect(heading(page, `任務詳情 ${NEWS}`)).toBeVisible();
    const seen = (await drawn(page)).filter((entry) => entry !== `${CATALOG}|` && entry !== "|");
    expect(seen.some((entry) => entry.endsWith("|loading"))).toBe(false);
    expect(seen[0]).toBe(`任務詳情 ${NEWS}|`);
  });

  test("試標與正式標記各一個頁籤比對", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openCatalog(page);
    await fromCatalog(page, "試標 R1", "T-1001");
    await panel(page).getByRole("link", { name: "篩選 alpha" }).click();
    await page.evaluate(() => {
      window.scrollTo(0, 400);
    });
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(400);
    await fromCatalog(page, "正式", "T-1001");
    await page.evaluate(() => {
      window.scrollTo(0, 0);
    });

    for (let round = 0; round < 3; round += 1) {
      await tab(page, `試標 R1 ${NEWS}`).click();
      await expect(page).toHaveURL(/stage=dry_run&round=1&q=alpha$/);
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(400);
      await tab(page, `正式 ${NEWS}`).click();
      await expect(page).toHaveURL(/stage=official$/);
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    }
  });

  test("上一頁只在同一個頁籤內移動", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openCatalog(page);
    await fromCatalog(page, "示範頁面 A");
    await panel(page).getByRole("link", { name: "總覽" }).click();
    await panel(page).getByRole("link", { name: "成員" }).click();

    await page.goBack();
    await expect(page).toHaveURL(urlIs("/dev/tabs/plain/a?view=overview"));
    await expectActive(page, "示範頁面 A");
    await expect(tabBar(page).getByRole("tab")).toHaveCount(3);

    await page.goBack();
    await expectActive(page, "示範頁面 A");
    await page.goBack();
    await expectActive(page, "示範頁面 A");
    await expect(page).toHaveURL(/\/dev\/tabs\/plain\/a/);
    await expect(tabBar(page).getByRole("tab")).toHaveCount(3);
  });

  test("表格翻頁不受影響", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openCatalog(page);
    await fromCatalog(page, "示範頁面 A");
    await panel(page).getByRole("link", { name: "下一頁" }).click();
    await expect(page).toHaveURL(urlIs("/dev/tabs/plain/a?page=2"));
    await toCatalog(page);
    await tab(page, "示範頁面 A").click();
    await expect(page.getByTestId("fixture-view-state")).toContainText("第 2 頁");

    await panel(page).getByRole("link", { name: "下一頁" }).click();

    await expect(page).toHaveURL(urlIs("/dev/tabs/plain/a?page=3"));
    await expect(page.getByTestId("fixture-view-state")).toContainText("第 3 頁");
    await expect(tabBar(page).getByRole("tab")).toHaveCount(3);
  });

  test("沒寫進網址的狀態還原不回來", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openCatalog(page);
    await fromCatalog(page, "示範頁面 A");
    await panel(page).getByRole("link", { name: "成員" }).click();
    const section = () => panel(page).getByRole("button", { name: "可展開的區段" });
    await section().click();
    await expect(section()).toHaveAttribute("aria-expanded", "true");

    await toCatalog(page);
    await tab(page, "示範頁面 A").click();

    await expect(section()).toHaveAttribute("aria-expanded", "false");
    await expect(page).toHaveURL(urlIs("/dev/tabs/plain/a?view=members"));
  });

  test("不提供分割畫面", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openCatalog(page);
    await fromCatalog(page, "示範頁面 A");

    await expect(page.getByRole("tabpanel")).toHaveCount(1);
    await expect(panel(page).getByRole("heading", { level: 1 })).toHaveText(["示範頁面 A"]);
    await expect(page.getByRole("heading", { level: 1, name: CATALOG })).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1, name: "儀表板" })).toHaveCount(0);
  });
});

test.describe("one browser tab only", () => {
  test("重新整理後頁籤還在", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openCatalog(page);
    await fromCatalog(page, "示範頁面 A");
    await toCatalog(page);

    await page.reload();

    await expectTitles(page, ["儀表板", CATALOG, "示範頁面 A"]);
    await expectActive(page, CATALOG);
    await expect(heading(page, CATALOG)).toBeVisible();
  });

  test("另開瀏覽器分頁從空白開始", async ({ page, context }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openCatalog(page);
    await fromCatalog(page, "示範頁面 A");

    const other = await context.newPage();
    await other.goto(LANDING_PATH);

    await expectTitles(other, ["儀表板"]);
    await expectTitles(page, ["儀表板", CATALOG, "示範頁面 A"]);
    await other.close();
  });

  test("[07-02-S78] 瀏覽器不讓記東西時退回單頁籤", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await page.addInitScript(() => {
      Object.defineProperty(window, "sessionStorage", {
        configurable: true,
        get() {
          throw new DOMException("denied", "SecurityError");
        },
      });
    });

    await page.goto(LANDING_PATH);

    await expectTitles(page, ["儀表板"]);
    await expect(page.getByRole("heading", { level: 1, name: "儀表板" })).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("登出後下一位從空白開始", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openCatalog(page);
    await fromCatalog(page, "任務詳情", "T-1001");
    await expectActive(page, `詳情 ${NEWS}`);
    await closeTab(page, CATALOG);

    await page.getByRole("banner").getByRole("button", { name: "登出" }).click();
    await expect(page).toHaveURL(urlIs(LOGIN_PATH));
    await signIn(page);

    await expectTitles(page, ["儀表板"]);
    const menu = await openOverview(page);
    await expect(menu).not.toContainText(NEWS);
    await expect(menu.getByRole("button", { name: "重開剛關閉的" })).toBeDisabled();
  });

  test("登入狀態失效後頁籤清空", async ({ page, context }) => {
    await page.setViewportSize(DESKTOP);
    const account = await signIn(page);
    await openCatalog(page);
    await fromCatalog(page, "任務詳情", "T-1001");
    await expectActive(page, `詳情 ${NEWS}`);
    await closeTab(page, CATALOG);

    await context.clearCookies();
    await page
      .getByRole("navigation", { name: "主導覽" })
      .getByRole("link", { name: "儀表板" })
      .click();
    await expect(page).toHaveURL(urlIs(LOGIN_PATH));
    await signIn(page, account);

    await expectTitles(page, ["儀表板"]);
    const menu = await openOverview(page);
    await expect(menu.getByRole("button", { name: "重開剛關閉的" })).toBeDisabled();
  });
});

test.describe("access lost while away", () => {
  test("切回時沒有權限", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openCatalog(page);
    await fromCatalog(page, "任務詳情", "T-1001");
    await expectActive(page, `詳情 ${NEWS}`);
    await control(page, "收回權限", "T-1001");

    await tab(page, `詳情 ${NEWS}`).click();

    await expect(heading(page, "無權限檢視此任務")).toBeVisible();
    await expectActive(page, `詳情 ${NEWS}`);
  });

  test("切回時資料已不存在", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openCatalog(page);
    await fromCatalog(page, "任務詳情", "T-1001");
    await expectActive(page, `詳情 ${NEWS}`);
    await control(page, "刪除", "T-1001");

    await tab(page, `詳情 ${NEWS}`).click();

    await expect(heading(page, "找不到這個任務")).toBeVisible();
    await expectActive(page, `詳情 ${NEWS}`);
  });

  test("切回已載入過的頁籤時發現失去權限", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openCatalog(page);
    await fromCatalog(page, "任務詳情", "T-1001");
    await expect(heading(page, `任務詳情 ${NEWS}`)).toBeVisible();
    await control(page, "收回權限", "T-1001");
    await recordDrawing(page);

    await tab(page, `詳情 ${NEWS}`).click();

    await expect(heading(page, "無權限檢視此任務")).toBeVisible();
    const seen = (await drawn(page)).filter((entry) => entry !== `${CATALOG}|` && entry !== "|");
    expect(seen[0]).toBe(`任務詳情 ${NEWS}|`);
    expect(seen.some((entry) => entry.endsWith("|loading"))).toBe(false);
    await expect(tab(page, `詳情 ${NEWS}`)).toBeVisible();
  });

  /**
   * How long the background restore waits. Long enough that the re-check on
   * switching back always runs before it, even on a slow machine.
   */
  const RESTORE_SECONDS = 8;
  /** How long after the restore the blocked screen must still be there. */
  const HOLD_AFTER_RESTORE_MS = 2000;

  /** Revokes T-1001, asks for a background restore, and returns to the blocked tab. */
  async function blockedWithRestorePending(page: Page): Promise<number> {
    await openCatalog(page);
    await fromCatalog(page, "任務詳情", "T-1001");
    await expect(heading(page, `任務詳情 ${NEWS}`)).toBeVisible();
    await control(page, "收回權限", "T-1001");
    await page.getByLabel("秒數 T-1001").fill(String(RESTORE_SECONDS));
    await page.getByRole("button", { name: "秒後在背景恢復 T-1001" }).click();
    const asked = Date.now();
    await tab(page, `詳情 ${NEWS}`).click();
    await expect(heading(page, "無權限檢視此任務")).toBeVisible();
    return asked;
  }

  /**
   * Waits until the restore has fired and a margin has passed, failing as
   * soon as the blocked screen goes away. The threshold follows the delay.
   */
  async function expectStillBlockedAfterRestore(page: Page, asked: number): Promise<void> {
    const until = RESTORE_SECONDS * 1000 + HOLD_AFTER_RESTORE_MS;
    await expect
      .poll(
        async () => {
          if (!(await heading(page, "無權限檢視此任務").isVisible())) return "gone";
          return Date.now() - asked > until ? "held" : "waiting";
        },
        { timeout: until + 10_000, intervals: [250] },
      )
      .toBe("held");
  }

  test("不主動推播權限變更", async ({ page }) => {
    test.slow();
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    const asked = await blockedWithRestorePending(page);

    await expectStillBlockedAfterRestore(page, asked);
    await expect(tab(page, `詳情 ${NEWS}`)).toBeVisible();

    await toCatalog(page);
    await tab(page, `詳情 ${NEWS}`).click();
    await expect(heading(page, `任務詳情 ${NEWS}`)).toBeVisible();
  });

  test("視窗回焦時不重新檢查", async ({ page }) => {
    test.slow();
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    const asked = await blockedWithRestorePending(page);
    await expectStillBlockedAfterRestore(page, asked);

    await page.evaluate(() => {
      window.dispatchEvent(new Event("blur"));
      window.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("focus"));
    });

    await expect(heading(page, "無權限檢視此任務")).toBeVisible();
    // Anchored at the dispatch, so a re-read it caused would have time to replace the screen.
    await expectStillBlockedAfterRestore(page, Date.now() - RESTORE_SECONDS * 1000);
  });

  test("恢復連線時不重新檢查", async ({ page }) => {
    test.slow();
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    const asked = await blockedWithRestorePending(page);
    await expectStillBlockedAfterRestore(page, asked);

    await page.evaluate(() => {
      window.dispatchEvent(new Event("offline"));
      window.dispatchEvent(new Event("online"));
    });

    await expect(heading(page, "無權限檢視此任務")).toBeVisible();
    // Anchored at the dispatch, so a re-read it caused would have time to replace the screen.
    await expectStillBlockedAfterRestore(page, Date.now() - RESTORE_SECONDS * 1000);
  });

  test("有未儲存變更的頁籤失去權限後仍關得掉", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openCatalog(page);
    await fromCatalog(page, "標記", "T-1001");
    await typeDraft(page);
    await control(page, "收回權限", "T-1001");
    await tab(page, `標記 ${NEWS}`).click();
    await expect(heading(page, "無權限檢視此任務")).toBeVisible();

    await closeTab(page, `標記 ${NEWS}`);

    await expect(tab(page, `標記 ${NEWS}`)).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("換成攔阻畫面的未儲存頁籤不被全部關閉與淘汰", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openCatalog(page);
    await fromCatalog(page, "標記", "T-1001");
    await typeDraft(page);
    await control(page, "收回權限", "T-1001");
    await tab(page, `標記 ${NEWS}`).click();
    await expect(heading(page, "無權限檢視此任務")).toBeVisible();
    await toCatalog(page);

    await (await openOverview(page)).getByRole("button", { name: "全部關閉" }).click();

    await expectTitles(page, [`標記 ${NEWS}`]);
    await expectActive(page, `標記 ${NEWS}`);
    await expect(page.getByText("1 個頁籤有未儲存變更，沒有關閉。", { exact: true })).toBeVisible();

    await openCatalog(page);
    for (const slot of ["A", "B", "C", "D", "E", "F", "G"]) {
      await fromCatalog(page, `示範頁面 ${slot}`);
    }
    await expect(tabBar(page).getByRole("tab")).toHaveCount(8);
    await expect(tab(page, `標記 ${NEWS}`)).toBeVisible();
  });

  test("多個頁籤同時失效", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openCatalog(page);
    await fromCatalog(page, "任務詳情", "T-1001");
    await expectActive(page, `詳情 ${NEWS}`);
    await fromCatalog(page, "任務詳情", "T-1002");
    await expectActive(page, "詳情 客服意圖分類");
    await control(page, "收回權限", "T-1001");
    await control(page, "收回權限", "T-1002");

    await tab(page, `詳情 ${NEWS}`).click();
    await expect(heading(page, "無權限檢視此任務")).toBeVisible();
    await tab(page, "詳情 客服意圖分類").click();
    await expect(heading(page, "無權限檢視此任務")).toBeVisible();
    await closeTab(page, "詳情 客服意圖分類");

    await expect(tab(page, `詳情 ${NEWS}`)).toBeVisible();
    await tab(page, `詳情 ${NEWS}`).click();
    await expect(heading(page, "無權限檢視此任務")).toBeVisible();
  });
});

test.describe("closing", () => {
  test("關閉有未儲存變更的非作用中頁籤先切過去，確認後回到原本的頁籤", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openCatalog(page);
    await fromCatalog(page, "標記", "T-1001");
    await typeDraft(page);
    await toCatalog(page);

    await closeTab(page, `標記 ${NEWS}`);
    await expectActive(page, `標記 ${NEWS}`);
    const dialog = page.getByRole("dialog", { name: "要捨棄還沒送出的內容嗎？" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "繼續編輯" }).click();
    await expectActive(page, `標記 ${NEWS}`);
    await expect(dialog).toHaveCount(0);

    await toCatalog(page);
    await closeTab(page, `標記 ${NEWS}`);
    await page.getByRole("button", { name: "捨棄並關閉" }).click();

    await expect(tab(page, `標記 ${NEWS}`)).toHaveCount(0);
    await expectActive(page, CATALOG);
    await expect(tab(page, CATALOG)).toBeFocused();
  });

  test("全部關閉後沒有頁籤時顯示空狀態，重新整理依網址重開", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openCatalog(page);
    await fromCatalog(page, "示範頁面 A");
    const at = page.url();

    await (await openOverview(page)).getByRole("button", { name: "全部關閉" }).click();

    await expect(tabBar(page).getByRole("tab")).toHaveCount(0);
    await expect(tabBar(page)).toContainText("沒有開啟的頁籤");
    await expect(panel(page).getByText("從左側選單開啟一個頁面，它會出現在這裡。")).toBeVisible();
    await expect(panel(page).getByRole("button", { name: "回儀表板" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "示範頁面 A" })).toHaveCount(0);
    expect(page.url()).toBe(at);

    await page.reload();
    await expectTitles(page, ["示範頁面 A"]);
    await expect(heading(page, "示範頁面 A")).toBeVisible();
  });

  test("[07-02-S41] 小螢幕的空狀態說明", async ({ page }) => {
    await page.setViewportSize(PHONE);
    await signIn(page);

    const menu = await openOverview(page);
    await menu.getByRole("button", { name: "關閉 儀表板" }).click();
    await page.keyboard.press("Escape");

    await expect(panel(page).getByText("從下方選單開啟一個頁面，它會出現在這裡。")).toBeVisible();
    await expect(panel(page).getByText("沒有開啟的頁籤")).toBeVisible();
    await expect(panel(page).getByRole("button", { name: "回儀表板" })).toBeVisible();
  });
});

test.describe("widths", () => {
  test("總覽按鈕不隨頁籤列捲動", async ({ page }) => {
    await page.setViewportSize(TABLET);
    await signIn(page);
    await fillToEight(page);
    const trigger = tabBar(page).getByTestId("workspace-tab-overview-trigger");
    const before = await trigger.boundingBox();

    await page.getByTestId("workspace-tab-strip").evaluate((strip) => {
      strip.scrollLeft = strip.scrollWidth;
    });

    await expect.poll(async () => (await trigger.boundingBox())?.x).toBe(before?.x);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true);
  });

  test("作用中頁籤不在可見範圍時只捲頁籤條", async ({ page }) => {
    await page.setViewportSize(TABLET);
    await signIn(page);
    await fillToEight(page);
    const strip = page.getByTestId("workspace-tab-strip");
    await tab(page, "儀表板").click();
    await strip.evaluate((element) => {
      element.scrollLeft = 0;
    });
    const scrollY = await page.evaluate(() => window.scrollY);
    await page.locator("body").focus();

    await page.keyboard.press("Alt+Digit8");

    const eighth = tabBar(page).getByRole("tab").nth(7);
    await expect(eighth).toHaveAttribute("aria-selected", "true");
    await expect.poll(() => strip.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
    await expect
      .poll(async () => {
        const box = await strip.boundingBox();
        const item = await eighth.locator("xpath=..").boundingBox();
        if (box === null || item === null) return false;
        return item.x >= box.x - 1 && item.x + item.width <= box.x + box.width + 1;
      })
      .toBe(true);
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
  });

  test("小螢幕不顯示頁籤列", async ({ page }) => {
    await page.setViewportSize(PHONE);
    await signIn(page);
    await load(page, "/dev/tabs");
    await load(page, "/dev/tabs/plain/a");

    await expect(tabBar(page)).toHaveCount(0);
    const trigger = page.getByRole("banner").getByRole("button", { name: "已開啟 3 頁" });
    await expect(trigger).toHaveText("3 頁");
  });

  test("小螢幕開滿頁籤不需左右滑動", async ({ page }) => {
    await page.setViewportSize(PHONE);
    await signIn(page);
    for (const path of [
      "/dev/tabs/tasks/T-1003/detail",
      "/dev/tabs/plain/a",
      "/dev/tabs/plain/b",
      "/dev/tabs/plain/c",
      "/dev/tabs/plain/d",
      "/dev/tabs/plain/e",
      "/dev/tabs/plain/f",
    ]) {
      await load(page, path);
    }
    await expect(
      page.getByRole("banner").getByRole("button", { name: "已開啟 8 頁" }),
    ).toBeVisible();

    const menu = await openOverview(page);

    await expect(menu.getByRole("option")).toHaveCount(8);
    const fits = (selector: string) =>
      page.evaluate((target) => {
        const element =
          target === "document" ? document.documentElement : document.querySelector(target);
        return element !== null && element.scrollWidth <= element.clientWidth;
      }, selector);
    expect(await fits("document")).toBe(true);
    expect(await fits('[data-testid="workspace-tab-overview-menu"]')).toBe(true);
    const longRow = menu.getByRole("option").filter({ hasText: "超長名稱任務" }).locator("span");
    expect(await longRow.evaluate((span) => span.scrollWidth > span.clientWidth)).toBe(true);
  });
});

test.describe("shortcuts", () => {
  test("Alt 加數字切換頁籤", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openCatalog(page);
    await fromCatalog(page, "示範頁面 A");
    await tab(page, "儀表板").click();
    await page.locator("body").focus();

    await page.keyboard.press("Alt+Digit3");
    await expectActive(page, "示範頁面 A");
    await page.keyboard.press("Alt+Digit5");
    await expectActive(page, "示範頁面 A");
    await expect(tabBar(page).getByRole("tab")).toHaveCount(3);
  });

  test("Alt+W 關閉作用中頁籤，按 Alt+Shift+T 重開", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openCatalog(page);
    await fromCatalog(page, "示範頁面 A");
    await tab(page, "儀表板").click();

    await page.keyboard.press("Alt+KeyW");
    await expectTitles(page, [CATALOG, "示範頁面 A"]);
    await expectActive(page, CATALOG);
    await expect(tab(page, CATALOG)).toBeFocused();

    await page.keyboard.press("Alt+Shift+KeyT");
    await expectActive(page, "儀表板");
    await expect(page).toHaveURL(urlIs(LANDING_PATH));
  });

  test("輸入框內不攔截數字鍵", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openCatalog(page);
    await fromCatalog(page, "標記", "T-1001");
    const field = panel(page).getByLabel("示意作答欄");
    await field.focus();

    await page.keyboard.press("Alt+Digit1");

    await expectActive(page, `標記 ${NEWS}`);
    await expect(field).toBeFocused();
    await expect(tabBar(page).getByRole("tab")).toHaveCount(3);
  });
});

test.describe("titles", () => {
  test("名稱太長時截斷", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await page.goto("/dev/tabs/tasks/T-1003/detail");
    const longTab = tabBar(page).getByRole("tab", { name: /^詳情 超長名稱任務/ });
    await expect(longTab).toHaveAttribute("title", /^詳情 超長名稱任務.*完整名稱結尾$/);
    const title = (await longTab.getAttribute("title")) ?? "";
    expect(title.length).toBe("詳情 ".length + 120);

    const name = longTab.locator("span.truncate");
    expect(await name.evaluate((span) => span.scrollWidth > span.clientWidth)).toBe(true);
    const menu = await openOverview(page);
    await expect(menu.getByRole("option").filter({ hasText: "超長名稱任務" })).toHaveText(title);
  });

  test("切換語言時頁籤標題一起換", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openCatalog(page);
    await fromCatalog(page, "標記", "T-1001");
    await expectActive(page, `標記 ${NEWS}`);
    await closeTab(page, CATALOG);

    await page.getByRole("banner").getByTestId("lang-toggle").click();

    // The task has one name, so only the chips and page names change language.
    await expectTitles(page, ["Dashboard", `Annotate ${NEWS}`]);
    await page.getByRole("button", { name: /^\d+ tabs? open$/ }).click();
    const menu = page.getByTestId("workspace-tab-overview-menu");
    await expect(menu).toBeVisible();
    const withoutName = (text: string | null) => (text ?? "").replaceAll(NEWS, "");
    expect(HAN.test(withoutName(await menu.textContent()))).toBe(false);
    expect(HAN.test(withoutName(await tabBar(page).textContent()))).toBe(false);
  });

  test("夾具頁沒有掛載時夾具頁籤的標題仍畫得出來", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await load(page, "/dev/tabs/plain/a");
    await tab(page, "儀表板").click();

    await page.reload();

    await expect(tabBar(page).getByRole("tab").nth(1)).toHaveAttribute("title", "示範頁面 A");
  });
});

test.describe("answers never reach the stored tabs", () => {
  test("標記員的頁籤資料取不到作答內容", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openCatalog(page);
    await fromCatalog(page, "標記", "T-1001");
    await expectActive(page, `標記 ${NEWS}`);
    const requests: string[] = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.pathname.startsWith("/api/")) requests.push(`${request.method()} ${url.pathname}`);
    });
    const canary = ["ANSWER", "CANARY", "7731"].join("-");

    await typeDraft(page, canary);
    await toCatalog(page);

    const stored = await page.evaluate(() =>
      window.sessionStorage.getItem("labelsuite.workspaceTabs"),
    );
    expect(stored).not.toBeNull();
    expect(stored).not.toContain(canary);
    const data: unknown = JSON.parse(stored ?? "{}");
    expect(typeof data === "object" && data !== null ? Object.keys(data).sort() : []).toEqual([
      "activeId",
      "ownerId",
      "recentlyClosed",
      "tabs",
      "version",
    ]);
    const tabsData: unknown =
      typeof data === "object" && data !== null ? Reflect.get(data, "tabs") : [];
    const entries: unknown[] = Array.isArray(tabsData) ? tabsData : [];
    const workspace = entries.find(
      (entry) =>
        typeof entry === "object" &&
        entry !== null &&
        String(Reflect.get(entry, "url")).includes("workspace"),
    );
    expect(
      typeof workspace === "object" && workspace !== null ? Object.keys(workspace).sort() : [],
    ).toEqual(["display", "id", "lastActiveAt", "scrollY", "taskId", "taskName", "unsaved", "url"]);
    expect(
      typeof workspace === "object" && workspace !== null
        ? Reflect.get(workspace, "unsaved")
        : null,
    ).toBe(true);
    // The shell's own reads: the session, and the task-role summary it reads again on every page
    // change (app-shell-sidebar 「停用狀態從下一次操作起才更新」); neither carries a draft.
    expect(
      requests.filter(
        (request) =>
          request !== "GET /api/v1/current-session" && request !== "GET /api/v1/task-role-summary",
      ),
    ).toEqual([]);
  });
});

test.describe("acceptance additions (workspace-tabs acceptance.md)", () => {
  test("切到別的頁籤後仍記得未儲存", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openCatalog(page);
    await closeTab(page, "儀表板");
    await fromCatalog(page, "示範新增任務");
    await typeDraft(page);

    // Switching away asks nothing: no dialog, the catalog is drawn.
    await toCatalog(page);
    await expect(page.getByRole("dialog")).toHaveCount(0);

    for (const slot of ["A", "B", "C", "D", "E", "F"]) {
      await fromCatalog(page, `示範頁面 ${slot}`);
    }
    await expect(tabBar(page).getByRole("tab")).toHaveCount(8);

    // The ninth page: the new-task tab is the least recently used, yet it stays; A goes.
    await fromCatalog(page, "示範頁面 G");

    await expect(tabBar(page).getByRole("tab")).toHaveCount(8);
    await expect(tab(page, "示範新增任務")).toHaveCount(1);
    await expect(tab(page, "示範頁面 A")).toHaveCount(0);
    await expectActive(page, "示範頁面 G");
  });

  test("the tab layer sends no request, fails none, logs no error and keeps no credential in storage", async ({
    page,
  }) => {
    const failed: string[] = [];
    const errors: string[] = [];
    const api: string[] = [];
    await page.setViewportSize(DESKTOP);
    await signIn(page);
    await openCatalog(page);
    // Listen from here: the sign-in and the page load before it are not the tab layer's.
    page.on("requestfailed", (request) => {
      // Leaving the dashboard tab cancels the entry-cells read it started: an abort, not a failure.
      if (request.failure()?.errorText !== "net::ERR_ABORTED") failed.push(request.url());
    });
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.pathname.startsWith("/api/")) api.push(`${request.method()} ${url.pathname}`);
    });

    await fromCatalog(page, "示範頁面 A");
    await fromCatalog(page, "任務詳情", "T-1001");
    await tab(page, "示範頁面 A").click();
    await closeTab(page, CATALOG);
    await (await openOverview(page)).getByRole("button", { name: "重開剛關閉的" }).click();
    await expectActive(page, CATALOG);
    await page.keyboard.press("Alt+Digit1");
    await expectActive(page, "儀表板");

    // Opening, switching, closing and reopening tabs ask the backend nothing. The only calls are
    // the shell's session read, the shell's task-role summary, read again on every page change
    // (app-shell-sidebar 「停用狀態從下一次操作起才更新」), and the dashboard page's own two entry
    // cells, read when its tab is shown again (Alt+1); the tab layer sends none of them.
    expect(
      api.filter(
        (entry) =>
          entry !== "GET /api/v1/current-session" &&
          entry !== "GET /api/v1/task-role-summary" &&
          entry !== "GET /api/v1/dashboard-entry-access",
      ),
    ).toEqual([]);
    expect(failed).toEqual([]);
    expect(errors).toEqual([]);

    const cookies = await page.context().cookies();
    const session = cookies.filter((cookie) => cookie.httpOnly);
    expect(session.length).toBeGreaterThan(0);
    const readable = await page.evaluate(() => ({
      cookie: document.cookie,
      stored: JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }),
    }));
    for (const cookie of session) {
      expect(readable.cookie).not.toContain(cookie.name);
      expect(readable.stored).not.toContain(cookie.value);
    }
  });
});

/**
 * The desktop empty state (07-02-S38, 07-01-S64): the strip and the content
 * area say there is no tab, the content area offers the way back, and the
 * address has not moved.
 */
async function expectEmptyState(page: Page, at: string): Promise<void> {
  await expect(tabBar(page).getByRole("tab")).toHaveCount(0);
  await expect(tabBar(page)).toContainText("沒有開啟的頁籤");
  await expect(panel(page).getByText("沒有開啟的頁籤")).toBeVisible();
  await expect(panel(page).getByText("從左側選單開啟一個頁面，它會出現在這裡。")).toBeVisible();
  await expect(panel(page).getByRole("button", { name: "回儀表板" })).toBeVisible();
  expect(page.url()).toBe(at);
}

/** The dashboard is the one tab, active, with its page drawn and its address shown. */
async function expectDashboardTab(page: Page): Promise<void> {
  await expectTitles(page, ["儀表板"]);
  await expectActive(page, "儀表板");
  await expect(page).toHaveURL(urlIs(LANDING_PATH));
  await expect(heading(page, "儀表板")).toBeVisible();
}

/**
 * Records, from now on, whether each Alt keydown with `code` ended with its
 * default prevented. The listener sits on window in the bubble phase, after
 * the tab shortcuts' document listener has run. Playwright types no character
 * while Alt is held, so this stands in for "the field still receives the key".
 */
async function recordAltKey(page: Page, code: string): Promise<void> {
  await page.evaluate((watched) => {
    const seen: boolean[] = [];
    Object.assign(window, { __altKey: seen });
    window.addEventListener("keydown", (event) => {
      if (event.altKey && event.code === watched) seen.push(event.defaultPrevented);
    });
  }, code);
}

async function altKeyPrevented(page: Page): Promise<boolean[]> {
  return page.evaluate(() => {
    const value: unknown = Reflect.get(window, "__altKey");
    return Array.isArray(value) ? value.map(Boolean) : [];
  });
}

test.describe("on the real dashboard (no fixture page)", () => {
  test("[07-02-S30] 重開剛關閉的頁籤", async ({ page }) => {
    // The one closed tab is the dashboard, which is also the landing page, so
    // a wrong "always reopen the landing page" would still pass here. The
    // frontend unit test close-all-reopen.test.ts (reopenTab, 「重開剛關閉的頁籤:
    // the closed URL comes back active」) covers restoring the closed entry.
    await page.setViewportSize(DESKTOP);
    await signIn(page, createAccount());
    await closeTab(page, "儀表板");
    await expectEmptyState(page, page.url());

    await (await openOverview(page)).getByRole("button", { name: "重開剛關閉的" }).click();

    await expectDashboardTab(page);
    await expect(panel(page).getByRole("button", { name: "回儀表板" })).toHaveCount(0);
  });

  test("[07-02-S34] 清單空時不能重開", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page, createAccount());

    const menu = await openOverview(page);

    await expect(menu.getByRole("button", { name: "重開剛關閉的" })).toBeDisabled();
  });

  test("[07-02-S38] 全部關閉後沒有頁籤時顯示空狀態", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page, createAccount());
    await expectTitles(page, ["儀表板"]);
    const at = page.url();

    await (await openOverview(page)).getByRole("button", { name: "全部關閉" }).click();

    await expectEmptyState(page, at);
    await expect(heading(page, "儀表板")).toHaveCount(0);
  });

  test("[07-02-S39] 空狀態點回儀表板", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page, createAccount());
    await (await openOverview(page)).getByRole("button", { name: "全部關閉" }).click();
    await expectEmptyState(page, page.url());

    await panel(page).getByRole("button", { name: "回儀表板" }).click();

    await expectDashboardTab(page);
    await expect(tabBar(page)).not.toContainText("沒有開啟的頁籤");
    await expect(panel(page).getByRole("button", { name: "回儀表板" })).toHaveCount(0);
  });

  test("[07-02-S40] 空狀態重新整理依網址重開", async ({ page }) => {
    // The address is also the landing page, so this cannot tell "reopen by
    // address" from "always open the landing page"; reconcile-location.test.ts
    // covers that difference.
    await page.setViewportSize(DESKTOP);
    await signIn(page, createAccount());
    await (await openOverview(page)).getByRole("button", { name: "全部關閉" }).click();
    await expectEmptyState(page, page.url());
    await expect(page).toHaveURL(urlIs(LANDING_PATH));

    await page.reload();

    await expectDashboardTab(page);
    await expect(panel(page).getByRole("button", { name: "回儀表板" })).toHaveCount(0);
  });

  test("[07-02-S50] 按 Alt+Shift+T 重開", async ({ page }) => {
    // Same limitation as [07-02-S30]: the reopened tab is also the landing page.
    await page.setViewportSize(DESKTOP);
    await signIn(page, createAccount());
    await closeTab(page, "儀表板");
    await expectEmptyState(page, page.url());
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    await expect
      .poll(() => page.evaluate(() => document.activeElement === document.body))
      .toBe(true);

    await page.keyboard.press("Alt+Shift+KeyT");

    await expectDashboardTab(page);
    await expect(panel(page).getByRole("button", { name: "回儀表板" })).toHaveCount(0);
  });

  test("[07-02-S53] 輸入框內不攔截關閉鍵", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page, createAccount());
    const menu = await openOverview(page);
    const filter = menu.getByRole("combobox", { name: "篩選頁籤" });
    await filter.focus();
    await recordAltKey(page, "KeyW");

    await page.keyboard.press("Alt+KeyW");

    await expect.poll(() => altKeyPrevented(page)).toEqual([false]);
    await expect(filter).toBeFocused();
    await expectTitles(page, ["儀表板"]);
    await expectActive(page, "儀表板");
  });

  test("[07-02-S54] 輸入框內不攔截重開鍵", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page, createAccount());
    await closeTab(page, "儀表板");
    await expectEmptyState(page, page.url());
    const menu = await openOverview(page);
    await expect(menu.getByRole("button", { name: "重開剛關閉的" })).toBeEnabled();
    const filter = menu.getByRole("combobox", { name: "篩選頁籤" });
    await filter.focus();
    await recordAltKey(page, "KeyT");

    await page.keyboard.press("Alt+Shift+KeyT");

    await expect.poll(() => altKeyPrevented(page)).toEqual([false]);
    await expect(filter).toBeFocused();
    await expect(tabBar(page).getByRole("tab")).toHaveCount(0);
    await expect(menu.getByRole("button", { name: "重開剛關閉的" })).toBeEnabled();
  });

  test("[07-01-S64] 關閉後沒有任何工作頁籤", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await signIn(page, createAccount());
    await expectTitles(page, ["儀表板"]);
    await expectActive(page, "儀表板");
    const at = page.url();

    await closeTab(page, "儀表板");

    await expectEmptyState(page, at);
    await expect
      .poll(() => tabBar(page).evaluate((strip) => strip.contains(document.activeElement)))
      .toBe(false);
  });
});
