/**
 * One person alone takes a task from its draft to the official run, in a real
 * browser against the real back end (single-annotator task 5.2; spec 03-03
 * §抽樣設定 第 22、23 條, §概覽 第 36 條): the leader is the annotator and the
 * reviewer too. Only the end of the trial round is written by shared/task_db.py.
 * Waits are web-first assertions or expect.poll; there is no fixed sleep.
 */
import type { Page } from "@playwright/test";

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
import { addLeaderToTeam, finishRound, readOverview } from "../shared/trial-rounds.ts";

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

test("一個人的旅程: he sets the minimum to 1, annotates the trial round alone and starts the official run", async ({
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
    const context = { taskId: task.id };
    const items = await readOwnItems(page, context);
    expect(items).toHaveLength(SAMPLES);
    await openToAnswer(page, workspaceAddress(context, items[0]!.datasetItemId));
    for (const { position } of items) {
      await expectPlace(page, position, SAMPLES);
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
  });

  // Nobody can submit a review before #1229; then his real reviews end the round here.
  finishRound(task.id);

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
});
