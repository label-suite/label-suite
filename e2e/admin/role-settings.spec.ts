/**
 * The role settings page against the real backend and Vite dev server (spec
 * role-settings; role-settings task 10.1, design D14). Every journey signs in
 * an account it created itself through the real sign-in page
 * (shared/fixtures/roles.ts). The matrix is one row set for the whole
 * deployment, so the journeys here run one after another and each puts back
 * every cell it saved; the cells they touch are not fixed and gate no other
 * journey. Layout checks (no sideways scrollbar, badge icons, column widths,
 * boxes that do not overlap) live here because jsdom has no layout.
 */
import type { Browser, Locator, Page, Request } from "@playwright/test";

import { createAccount, type TestAccount } from "../shared/accounts.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import {
  LANDING_PATH,
  SIGN_IN_PATH,
  pathIs,
  signIn,
  signedInDevice,
} from "../shared/fixtures/roles.ts";

test.describe.configure({ mode: "serial", timeout: 120_000 });

const PAGE_PATH = "/admin/role-settings";
const USER_MANAGEMENT_PATH = "/admin/user-management";
const MATRIX_API = "/api/v1/role-matrix";
const CHANGES_API = "/api/v1/role-matrix-changes";
/** The one task cell that starts off and is not fixed (06-02 §固定格不能改 第 7 條). */
const LEADER_REVIEW = "專案負責人 × 以 reviewer 模式執行審核";
/** A task cell inside the ceiling that starts on. */
const ANNOTATE = "標記員 × 以 annotator 模式執行標記";
const WIDE = { width: 1470, height: 900 };

/** A system administrator for one journey. */
function createAdmin(): TestAccount {
  return createAccount({ name: "管理員", role: "super_admin" });
}

/** The matrix table. */
function table(page: Page): Locator {
  return page.getByRole("table", { name: "角色權限矩陣" });
}

/** One of the admin pages' tabs (not the shell's workspace tab of the same name). */
function adminTab(page: Page, name: string): Locator {
  return page.getByRole("tablist", { name: "管理功能分頁" }).getByRole("tab", { name });
}

/** The checkbox of one cell, named 「角色 × 說明」. */
function cell(page: Page, name: string): Locator {
  return page.getByRole("checkbox", { name });
}

/** Whether `request` reads the matrix or its change history. */
function readsMatrix(request: Request): boolean {
  const { pathname } = new URL(request.url());
  return pathname === MATRIX_API || pathname === CHANGES_API;
}

/** Opens the page and waits for the table. */
async function openPage(page: Page): Promise<void> {
  await page.goto(PAGE_PATH);
  await expect(table(page)).toBeVisible();
}

/** Enters edit mode, sets `name` to `checked`, saves and waits for view mode again. */
async function saveCell(page: Page, name: string, checked: boolean): Promise<void> {
  await page.getByRole("button", { name: "編輯" }).click();
  await cell(page, name).setChecked(checked);
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("button", { name: "編輯" })).toBeVisible();
  await expect(cell(page, name)).toBeChecked({ checked });
}

/** The document is no wider than the window. */
async function expectNoSideScroll(page: Page): Promise<void> {
  const widths = await page.evaluate(() => ({
    document: document.documentElement.scrollWidth,
    window: window.innerWidth,
  }));
  expect(widths.document, "the page has no horizontal scrollbar").toBeLessThanOrEqual(
    widths.window,
  );
}

/** The boxes of `locators`, which must all be visible. */
async function boxesOf(locators: readonly Locator[]) {
  return Promise.all(
    locators.map(async (locator) => {
      const box = await locator.boundingBox();
      if (box === null) throw new Error(`no box for ${locator.toString()}`);
      return box;
    }),
  );
}

/** No two of `locators` overlap. */
async function expectNoOverlap(locators: readonly Locator[]): Promise<void> {
  const boxes = await boxesOf(locators);
  for (const [i, a] of boxes.entries()) {
    for (const b of boxes.slice(i + 1)) {
      const apart =
        a.x + a.width <= b.x ||
        b.x + b.width <= a.x ||
        a.y + a.height <= b.y ||
        b.y + b.height <= a.y;
      expect(apart, `${JSON.stringify(a)} and ${JSON.stringify(b)} overlap`).toBe(true);
    }
  }
}

/** A second signed-in admin device on the page. */
async function secondAdmin(browser: Browser): Promise<Page> {
  const { page } = await signedInDevice(browser, createAdmin(), { viewport: WIDE });
  await openPage(page);
  return page;
}

