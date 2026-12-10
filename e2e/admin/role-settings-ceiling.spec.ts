/**
 * The 23 task cells outside the PRD ceiling on the real role settings page
 * (spec role-settings 「固定格有鎖頭且改不動」, 「待啟用的鍵仍有適用列」, 「手機版分段呈現」;
 * role-ceiling-fixed-cells tasks 4.3; ui-design §版面與控制項對照). The cells are
 * fixed because the backend answers `fixed: true` for them; the page only draws
 * what it is sent.
 *
 * This file runs in the chromium project, in parallel with the other journeys,
 * so it never saves: every change it makes is discarded. Other journeys save
 * 專案負責人 × 以 reviewer 模式執行審核 on and back off meanwhile, so that cell is
 * toggled with a click, never asserted on or off up front.
 */
import type { Locator, Page } from "@playwright/test";

import { createAccount, type TestAccount } from "../shared/accounts.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";

test.describe.configure({ timeout: 120_000 });

const PAGE_PATH = "/admin/role-settings";
const WIDE = { width: 1470, height: 900 };
const COMPACT = { width: 1024, height: 900 };
const PHONE = { width: 390, height: 844 };
const FIXED_OFF = "固定關閉，不能修改";
const LEADER_REVIEW = "專案負責人 × 以 reviewer 模式執行審核";

/** Three of the 23 cells, as 「角色 × 說明」 (06-02-S78). */
const OUTSIDE_CEILING = [
  "標記員 × 檢視任務詳情",
  "審核員 × 刪除 draft 任務",
  "審核員 × 最終例外池四種處置",
] as const;

/** The four task keys still pending, by description (06-02 §五個已登錄待啟用的鍵). */
const PENDING_TASK_KEYS = [
  "發布、退回 draft、結案、重試 IAA、停用資料隔離",
  "刪除 draft 任務",
  "最終例外池四種處置",
  "arbiter_ids 為空時由專案負責人裁定爭議",
] as const;

/** The reviewer's nine fixed rows on the phone, top to bottom. */
const REVIEWER_LOCKED_ROWS = [
  "編輯任務設定",
  "管理任務成員與任務角色，含審核名冊",
  "發布、退回 draft、結案、重試 IAA、停用資料隔離",
  "刪除 draft 任務",
  "以 annotator 模式執行標記",
  "最終例外池四種處置",
  "arbiter_ids 為空時由專案負責人裁定爭議",
  "下載/匯出資料結果",
  "匯入資料並建立版本",
];

/** A system administrator for one journey. */
function createAdmin(): TestAccount {
  return createAccount({ name: "管理員", role: "super_admin" });
}

/** The matrix table. */
function table(page: Page): Locator {
  return page.getByRole("table", { name: "角色權限矩陣" });
}

/** The checkbox of one cell, named 「角色 × 說明」. */
function cell(page: Page, name: string): Locator {
  return page.getByRole("checkbox", { name });
}

/** The table cell around `checkbox`. */
function tableCellOf(checkbox: Locator): Locator {
  return checkbox.locator("xpath=ancestor::td[1]");
}

/** The phone row around `toggle`. */
function rowOf(toggle: Locator): Locator {
  return toggle.locator("xpath=ancestor::*[@data-row][1]");
}

/** Signs in an administrator at `viewport` and opens the page in edit mode. */
async function editing(page: Page, viewport: { width: number; height: number }): Promise<void> {
  await page.setViewportSize(viewport);
  await signIn(page, createAdmin());
  await page.goto(PAGE_PATH);
  const ready = viewport.width < 768 ? page.getByRole("group", { name: "角色類型" }) : table(page);
  await expect(ready).toBeVisible();
  await page.getByRole("button", { name: "編輯" }).click();
  await expect(page.getByRole("button", { name: "儲存" })).toBeVisible();
}

/** The checkbox is off, disabled, and its cell has the 固定關閉 lock with that title. */
async function expectLockedCell(page: Page, name: string): Promise<void> {
  const box = cell(page, name);
  await expect(box).toBeDisabled();
  await expect(box).not.toBeChecked();
  const lock = tableCellOf(box).getByRole("img", { name: FIXED_OFF });
  await expect(lock).toBeVisible();
  await expect(lock).toHaveAttribute("title", FIXED_OFF);
}

