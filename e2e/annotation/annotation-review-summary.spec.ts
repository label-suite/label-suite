/**
 * The card above a reviewer's list, in a real browser with a real back end
 * (reviewer-list-summary task 8.1; spec 04-01 §沒有人提交的樣本, §審核員的任務摘要,
 * §沒有可處理的審核單位): the summary follows the reviews that are really sent, the
 * samples nobody has submitted yet have a way into the workspace, and
 * 「快速審核」 opens what is left. How the numbers are counted is proved by the
 * backend's tests. Waits are web-first assertions or expect.poll; there is no
 * fixed sleep.
 */
import type { Browser, Page } from "@playwright/test";

import { OUTPUTS } from "../shared/annotation-answering.ts";
import { DESKTOP, LIST_PATH, infoCard, signedInPerson } from "../shared/annotation-list-page.ts";
import {
  actionOf,
  moreEntries,
  openReviewCard,
  openReviewList,
  quickReview,
  reviewRows,
  reviewSummary,
  rowOf,
  unsentEntries,
  unsentNote,
} from "../shared/annotation-review-list.ts";
import {
  decide,
  expectUnit,
  finalCard,
  giveUnit,
  readUnits,
  reviewTask,
  sendButton,
  sendReview,
  unitAt,
} from "../shared/annotation-review.ts";
import { addRole } from "../shared/annotation-submission.ts";
import { crumb, readOwnItems } from "../shared/annotation-workspace-page.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { member } from "../shared/task-list-page.ts";
import { tab } from "../shared/workspace-tabs.ts";

test.describe.configure({ timeout: 60_000 });

const ROUND = "第 1 輪 · 試標回合 R1 · 本回合清單 2 筆";
const NOTHING = "這個任務沒有待你處理的審核";
const OWN_FIRST = "先送出自己的標記，才能審核這一筆";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("審核摘要負責人"));
});

/** The query of the page's address. */
const query = (page: Page) => new URL(page.url()).searchParams;

/** A task of `items` samples whose annotators have submitted nothing, and its reviewer's page. */
function untouched(browser: Browser, leader: Page, name: string, items: number) {
  return reviewTask(browser, leader, {
    name,
    outputs: [OUTPUTS.singleLabel],
    items,
    submitting: 0,
  });
}

test("[04-01-S135] 那個入口不帶標記員: the workspace says that there is nothing to review yet", async ({
  browser,
  page: leader,
}) => {
  const { page, task, units } = await untouched(browser, leader, "還沒送出", 2);
  expect(units).toEqual([]);
  await openReviewCard(page, task.id, "&annotator_id=somebody&status=pending&limit=50");
  await expect(unsentNote(page)).toContainText("其中 2 筆尚未送出，不計入審核清單：");
  await expect(unsentEntries(page)).toHaveCount(2);
  await expect(reviewRows(page)).toHaveCount(0);

  await unsentEntries(page).nth(1).click();

  await expect(page.getByText("暫無可審核內容")).toBeVisible();
  await expect(page.getByText("此標記員尚未送出此樣本，暫無可審核的內容。")).toBeVisible();
  expect(query(page).has("annotator_id")).toBe(false);
  expect(query(page).get("sample_id")).not.toBeNull();
  expect(Object.fromEntries(query(page))).toMatchObject({
    task_id: task.id,
    role: "reviewer",
    run_type: "dry_run",
    status: "pending",
    limit: "50",
  });
});