test.describe("getting there", () => {
  test("[06-02-S01] 進入矩陣頁: the 角色設定 tab leads to the matrix", async ({ page }) => {
    await page.setViewportSize(WIDE);
    await signIn(page, createAdmin());
    await page.goto(USER_MANAGEMENT_PATH);

    await adminTab(page, "角色設定").click();

    await expect(page).toHaveURL(pathIs(PAGE_PATH));
    await expect(page.getByRole("heading", { level: 1, name: "角色設定" })).toBeVisible();
    await expect(page.getByText("設定系統角色與任務角色的功能存取權限")).toBeVisible();
    const tabs = page.getByRole("tablist", { name: "管理功能分頁" });
    await expect(tabs.getByRole("tab", { name: "角色設定" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(tabs.getByRole("tab", { name: "使用者管理" })).toHaveAttribute(
      "aria-selected",
      "false",
    );
    await expect(table(page)).toBeVisible();
    await expect(table(page).getByRole("checkbox")).toHaveCount(62);
  });

  test("[06-02-S02] 從側欄進入矩陣頁: the submenu goes straight there, never through user management", async ({
    page,
  }) => {
    await page.setViewportSize(WIDE);
    await signIn(page, createAdmin());
    const visited: string[] = [];
    page.on("framenavigated", (frame) => {
      if (frame === page.mainFrame()) visited.push(new URL(frame.url()).pathname);
    });

    await page.getByRole("button", { name: "系統管理" }).click();
    await page.getByTestId("admin-nav-submenu").getByRole("link", { name: "角色設定" }).click();

    await expect(page).toHaveURL(pathIs(PAGE_PATH));
    await expect(table(page)).toBeVisible();
    expect(visited).toContain(PAGE_PATH);
    expect(visited).not.toContain(USER_MANAGEMENT_PATH);
  });

  test("[06-02-S21] 平台成員被導回儀表板 and reads no matrix", async ({ page }) => {
    const reads: string[] = [];
    page.on("request", (request) => {
      if (readsMatrix(request)) reads.push(request.url());
    });
    await signIn(page, createAccount());
    await page.goto(USER_MANAGEMENT_PATH);
    await expect(page).toHaveURL(pathIs(LANDING_PATH));

    await page.goto(PAGE_PATH);

    await expect(page).toHaveURL(pathIs(LANDING_PATH));
    await expect(page.getByRole("heading", { level: 1, name: "儀表板" })).toBeVisible();
    await page.goBack();
    await expect(page).not.toHaveURL(pathIs(PAGE_PATH));
    expect(reads).toEqual([]);
  });

  test("[06-02-S22] 未登入被導向登入 and reads no matrix", async ({ page }) => {
    const reads: string[] = [];
    page.on("request", (request) => {
      if (readsMatrix(request)) reads.push(request.url());
    });

    await page.goto(PAGE_PATH);

    await expect(page).toHaveURL(pathIs(SIGN_IN_PATH));
    await page.goto(USER_MANAGEMENT_PATH);
    await expect(page).toHaveURL(pathIs(SIGN_IN_PATH));
    expect(reads).toEqual([]);
  });
});

test.describe("saving", () => {
  test("[06-02-S11] 儲存後重整仍是最新設定", async ({ page }) => {
    await page.setViewportSize(WIDE);
    await signIn(page, createAdmin());
    await openPage(page);
    await expect(cell(page, LEADER_REVIEW)).not.toBeChecked();

    await saveCell(page, LEADER_REVIEW, true);
    await page.reload();

    await expect(cell(page, LEADER_REVIEW)).toBeChecked();
    await expect(table(page).getByRole("rowheader")).toHaveCount(24);
    await expect(table(page).getByRole("checkbox")).toHaveCount(62);
    await saveCell(page, LEADER_REVIEW, false);
  });

  test("[06-02-S14] 存完切回使用者管理", async ({ page }) => {
    await page.setViewportSize(WIDE);
    await signIn(page, createAdmin());
    await openPage(page);
    await saveCell(page, LEADER_REVIEW, true);
    await expect(
      page.locator("[data-slot=toast]").filter({ hasText: "角色權限設定已儲存" }),
    ).toBeVisible();

    await adminTab(page, "使用者管理").click();

    await expect(page).toHaveURL(pathIs(USER_MANAGEMENT_PATH));
    await expect(
      page.getByRole("table", { name: "使用者列表" }).getByRole("row").nth(1),
    ).toBeVisible();
    await page.getByRole("button", { name: "新增使用者" }).click();
    await expect(page.getByRole("dialog", { name: "新增使用者" })).toBeVisible();
    await page.keyboard.press("Escape");
    await adminTab(page, "角色設定").click();
    await expect(table(page)).toBeVisible();
    await saveCell(page, LEADER_REVIEW, false);
  });

  test("[06-02-S51] 衝突不覆蓋別人的變更: B meets a conflict and reloads A's version", async ({
    page,
    browser,
  }) => {
    await page.setViewportSize(WIDE);
    await signIn(page, createAdmin());
    await openPage(page);
    const other = await secondAdmin(browser);
    await page.getByRole("button", { name: "編輯" }).click();
    await other.getByRole("button", { name: "編輯" }).click();

    await cell(page, LEADER_REVIEW).check();
    await page.getByRole("button", { name: "儲存" }).click();
    await expect(page.getByRole("button", { name: "編輯" })).toBeVisible();
    await cell(other, ANNOTATE).uncheck();
    await other.getByRole("button", { name: "儲存" }).click();

    await expect(other.getByText("版本衝突：設定已被其他管理員修改")).toBeVisible();
    await expect(
      other.locator("[data-slot=toast]").filter({ hasText: "版本衝突，請重新載入最新設定" }),
    ).toBeVisible();
    await expect(other.getByRole("button", { name: "儲存" })).toBeDisabled();
    await other.getByRole("button", { name: "重新載入" }).click();
    await expect(other.getByText("版本衝突：設定已被其他管理員修改")).toHaveCount(0);
    await expect(cell(other, LEADER_REVIEW)).toBeChecked();
    await expect(cell(other, ANNOTATE)).toBeChecked();
    await expect(other.getByRole("button", { name: "儲存" })).toBeEnabled();
    await other.context().close();

    await page.reload();
    await expect(cell(page, LEADER_REVIEW)).toBeChecked();
    await expect(cell(page, ANNOTATE)).toBeChecked();
    await saveCell(page, LEADER_REVIEW, false);
  });
});

test.describe("widths (06-02 §不同螢幕寬度的呈現)", () => {
  test("[06-02-S67] 三種寬度都看得完整: header, tabs, actions and matrix never overlap", async ({
    page,
  }) => {
    await signIn(page, createAdmin());
    for (const viewport of [
      { width: 375, height: 812 },
      { width: 768, height: 1024 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto(PAGE_PATH);
      const matrix =
        viewport.width < 768 ? page.getByRole("group", { name: "角色類型" }) : table(page);
      await expect(matrix).toBeVisible();
      await expectNoOverlap([
        page.getByRole("heading", { level: 1, name: "角色設定" }),
        page.getByRole("tablist", { name: "管理功能分頁" }),
        page.getByRole("button", { name: "編輯" }),
        page.getByRole("button", { name: "操作紀錄" }),
        matrix,
      ]);
      await expectNoSideScroll(page);
    }
  });

  test("[06-02-S66] 手機版分段呈現: edit the leader's review switch at 375px without sideways scrolling", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await signIn(page, createAdmin());
    await page.goto(PAGE_PATH);
    await expect(page.getByRole("group", { name: "角色", exact: true })).toBeVisible();
    await expect(page.getByRole("table")).toHaveCount(0);
    await expectNoSideScroll(page);

    await page.getByRole("button", { name: "編輯" }).click();
    await page.getByRole("button", { name: "任務角色" }).click();
    await page.getByRole("button", { name: "專案負責人" }).click();
    await expect(page.getByRole("button", { name: "專案負責人" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expectNoSideScroll(page);
    // Under 專案負責人 this switch is the leader's cell, inside the ceiling and off.
    const review = page.getByRole("switch", { name: "以 reviewer 模式執行審核" });
    await expect(review).not.toBeChecked();
    await review.click();

    await expect(review).toBeChecked();
    await expect(page.getByRole("alert").filter({ hasText: "有未儲存的變更" })).toBeVisible();
    await expect(page.getByRole("table")).toHaveCount(0);
    await expectNoSideScroll(page);
    await page.getByRole("button", { name: "取消" }).click();
    await page.getByRole("button", { name: "放棄變更" }).click();
  });

  test("緊湊表格不靠橫向捲動 at 1024px: every role column in view, badges without icons, 功能權限 about a third", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height: 900 });
    await signIn(page, createAdmin());
    await openPage(page);

    const frame = page.getByRole("region", { name: "角色權限矩陣" });
    const sizes = await frame.evaluate((element) => ({
      scroll: element.scrollWidth,
      client: element.clientWidth,
    }));
    expect(sizes.scroll).toBeLessThanOrEqual(sizes.client);
    for (const role of ["平台成員", "系統管理員", "專案負責人", "審核員", "標記員"]) {
      await expect(
        table(page).getByRole("columnheader", { name: role, exact: true }),
      ).toBeInViewport();
    }
    await expect(table(page).getByText("需任務角色").first().locator("svg")).toBeHidden();
    const [permission, whole] = await boxesOf([
      table(page).getByRole("columnheader", { name: "功能權限" }),
      table(page),
    ]);
    const share = (permission?.width ?? 0) / (whole?.width ?? 1);
    expect(share).toBeGreaterThanOrEqual(0.32);
    expect(share).toBeLessThanOrEqual(0.36);
    await expectNoSideScroll(page);
  });

  test("1279 is the compact table, 1280 the full one with badge icons", async ({ page }) => {
    await page.setViewportSize({ width: 1279, height: 900 });
    await signIn(page, createAdmin());
    await openPage(page);
    const icon = table(page).getByText("需任務角色").first().locator("svg");
    await expect(icon).toBeHidden();

    await page.setViewportSize({ width: 1280, height: 900 });

    await expect(icon).toBeVisible();
  });
});
