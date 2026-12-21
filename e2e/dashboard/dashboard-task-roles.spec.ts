/**
 * The dashboard's layout area against the real task-role summary
 * (task-members-settings tasks 6.7; design D11, D22; the three items #722
 * handed over): the loading skeleton, the error with its trace id, staying
 * signed in, the retry's focus, and the layout changing once an invitation is
 * accepted. Real backend and Vite dev server; only the role summary is held
 * or answered with a 500 through `page.route`, to reach a state a healthy
 * backend never gives. Every journey signs in its own account. Waits are
 * web-first assertions or expect.poll.
 */
import type { Page } from "@playwright/test";

import { createAccount, type TestAccount } from "../shared/accounts.ts";
import { STUB_TRACE_ID, fulfillError, gate } from "../shared/api-stubs.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { LANDING_PATH, SIGN_IN_PATH, pathIs, signIn } from "../shared/fixtures/roles.ts";
import { addInvitation, createTask } from "../shared/tasks.ts";
import { COPY_NAME, TRACE_ID_PREFIX } from "../shared/trace-id.ts";

const SUMMARY = "/api/v1/task-role-summary";
const ERROR_TITLE = "儀表板載入失敗";
const ERROR_DESCRIPTION = "無法載入任務成員資格資料，請稍後再試。";
const ENTRY_TITLE = "開始你的第一個工作流程";

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});

/** Answers every role summary read with a 500 carrying the stub's trace id; returns the count. */
async function failSummary(page: Page): Promise<() => number> {
  let reads = 0;
  await page.route(`**${SUMMARY}`, async (route) => {
    reads += 1;
    await fulfillError(route, 500, "INTERNAL_ERROR");
  });
  return () => reads;
}

/** The layout area's error card. */
function errorCard(page: Page) {
  return page.getByTestId("dashboard-error-state");
}

/** Signs in a platform member with no task role while the role summary fails. */
async function signedInFailing(page: Page): Promise<{ account: TestAccount; reads: () => number }> {
  const reads = await failSummary(page);
  const account = createAccount({ name: "儀表板失敗旅程" });
  await signIn(page, account);
  await expect(errorCard(page)).toBeVisible();
  return { account, reads };
}

test("[02-01-S14] 讀取失敗顯示錯誤與重試", async ({ page }) => {
  await signedInFailing(page);

  await expect(page.getByTestId("dashboard-skeleton")).toHaveCount(0);
  const card = errorCard(page);
  await expect(card.getByText(ERROR_TITLE, { exact: true })).toBeVisible();
  await expect(card.getByText(ERROR_DESCRIPTION, { exact: true })).toBeVisible();
  await expect(card.getByText(`${TRACE_ID_PREFIX}${STUB_TRACE_ID}`, { exact: true })).toBeVisible();
  await expect(card.getByRole("button", { name: COPY_NAME, exact: true })).toHaveCount(1);
  await expect(card.getByRole("button", { name: "重試", exact: true })).toBeVisible();
  await expect(card).not.toContainText("INTERNAL_ERROR");
});

test("[02-01-S15] 讀取失敗不改用其他版面", async ({ page }) => {
  await signedInFailing(page);

  await expect(page.getByRole("region", { name: ENTRY_TITLE })).toHaveCount(0);
  await expect(page.getByText("平台使用者統計")).toHaveCount(0);
  // Neither card A's button nor the sentences cards B and C carry where theirs were.
  await expect(page.getByRole("link", { name: "開始建立任務" })).toHaveCount(0);
  for (const note of [
    "被加入任務擔任標記員之後，就能從側欄開始標記。",
    "被加入任務擔任審核員之後，就能從側欄開始審核。",
  ]) {
    await expect(page.getByText(note)).toHaveCount(0);
  }
});

test("[02-01-S16] 讀取失敗不清掉登入狀態", async ({ page }) => {
  await signedInFailing(page);

  await page.reload();

  await expect(page).toHaveURL(pathIs(LANDING_PATH));
  await expect(errorCard(page)).toBeVisible();
  await expect(page).not.toHaveURL(pathIs(SIGN_IN_PATH));
  await expect(page.getByRole("button", { name: "登出" })).toBeVisible();
});

test("[02-01-S17] 重試後再失敗仍留在錯誤畫面", async ({ page }) => {
  const { reads } = await signedInFailing(page);
  const before = reads();

  await errorCard(page).getByRole("button", { name: "重試", exact: true }).click();

  await expect.poll(reads).toBeGreaterThan(before);
  const retry = errorCard(page).getByRole("button", { name: "重試", exact: true });
  await expect(retry).toBeVisible();
  await expect(retry).toBeFocused();
  await expect(errorCard(page).getByText(ERROR_TITLE, { exact: true })).toBeVisible();
});

test("讀取中顯示骨架", async ({ page }) => {
  const held = gate();
  await page.route(`**${SUMMARY}`, async (route) => {
    await held.opened;
    await route.fallback();
  });
  const account = createAccount({ name: "儀表板讀取中" });

  await signIn(page, account);

  await expect(page.getByTestId("dashboard-skeleton")).toBeVisible();
  await expect(page.getByRole("region", { name: ENTRY_TITLE })).toHaveCount(0);
  held.open();
  await expect(page.getByRole("region", { name: ENTRY_TITLE })).toBeVisible();
  await expect(page.getByTestId("dashboard-skeleton")).toHaveCount(0);
});

test("接受邀請後不再是三張行動入口卡", async ({ page }) => {
  const account = createAccount({ name: "受邀後的儀表板" });
  const creator = createAccount({ name: "邀請任務建立者" });
  const task = createTask({ creator, name: `邀請儀表板 ${account.id.slice(0, 6)}` });
  await signIn(page, account);
  await expect(page.getByRole("region", { name: ENTRY_TITLE })).toBeVisible();
  const { token } = addInvitation(task.id, account.email, "annotator");

  await page.goto(`${SIGN_IN_PATH}?taskInvitation=${token}`);

  await expect(page).toHaveURL(pathIs(LANDING_PATH));
  await expect(page.getByRole("heading", { level: 1, name: "儀表板" })).toBeVisible();
  await expect(page.getByRole("region", { name: ENTRY_TITLE })).toHaveCount(0);
  await expect(page.getByTestId("dashboard-error-state")).toHaveCount(0);
});