/** The switch is off, disabled, in a locked row with the 固定關閉 lock. */
async function expectLockedRow(page: Page, description: string): Promise<void> {
  const toggle = page.getByRole("switch", { name: description });
  await expect(toggle).toBeDisabled();
  await expect(toggle).not.toBeChecked();
  const row = rowOf(toggle);
  await expect(row).toHaveAttribute("data-locked", "");
  const lock = row.getByRole("img", { name: FIXED_OFF });
  await expect(lock).toBeVisible();
  await expect(lock).toHaveAttribute("title", FIXED_OFF);
}

/** The switch names of the locked rows on screen, top to bottom. */
async function lockedRows(page: Page): Promise<(string | null)[]> {
  return page
    .locator("[data-row][data-locked] [role=switch]")
    .evaluateAll((items) => items.map((item) => item.getAttribute("aria-label")));
}

/** The task-role checkboxes that are disabled while editing. */
function lockedTaskCells(page: Page): Locator {
  return table(page)
    .getByRole("checkbox", { name: /^(專案負責人|審核員|標記員) × / })
    .and(page.locator(":disabled"));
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

/** Leaves edit mode through 取消 and 放棄變更, so nothing is saved. */
async function discard(page: Page): Promise<void> {
  await page.getByRole("button", { name: "取消" }).click();
  await page.getByRole("button", { name: "放棄變更" }).click();
  await expect(page.getByRole("button", { name: "編輯" })).toBeVisible();
}

test.describe("task cells outside the ceiling (06-02 §固定格不能改 第 6 條)", () => {
  test("[06-02-S78] 上限外的任務層格固定關閉 at 1470: locked, named 固定關閉，不能修改, and a click changes nothing", async ({
    page,
  }) => {
    await editing(page, WIDE);

    for (const name of OUTSIDE_CEILING) {
      await expectLockedCell(page, name);
      await cell(page, name).click({ force: true });
      await expect(cell(page, name)).not.toBeChecked();
    }
    await expect(page.getByText("有未儲存的變更")).toHaveCount(0);
  });

  test("[06-02-S78] 上限外的任務層格固定關閉 at 390: the switches under 標記員 and 審核員 are locked", async ({
    page,
  }) => {
    await editing(page, PHONE);
    await page.getByRole("button", { name: "任務角色" }).click();

    await page.getByRole("button", { name: "標記員" }).click();
    await expectLockedRow(page, "檢視任務詳情");
    await page.getByRole("button", { name: "審核員" }).click();
    await expectLockedRow(page, "刪除 draft 任務");
    await expectLockedRow(page, "最終例外池四種處置");
    await page.getByRole("switch", { name: "刪除 draft 任務" }).click({ force: true });
    await expect(page.getByText("有未儲存的變更")).toHaveCount(0);
  });

  test("[06-02-S40] 待啟用的鍵仍有適用列: the reviewer's and annotator's 8 cells are locked, the leader's 4 can be changed, no pending mark", async ({
    page,
  }) => {
    await editing(page, WIDE);

    for (const description of PENDING_TASK_KEYS) {
      await expectLockedCell(page, `審核員 × ${description}`);
      await expectLockedCell(page, `標記員 × ${description}`);
      await expect(cell(page, `專案負責人 × ${description}`)).toBeEnabled();
      const row = table(page)
        .getByRole("row")
        .filter({
          has: page.getByRole("rowheader", { name: description, exact: true }),
        });
      await expect(row).not.toContainText(/待啟用|pending/i);
    }
  });
});

test.describe("layout and controls (ui-design §版面與控制項對照)", () => {
  test("1470 edit mode: 23 locked task cells on the fixed-cell tint; the leader's review cell has no lock and marks the page unsaved", async ({
    page,
  }) => {
    await editing(page, WIDE);

    await expect(lockedTaskCells(page)).toHaveCount(23);
    for (const name of OUTSIDE_CEILING) await expectLockedCell(page, name);
    const locked = await tableCellOf(cell(page, "標記員 × 檢視任務詳情")).evaluate(
      (node) => getComputedStyle(node).backgroundColor,
    );
    const editable = await tableCellOf(cell(page, "審核員 × 檢視任務詳情")).evaluate(
      (node) => getComputedStyle(node).backgroundColor,
    );
    expect(locked, "a fixed cell's tint differs from an editable one's").not.toBe(editable);

    const review = cell(page, LEADER_REVIEW);
    await expect(tableCellOf(review).locator("[data-fixed-lock]")).toHaveCount(0);
    await expect(review).toBeEnabled();
    await review.click();
    await expect(page.getByRole("alert").filter({ hasText: "有未儲存的變更" })).toBeVisible();
    await discard(page);
  });

  test("1024 edit mode: no sideways scrolling, each lock on its checkbox's line, the same cells fixed", async ({
    page,
  }) => {
    await editing(page, COMPACT);

    await expectNoSideScroll(page);
    await expect(lockedTaskCells(page)).toHaveCount(23);
    for (const name of OUTSIDE_CEILING) {
      await expectLockedCell(page, name);
      const box = await cell(page, name).boundingBox();
      const lock = await tableCellOf(cell(page, name)).locator("[data-fixed-lock]").boundingBox();
      if (box === null || lock === null) throw new Error(`no box for ${name}`);
      const boxMiddle = box.y + box.height / 2;
      const lockMiddle = lock.y + lock.height / 2;
      expect(Math.abs(boxMiddle - lockMiddle), `${name}: lock beside its checkbox`).toBeLessThan(
        box.height / 2,
      );
    }
    await expect(cell(page, LEADER_REVIEW)).toBeEnabled();
  });

  test("1470 view mode: every checkbox disabled, the same 23 task locks, and （唯讀） still under the reviewer's 檢視任務詳情", async ({
    page,
  }) => {
    await page.setViewportSize(WIDE);
    await signIn(page, createAdmin());
    await page.goto(PAGE_PATH);
    await expect(table(page)).toBeVisible();

    await expect(table(page).getByRole("checkbox").and(page.locator(":enabled"))).toHaveCount(0);
    await expect(
      table(page)
        .getByRole("checkbox", { name: /^(專案負責人|審核員|標記員) × / })
        .locator("xpath=ancestor::td[1]")
        .locator("[data-fixed-lock]"),
    ).toHaveCount(23);
    await expect(tableCellOf(cell(page, "審核員 × 檢視任務詳情"))).toContainText("（唯讀）");
  });

  test("390 edit mode, 審核員: nine locked rows, the in-ceiling rows switchable; 專案負責人: only 以 annotator 模式執行標記 locked", async ({
    page,
  }) => {
    await editing(page, PHONE);
    await page.getByRole("button", { name: "任務角色" }).click();

    await page.getByRole("button", { name: "審核員" }).click();
    expect(await lockedRows(page)).toEqual(REVIEWER_LOCKED_ROWS);
    for (const description of REVIEWER_LOCKED_ROWS) await expectLockedRow(page, description);
    // Under 審核員 these switches are the reviewer's cells, inside the ceiling.
    for (const description of ["以 reviewer 模式執行審核", "檢視任務詳情"]) {
      const toggle = page.getByRole("switch", { name: description });
      await expect(toggle).toBeEnabled();
      await expect(rowOf(toggle).locator("[data-fixed-lock]")).toHaveCount(0);
    }

    await page.getByRole("button", { name: "專案負責人" }).click();
    expect(await lockedRows(page)).toEqual(["以 annotator 模式執行標記"]);
    await expectLockedRow(page, "以 annotator 模式執行標記");
    await expectNoSideScroll(page);
  });

  test("390 edit mode, 專案負責人: 以 reviewer 模式執行審核 switches and marks the page unsaved, and the change is in the table past 768", async ({
    page,
  }) => {
    await editing(page, PHONE);
    await page.getByRole("button", { name: "任務角色" }).click();
    await page.getByRole("button", { name: "專案負責人" }).click();
    await expect(page.getByRole("button", { name: "專案負責人" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    // Under 專案負責人 this switch is the leader's cell, inside the ceiling.
    const review = page.getByRole("switch", { name: "以 reviewer 模式執行審核" });
    await expect(review).toBeEnabled();
    await review.click();
    await expect(page.getByRole("alert").filter({ hasText: "有未儲存的變更" })).toBeVisible();
    const switched = await review.isChecked();

    await page.setViewportSize(WIDE);
    await expect(table(page)).toBeVisible();
    await expect(cell(page, LEADER_REVIEW)).toBeChecked({ checked: switched });
    await expect(page.getByRole("alert").filter({ hasText: "有未儲存的變更" })).toBeVisible();
    await discard(page);
  });
});
