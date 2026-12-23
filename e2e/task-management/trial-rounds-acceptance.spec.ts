/**
 * Publishing when something goes wrong on the way, in a real browser against
 * the real backend (#1146 acceptance; spec task-publication 「沒有收到發布的
 * 結果」「任務剛有變動」「切走再回來」「發布時非仲裁者的審核員歸零」). The unit
 * tests check the same rules against a mocked API; here the backend really
 * publishes, so a repeated request must not publish twice. Waits are web-first
 * assertions; there is no fixed sleep.
 */
import type { Locator, Page, Request } from "@playwright/test";

import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { metrics, nextStep, openDetail } from "../shared/task-detail-page.ts";
import { DESKTOP, activeIndex, closeTabAt, member, tabs, toast } from "../shared/task-list-page.ts";
import { LEAVE_TITLE, SINGLE_OUTPUT, createConfiguredTask } from "../shared/task-settings.ts";
import { addDataset, setTaskMember, type TestTask } from "../shared/tasks.ts";
import {
  addTeam,
  createReadyTask,
  finishRound,
  publishRound,
  readOverview,
} from "../shared/trial-rounds.ts";

const FINDINGS = "測試用的前一輪發現";
const CHANGES = "測試用的指引異動";
const NO_RESULT = "沒有收到發布的結果。請再按一次，不會重複發布。";
const JUST_CHANGED = "任務剛剛有變動，這次沒有發布。畫面已更新，請確認後再試一次。";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("發布途中旅程"));
});

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});

/** A task waiting for the IAA confirmation after its R1. */
async function waitingTask(page: Page): Promise<TestTask> {
  const task = await createReadyTask(page, 10);
  await publishRound(page, task.id);
  finishRound(task.id);
  return task;
}

/** Whether `url` is where a publication is sent. */
function isPublication(url: URL): boolean {
  return url.pathname.endsWith("/task-publications");
}

/** The revision notes of R2, opened from the card and filled in. */
async function fillNotes(page: Page): Promise<Locator> {
  await nextStep(page).getByRole("button", { name: "新增試標回合 R2" }).click();
  const dialog = page.getByRole("dialog", { name: "新增試標回合 R2：本輪修訂紀錄" });
  await dialog.getByRole("textbox", { name: /前一輪發現摘要/ }).fill(FINDINGS);
  await dialog.getByRole("textbox", { name: /指引異動摘要/ }).fill(CHANGES);
  return dialog;
}

/**
 * Follows the sidebar's 儀表板 as a shortcut would: the open dialog covers the
 * shell and hides it from assistive technology, so no pointer or role reaches it.
 */
async function leaveForTheDashboard(page: Page): Promise<void> {
  await page.locator('a[href="/dashboard/dashboard"]').first().dispatchEvent("click");
  await expect(page).toHaveURL(/\/dashboard\/dashboard$/);
}

test("沒有收到發布的結果: the round was made, leaving asks first, and pressing again adds no second round", async ({
  page,
}) => {
  const task = await waitingTask(page);
  await openDetail(page, task.id, task.name);
  const sent: Request[] = [];
  // The backend gets the first request and publishes; only its answer is lost.
  await page.route(isPublication, async (route) => {
    sent.push(route.request());
    const response = await route.fetch();
    if (sent.length === 1) await route.abort("connectionreset");
    else await route.fulfill({ response });
  });
  const dialog = await fillNotes(page);

  await dialog.getByRole("button", { name: "建立 R2" }).click();

  await expect(toast(page).filter({ hasText: NO_RESULT })).toHaveCount(1);
  await expect(dialog.getByRole("textbox", { name: /前一輪發現摘要/ })).toHaveValue(FINDINGS);
  expect((await readOverview(page, task.id)).currentRoundNo).toBe(2);

  await dialog.getByRole("button", { name: "建立 R2" }).click();

  await expect(dialog).toHaveCount(0);
  await expect(toast(page).filter({ hasText: "已建立試標回合" })).toHaveCount(1);
  await expect(metrics(page).first()).toHaveText("目前回合R2");
  expect(sent).toHaveLength(2);
  expect(sent[1]?.headers()["idempotency-key"]).toBe(sent[0]?.headers()["idempotency-key"]);
  expect(sent[1]?.postData()).toBe(sent[0]?.postData());
  expect((await readOverview(page, task.id)).rounds).toHaveLength(2);
});

test("切走再回來: typed notes survive leaving the page, and closing the workspace tab asks first", async ({
  page,
}) => {
  const task = await waitingTask(page);
  await openDetail(page, task.id, task.name);
  const index = await activeIndex(page);
  const dialog = await fillNotes(page);
  await leaveForTheDashboard(page);

  await tabs(page).nth(index).click();

  await expect(dialog.getByRole("textbox", { name: /前一輪發現摘要/ })).toHaveValue(FINDINGS);
  await expect(dialog.getByRole("textbox", { name: /指引異動摘要/ })).toHaveValue(CHANGES);
  await leaveForTheDashboard(page);

  await closeTabAt(page, index);

  await expect(page.getByRole("alertdialog", { name: LEAVE_TITLE })).toBeVisible();
});

test("任務剛有變動: a round made meanwhile stops this one, says so and shows the new state", async ({
  page,
}) => {
  const task = await waitingTask(page);
  await openDetail(page, task.id, task.name);
  const dialog = await fillNotes(page);
  await publishRound(page, task.id);

  await dialog.getByRole("button", { name: "建立 R2" }).click();

  await expect(toast(page).filter({ hasText: JUST_CHANGED })).toHaveCount(1);
  await expect(dialog).toHaveCount(0);
  await expect(metrics(page).first()).toHaveText("目前回合R2");
  await expect(page.getByTestId("overview-decision")).toContainText("R2 進行中");
  expect((await readOverview(page, task.id)).rounds).toHaveLength(2);
});

test("發布時非仲裁者的審核員歸零: the draft's row names the reviewer who is missing", async ({
  page,
}) => {
  const task = await createConfiguredTask(page, { ...SINGLE_OUTPUT, samplingValue: 10 });
  addDataset(task.id, 100);
  const { reviewer } = await addTeam(page, task.id);
  setTaskMember(task.id, reviewer, { role: "reviewer", status: "disabled" });

  await openDetail(page, task.id, task.name);

  const button = nextStep(page).getByRole("button", { name: "新增試標回合 R1" });
  await expect(button).toBeDisabled();
  await expect(button).toHaveAccessibleDescription(/至少需 1 位未被指定為仲裁者的啟用中審核員$/);
});
