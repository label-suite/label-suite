/**
 * A stored matrix with a task cell outside the PRD ceiling switched on (spec
 * role-settings 「存檔裡上限外的格被打開也整份拒絕載入」, 「存檔裡審核員的資料集格被
 * 打開也整份拒絕載入」; role-ceiling-fixed-cells tasks 4.3, design decision 7;
 * sidebar-task-role-disable tasks 6.1). The API refuses to store such a cell, so
 * shared/task_db.py writes it into this run's database.
 *
 * While the cell is on, the whole stored matrix is refused, so every journey
 * that opens role settings or saves the matrix would meet the error. This file
 * therefore runs in its own Playwright project (matrix-corrupt,
 * playwright.config.ts), last, and every journey puts the cell back off,
 * whether it passed or not.
 */
import type { Page } from "@playwright/test";

import { createAccount } from "../shared/accounts.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { setTaskCell } from "../shared/tasks.ts";

test.describe.configure({ mode: "serial", timeout: 120_000 });

const PAGE_PATH = "/admin/role-settings";
const TITLE = "已儲存的權限設定有問題，整份無法顯示";
const DESCRIPTION =
  "存檔裡有認不得的權限鍵，或固定格被改過。已儲存的內容保持原樣，沒有被覆蓋；處理好之前不能編輯。";

test.afterEach(() => {
  // Whatever happened, the stored matrix is valid again for the next run.
  setTaskCell("annotator", "task.detail.view", false);
  setTaskCell("reviewer", "dataset.stats.view", false);
});

/** The banner's title, description and 重試; no cell; 編輯 disabled. */
async function expectRefused(page: Page): Promise<void> {
  const banner = page.getByRole("alert").filter({ hasText: TITLE });
  await expect(banner).toBeVisible();
  await expect(banner.getByText(DESCRIPTION)).toBeVisible();
  await expect(banner.getByRole("button", { name: "重試" })).toBeVisible();
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await expect(page.getByRole("switch")).toHaveCount(0);
  await expect(page.getByRole("table")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "編輯" })).toBeDisabled();
}

test("[06-02-S80] 存檔裡上限外的格被打開也整份拒絕載入 at 1470 and 390: the stored-invalid banner, no cell, 編輯 disabled", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1470, height: 900 });
  await signIn(page, createAccount({ name: "管理員", role: "super_admin" }));
  setTaskCell("annotator", "task.detail.view", true);

  await page.goto(PAGE_PATH);
  await expectRefused(page);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expectRefused(page);
  await expect(page.getByRole("group", { name: "角色類型" })).toHaveCount(0);
});

test("[06-02-S80] 存檔裡審核員的資料集格被打開也整份拒絕載入: the stored-invalid banner, no cell, 編輯 disabled", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1470, height: 900 });
  await signIn(page, createAccount({ name: "管理員", role: "super_admin" }));
  setTaskCell("reviewer", "dataset.stats.view", true);

  await page.goto(PAGE_PATH);

  await expectRefused(page);
});