test("自己也要標的那一筆照列: it is counted and listed like the others, and leads back with the reason", async ({
  browser,
  page: leader,
}) => {
  const { page, task } = await reviewTask(browser, leader, {
    name: "自己也要標",
    outputs: [OUTPUTS.singleLabel],
    items: 3,
    submitting: 0,
    team: { annotators: 1 },
    beforeRound: ({ id }, { reviewer }) => addRole(leader, id, reviewer, "annotator"),
  });
  const own = await readOwnItems(page, { taskId: task.id });
  expect(own.length).toBeGreaterThan(0);
  const answers: string[] = [];
  page.on("response", async (response) => {
    if (response.url().includes("/unsubmitted-items")) answers.push(await response.text());
  });
  await openReviewCard(page, task.id);
  await expect(unsentNote(page)).toContainText("其中 3 筆尚未送出");
  await expect(unsentEntries(page)).toHaveCount(3);
  // The platform does not say that one of them is his to annotate.
  const [answer] = answers;
  const { data } = JSON.parse(answer ?? "") as { data: { items: object[] } };
  for (const item of data.items) {
    expect(Object.keys(item).sort()).toEqual(["datasetItemId", "sampleId"]);
  }

  await page
    .locator(`[data-testid="list-not-submitted-entry"][href*="${own[0]!.datasetItemId}"]`)
    .click();

  await expect(page.getByTestId("list-own-annotation-first")).toHaveText(OWN_FIRST);
  await expect(page).toHaveURL(new RegExp(`${LIST_PATH}\\?`));
  expect(query(page).has("sample_id")).toBe(false);
});

test("[04-01-S138] 送出之後摘要跟著變: the last one that waits is approved in the workspace", async ({
  browser,
  page: leader,
}) => {
  const { page, task, units } = await reviewTask(browser, leader, {
    name: "摘要跟著變",
    outputs: [OUTPUTS.freeText],
  });
  expect(units).toHaveLength(4);
  await sendReview(page, task.id, unitAt(units, 1).unitId, "disputed");
  for (const n of [2, 3]) await sendReview(page, task.id, unitAt(units, n).unitId, "finalized");
  const last = unitAt(units, 4);
  await openReviewList(page, task.id);
  await expect(reviewSummary(page)).toHaveText(
    `任務覆蓋 3 / 4 個審核單位 · 待審 1 個 · 爭議中 1 個 · ${ROUND}`,
  );

  await actionOf(rowOf(page, units, last.unitId)).click();
  await expectUnit(page, last);
  await decide(page, "自由文字", "approve");
  await sendButton(page).click();
  await expect(finalCard(page)).toBeVisible();
  await crumb(page, 1).getByRole("link").click();

  const after = `任務覆蓋 4 / 4 個審核單位 · 爭議中 1 個 · ${ROUND}`;
  await expect(reviewSummary(page)).toHaveText(after);
  const bar = infoCard(page).getByRole("progressbar", { name: /的審核覆蓋$/ });
  await expect(bar).toHaveAttribute("aria-valuetext", "任務覆蓋 4 / 4 個審核單位");
  await expect(bar).toHaveAttribute("aria-valuenow", "100");
  // Everything has been looked at, and still one is in dispute.
  await expect(page.getByTestId("list-task-status")).toHaveText("進行中");
  await page.reload();
  await expect(reviewSummary(page)).toHaveText(after);
});

test("[04-01-S145] 狀態操作後即時反映: a review sent elsewhere is there after a reload", async ({
  browser,
  page: leader,
}) => {
  const { page, task, units } = await reviewTask(browser, leader, {
    name: "重新整理",
    outputs: [OUTPUTS.singleLabel],
  });
  await openReviewList(page, task.id);
  await expect(reviewSummary(page)).toHaveText(
    `任務覆蓋 0 / 4 個審核單位 · 待審 4 個 · IAA 無法計算 · ${ROUND}`,
  );

  await sendReview(page, task.id, unitAt(units, 2).unitId, "disputed");
  await page.reload();
  await expect(reviewSummary(page)).toHaveText(
    `任務覆蓋 1 / 4 個審核單位 · 待審 3 個 · 爭議中 1 個 · IAA 無法計算 · ${ROUND}`,
  );

  await sendReview(page, task.id, unitAt(units, 3).unitId, "finalized");
  await page.reload();
  await expect(reviewSummary(page)).toHaveText(
    `任務覆蓋 2 / 4 個審核單位 · 待審 2 個 · 爭議中 1 個 · IAA 無法計算 · ${ROUND}`,
  );
});

