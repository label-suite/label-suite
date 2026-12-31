/**
 * One person alone takes a task from its draft to its completion, in a real
 * browser against the real back end (single-annotator task 5.2; spec 03-03
 * §抽樣設定 第 22、23 條, §概覽 第 36 條): the leader is the annotator and the
 * reviewer too, and each step is his own work on the screen. Waits are web-first assertions or expect.poll; there is no fixed sleep.
 */
import type { Page } from "@playwright/test";

import { sendCorrected } from "../shared/annotation-arbitration.ts";
import {
  decide,
  finalCard,
  readUnits,
  sendButton,
  sendReview,
  unitAddress,
} from "../shared/annotation-review.ts";
import { LABELS } from "../shared/annotation-work.ts";
import {
  answerBlock,
  expectPlace,
  openToAnswer,
  readOwnItems,
  submitButton,
  workspaceAddress,
} from "../shared/annotation-workspace-page.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { chooseRulings, confirmRuling, openRulings } from "../shared/leader-rulings.ts";
import { switchLanguage } from "../shared/prototype-look.ts";
import { header, nextStep, openDetail, overview, selectTab } from "../shared/task-detail-page.ts";
import {
  DESKTOP,
  PHONE,
  boxOf,
  expectNoSideScroll,
  member,
  toast,
} from "../shared/task-list-page.ts";
import {
  SINGLE_OUTPUT,
  cardButton,
  chooseSection,
  createConfiguredTask,
  readSettings,
  startEdit,
} from "../shared/task-settings.ts";
import {
  addLeaderToTeam,
  publishRound,
  readOverview,
  setSampling,
} from "../shared/trial-rounds.ts";

const NOTE = "只有 1 位標記員時，無法計算標記員之間的一致性（IAA）。";
const NOTE_EN = "With only 1 annotator, agreement between annotators (IAA) can't be computed.";
/** The dataset, and how many of it the trial round takes. */
const RECORDS = 5;
const SAMPLES = 2;

/** The reminder rows of the next-step card. */
function reminder(page: Page) {
  return nextStep(page).getByRole("listitem").filter({ hasText: "提醒" });
}

/** Presses a button that publishes and confirms that nobody arbitrates: he has no one to name. */
async function publish(page: Page, action: string, confirm: string, done: string): Promise<void> {
  await nextStep(page).getByRole("button", { name: action }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: confirm, exact: true }).click();
  await expect(toast(page).filter({ hasText: done })).toHaveCount(1);
}

type RunType = "dry_run" | "official_run";

/** Submits every item of a stage that is his, in the workspace, one after the other. */
async function annotateAll(
  page: Page,
  taskId: string,
  runType: RunType,
  count: number,
): Promise<void> {
  const context = { taskId, runType };
  const items = await readOwnItems(page, context);
  expect(items).toHaveLength(count);
  await openToAnswer(page, workspaceAddress(context, items[0]!.datasetItemId));
  for (const { position } of items) {
    await expectPlace(page, position, count);
    const label = answerBlock(page, LABELS.block).getByRole("button", {
      name: LABELS.first,
      exact: true,
    });
    await label.click();
    await expect(label).toHaveAttribute("aria-pressed", "true");
    await submitButton(page).click();
    await expect
      .poll(async () => (await readOwnItems(page, context))[position - 1]?.status)
      .toBe("submitted");
  }
}

/** Approves every unit of a stage, in the workspace: each is settled and stays on the page. */
async function reviewAll(
  page: Page,
  taskId: string,
  runType: RunType,
  count: number,
): Promise<void> {
  const units = await readUnits(page, taskId, runType);
  expect(units).toHaveLength(count);
  for (const unit of units) {
    await page.goto(unitAddress(taskId, unit, "", runType));
    await decide(page, LABELS.block, "approve");
    await sendButton(page).click();
    await expect(finalCard(page)).toBeVisible();
  }
  await expect(finalCard(page)).toContainText("這個任務沒有待你處理的審核");
}

/** The note under the minimum annotators, in the editor or the view. */
function note(page: Page) {
  return page.getByTestId("single-annotator-note");
}

/** Expects the note to be whole: on the screen's width and not cut off. */
async function expectNoteFits(page: Page): Promise<void> {
  const box = await boxOf(note(page));
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
  expect(await note(page).evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);
  await expectNoSideScroll(page);
}