test("[04-01-S197] 清單上的快速審核落在可處理的單位: whatever the filter shows", async ({
  browser,
  page: leader,
}) => {
  const { page, task, units } = await reviewTask(browser, leader, {
    name: "快速審核",
    outputs: [OUTPUTS.singleLabel],
  });
  await sendReview(page, task.id, unitAt(units, 1).unitId, "finalized");
  await sendReview(page, task.id, unitAt(units, 2).unitId, "disputed");
  await openReviewList(page, task.id, "&status=finalized");
  await expect(reviewRows(page)).toHaveCount(1);

  await quickReview(page).click();

  await expectUnit(page, unitAt(units, 3));
  expect(query(page).get("status")).toBe("finalized");
  expect(query(page).get("reviewer_id")).toMatch(/^[0-9a-f-]{36}$/);
});

test("[04-01-S198] 清單上沒有可處理時留在清單: with the reason, until there is one again", async ({
  browser,
  page: leader,
}) => {
  const {
    page,
    task,
    team,
    units: his,
  } = await reviewTask(browser, leader, {
    name: "沒有可處理的",
    outputs: [OUTPUTS.singleLabel],
    team: { arbiter: true },
  });
  const { context, page: other } = await signedInPerson(browser, team.arbiter!);
  // Two are his and settled, two wait for his colleague, whoever had them before.
  const all = [...his, ...(await readUnits(other, task.id))];
  expect(all).toHaveLength(4);
  for (const [index, { unitId }] of all.entries()) {
    giveUnit(task.id, unitId, index < 2 ? team.reviewer : team.arbiter!);
    if (index < 2) await sendReview(page, task.id, unitId, "finalized");
  }
  await context.close();
  await openReviewList(page, task.id);
  await expect(reviewRows(page)).toHaveCount(2);

  await quickReview(page).click();

  const notice = page.getByTestId("list-no-actionable-notice");
  await expect(notice).toContainText(NOTHING);
  await expect(notice).toContainText("你在這個任務的審核工作都完成了。");
  await expect(page).toHaveURL(new RegExp(`${LIST_PATH}\\?.*notice=no_actionable_review`));
  expect(query(page).has("sample_id")).toBe(false);
  await expect(reviewRows(page)).toHaveCount(2);
  await expect(quickReview(page)).toBeFocused();

  // One of his colleague's is his now: it opens, and the list he left says nothing old.
  const next = unitAt(all, 3);
  giveUnit(task.id, next.unitId, team.reviewer);
  await quickReview(page).click();
  await expectUnit(page, next);
  await tab(page, "標記清單").click();

  await expect(reviewRows(page)).toHaveCount(3);
  await expect(notice).toHaveCount(0);
  expect(query(page).has("notice")).toBe(false);
});

test("只用鍵盤按快速審核與顯示更多: every stop in order, and the focus where he can go on", async ({
  browser,
  page: leader,
}) => {
  const { page, task } = await untouched(browser, leader, "只用鍵盤", 45);
  await openReviewCard(page, task.id);
  await expect(unsentEntries(page)).toHaveCount(20);
  await infoCard(page).getByRole("heading", { level: 2 }).focus();

  await page.keyboard.press("Tab");
  await expect(quickReview(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("list-no-actionable-notice")).toBeVisible();
  await expect(quickReview(page)).toBeFocused();
  await expect(quickReview(page)).not.toHaveAttribute("aria-busy", "true");

  for (let index = 0; index < 20; index += 1) {
    await page.keyboard.press("Tab");
    await expect(unsentEntries(page).nth(index)).toBeFocused();
  }
  await page.keyboard.press("Tab");
  await expect(moreEntries(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(unsentEntries(page)).toHaveCount(40);
  await expect(unsentEntries(page).nth(20)).toBeFocused();

  for (let index = 0; index < 20; index += 1) await page.keyboard.press("Tab");
  await expect(moreEntries(page)).toBeFocused();
  await page.keyboard.press("Space");
  await expect(unsentEntries(page)).toHaveCount(45);
  await expect(unsentEntries(page).nth(40)).toBeFocused();
  await expect(moreEntries(page)).toHaveCount(0);
});