test("[03-03-S455] (3) 一個人兼三種角色走得完: he annotates and reviews alone, from the draft to 「標記完成」", async ({
  page,
}) => {
  test.slow();
  const leader = member("一個人的旅程");
  await page.setViewportSize(DESKTOP);
  await signIn(page, leader);
  const task = await createConfiguredTask(page, {
    ...SINGLE_OUTPUT,
    datasetRecordCount: RECORDS,
    samplingValue: SAMPLES,
  });
  await addLeaderToTeam(page, task.id, leader);

  await test.step("he fills in 1, reads why there will be no IAA, and saves", async () => {
    await openDetail(page, task.id, task.name);
    await expect(nextStep(page).getByRole("button", { name: "新增試標回合 R1" })).toBeDisabled();
    await selectTab(page, "設定");
    await chooseSection(page, "抽樣設定");
    await expect(note(page)).toHaveCount(0);
    await startEdit(page, "抽樣設定");
    const minimum = page.getByRole("textbox", { name: "最少標記者數" });
    await minimum.fill("1");
    await expect(note(page)).toHaveText(NOTE);
    await expect(minimum).toHaveAccessibleDescription(NOTE);
    await cardButton(page, "儲存").click();
    await expect(toast(page).filter({ hasText: "抽樣設定已更新" })).toHaveCount(1);
    await expect(note(page)).toHaveText(NOTE);
    expect((await readSettings(page, task.id)).sampling).toMatchObject({ minAnnotators: 1 });
  });

  await test.step("on a phone, in both languages, the note wraps and nothing scrolls sideways", async () => {
    await page.setViewportSize(PHONE);
    await expectNoteFits(page);
    await switchLanguage(page, "en");
    await expect(note(page)).toHaveText(NOTE_EN);
    await expectNoteFits(page);
    await switchLanguage(page, "zh-TW");
    await startEdit(page, "抽樣設定");
    await expectNoteFits(page);
    await switchLanguage(page, "en");
    await expect(note(page)).toHaveText(NOTE_EN);
    await expectNoteFits(page);
    await switchLanguage(page, "zh-TW");
    await cardButton(page, "取消").click();
    await page.setViewportSize(DESKTOP);
  });

  await test.step("the draft's reminder says it too, and he publishes R1", async () => {
    await selectTab(page, "概覽");
    await expect(reminder(page)).toHaveText(`提醒 IAA 提醒 ${NOTE}`);
    await publish(page, "新增試標回合 R1", "發布", "已建立試標回合");
  });

  await test.step("every item of the round is his, and he submits them all in the workspace", async () => {
    await annotateAll(page, task.id, "dry_run", SAMPLES);
  });

  await test.step("he reviews each of them himself, and the last review ends the round", async () => {
    expect((await readOverview(page, task.id)).status).toBe("dry_run_in_progress");
    await reviewAll(page, task.id, "dry_run", SAMPLES);
    expect((await readOverview(page, task.id)).status).toBe("waiting_iaa_confirmation");
  });

  await test.step("the overview says that there is no IAA and why, not that it failed", async () => {
    await openDetail(page, task.id, task.name);
    await expect(page.getByTestId("trial-round-row").locator("td")).toHaveText([
      "R1",
      String(SAMPLES),
      "1",
      "無法計算",
      "無法計算",
      "無法判定",
      /^\d{4}-\d{2}-\d{2}$/,
    ]);
    await expect(reminder(page)).toHaveText(`提醒 IAA 無法判定 ${NOTE}`);
    await expect(nextStep(page)).not.toContainText("未達");
    await expect(overview(page)).not.toContainText("計算失敗");
  });

  await test.step("he starts the official run, and every item left is his", async () => {
    await publish(page, "開始正式標記", "開始正式標記", "已啟動正式標記");
    await expect(header(page).getByText("正式標記中", { exact: true })).toBeVisible();
    expect((await readOverview(page, task.id)).status).toBe("official_run_in_progress");
    const official = await readOwnItems(page, { taskId: task.id, runType: "official_run" });
    expect(official).toHaveLength(RECORDS - SAMPLES);
  });

  await test.step("he annotates and reviews those too, and completes the task without being asked again", async () => {
    await annotateAll(page, task.id, "official_run", RECORDS - SAMPLES);
    await openDetail(page, task.id, task.name);
    const complete = nextStep(page).getByRole("button", { name: "標記完成" });
    await expect(complete).toBeDisabled();
    await reviewAll(page, task.id, "official_run", RECORDS - SAMPLES);
    await openDetail(page, task.id, task.name);
    await complete.click();

    await expect(toast(page).filter({ hasText: "任務已標記完成" })).toHaveCount(1);
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    expect((await readOverview(page, task.id)).status).toBe("completed");
  });
});

test("[03-03-S455] (2) 他自己修正而產生的爭議由他自己裁定: the last one settled ends the trial round", async ({
  page,
}) => {
  test.slow();
  const leader = member("一個人的裁定");
  await page.setViewportSize(DESKTOP);
  await signIn(page, leader);
  const task = await createConfiguredTask(page, {
    ...SINGLE_OUTPUT,
    ...{ datasetRecordCount: RECORDS, samplingValue: SAMPLES },
  });
  await addLeaderToTeam(page, task.id, leader);
  await setSampling(page, task.id, { samplingValue: SAMPLES, minAnnotators: 1 });
  await publishRound(page, task.id);
  await annotateAll(page, task.id, "dry_run", SAMPLES);
  const [disputed, approved] = await readUnits(page, task.id, "dry_run");
  await sendCorrected(page, task.id, disputed!.unitId, {
    single_label: { paths: [[LABELS.second]] },
  });
  await sendReview(page, task.id, approved!.unitId, "finalized");
  expect((await readOverview(page, task.id)).status).toBe("dry_run_in_progress");

  await openRulings(page, task.id, disputed!.unitId);
  await chooseRulings(page, ["reviewer"]);
  await confirmRuling(page).click();

  await expect(toast(page).filter({ hasText: "已完成裁定" })).toHaveCount(1);
  await expect
    .poll(async () => (await readOverview(page, task.id)).status)
    .toBe("waiting_iaa_confirmation");
  const [settled] = await readUnits(page, task.id, "dry_run");
  expect(settled?.state).toBe("finalized");
  // The page has read the task again, too.
  await selectTab(page, "概覽");
  await expect(nextStep(page).getByRole("button", { name: "開始正式標記" })).toBeVisible();
});
