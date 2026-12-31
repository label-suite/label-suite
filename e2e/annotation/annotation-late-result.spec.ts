/**
 * The answer to a submission that comes late (next-item-lookup; spec annotation-submission
 * "送出後說得出下一筆", annotation-workspace-access "說得出是哪一個回合"): she has left the workspace
 * and is back by then, or the task went back to draft and was published again meanwhile. The rounds
 * really end and really begin; only how long the answer takes is made here. What becomes of every
 * other order is in the frontend's `round-orders.test.ts`. Waits are web-first assertions or
 * expect.poll; there is no fixed sleep.
 */
import type { Browser, Page } from "@playwright/test";

import { DESKTOP, signedInPerson } from "../shared/annotation-list-page.ts";
import { readAnswer, submitAnswer } from "../shared/annotation-submission.ts";
import { LABELS, labelAnswer } from "../shared/annotation-work.ts";
import {
  answerBlock,
  expectPlace,
  openToAnswer,
  progressText,
  readOwnItems,
  readableTask,
  sampleInAddress,
  saveState,
  submitButton,
  workspaceAddress,
} from "../shared/annotation-workspace-page.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { endRound } from "../shared/round-end.ts";
import { member, toast } from "../shared/task-list-page.ts";
import { closeCycle, publishRound } from "../shared/trial-rounds.ts";
import { heading, tab } from "../shared/workspace-tabs.ts";

const SUBMITTED = "標記已送出";
const NOT_STORED = "剛才的內容沒有存入。";
const CHANGED = "尚未儲存的變更";
const NEVER = "尚未儲存";
const HOME = "儀表板";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("晚到結果負責人"));
});

/** Who is at the workspace, and what lets go of the answer that is held for her. */
let opened: { page: Page } | null = null;
let letGo = () => {};

// A held answer must finish before the page closes, also when an assertion threw.
test.afterEach(async () => {
  letGo();
  const her = opened;
  if (her !== null) await her.page.unrouteAll({ behavior: "wait" });
  opened = null;
});

const label = (page: Page, name: string) =>
  answerBlock(page, LABELS.block).getByRole("button", { name, exact: true });

async function choose(page: Page, name: string): Promise<void> {
  await label(page, name).click();
  await expect(label(page, name)).toHaveAttribute("aria-pressed", "true");
}

/** An annotator at the first of her four items; the dataset has one more. */
async function atTheFirst(browser: Browser, leaderPage: Page) {
  const { task, team } = await readableTask(leaderPage, {
    samples: 4,
    payload: { datasetRecordCount: 5 },
  });
  const { page } = await signedInPerson(browser, team.annotators[0]!);
  opened = { page };
  const context = { taskId: task.id };
  const [item, second] = (await readOwnItems(page, context)).map(
    ({ datasetItemId }) => datasetItemId,
  );
  await openToAnswer(page, workspaceAddress(context, item!));
  return { page, context, item: item!, second: second!, title: new RegExp(task.name) };
}

/** Keeps her next submission or its answer back until `release`. */
async function holdSubmission(page: Page, which: "request" | "answer") {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  letGo = () => release();
  let arrive = () => {};
  const arrived = new Promise<void>((resolve) => (arrive = resolve));
  await page.route(
    /\/annotation-submission\?/,
    async (route) => {
      if (which === "request") {
        arrive();
        await released;
      }
      const response = await route.fetch();
      arrive();
      await released;
      await route.fulfill({ response });
    },
    { times: 1 },
  );
  return { arrived, release };
}

/** Goes to the dashboard, lets something happen there, and comes back to the workspace's tab. */
async function away(page: Page, title: RegExp, meanwhile: () => Promise<void> = async () => {}) {
  await tab(page, HOME).click();
  await expect(heading(page, HOME)).toBeVisible();
  await meanwhile();
  await page.getByRole("tab", { name: title }).click();
  await expect(submitButton(page)).toBeVisible();
}

/**
 * The round ends as its people end it, and the task goes back to draft and is published again. A
 * round leaves one item of the dataset out, so this goes on until hers is drawn.
 */
async function publishAgain(leaderPage: Page, her: Page, taskId: string, item: string) {
  await expect(async () => {
    await endRound(leaderPage, taskId);
    await closeCycle(leaderPage, taskId);
    await publishRound(leaderPage, taskId);
    const items = await readOwnItems(her, { taskId });
    expect(items.map(({ datasetItemId }) => datasetItemId)).toContain(item);
  }).toPass();
}

test("往後找再從頭找: the answer comes after she has left and is back, and leads her on", async ({
  browser,
  page,
}) => {
  const her = await atTheFirst(browser, page);
  const { arrived, release } = await holdSubmission(her.page, "answer");
  await choose(her.page, LABELS.first);
  await submitButton(her.page).click();
  await arrived;
  await away(her.page, her.title);

  release();

  await expect(toast(her.page)).toContainText(SUBMITTED);
  await expectPlace(her.page, 2, 4);
  await expect.poll(() => sampleInAddress(her.page)).toBe(her.second);
  await expect(progressText(her.page)).toHaveText("1 / 4 已送出");
  await expect(saveState(her.page)).toHaveText(NEVER);
});

test("說得出是哪一個回合: the answer of the old round changes nothing of the new one, and what she chose there is submitted there", async ({
  browser,
  page,
}) => {
  test.slow();
  const her = await atTheFirst(browser, page);
  const { arrived, release } = await holdSubmission(her.page, "answer");
  await choose(her.page, LABELS.first);
  await submitButton(her.page).click();
  await arrived;
  await away(her.page, her.title, () => publishAgain(page, her.page, her.context.taskId, her.item));
  await expect(progressText(her.page)).toHaveText("0 / 4 已送出");
  await expect(label(her.page, LABELS.first)).toHaveAttribute("aria-pressed", "false");
  await choose(her.page, LABELS.second);

  release();

  await expect(toast(her.page)).toContainText(`樣本 1：${SUBMITTED}`);
  await expect(label(her.page, LABELS.second)).toHaveAttribute("aria-pressed", "true");
  await expect(saveState(her.page)).toHaveText(CHANGED);
  await expect(progressText(her.page)).toHaveText("0 / 4 已送出");
  expect(sampleInAddress(her.page)).toBe(her.item);
  expect(await readAnswer(her.page, her.context, her.item)).toMatchObject({
    status: "pending",
    outputs: null,
  });

  await submitButton(her.page).click();
  await expect(progressText(her.page)).toHaveText("1 / 4 已送出");
  expect(await readAnswer(her.page, her.context, her.item)).toMatchObject({
    status: "submitted",
    outputs: labelAnswer(LABELS.second),
  });
});

test("說得出是哪一個回合: a change that reaches the platform only after the new round began is stored in neither", async ({
  browser,
  page,
}) => {
  test.slow();
  const her = await atTheFirst(browser, page);
  await submitAnswer(her.page, her.context, her.item, labelAnswer(LABELS.first));
  await her.page.reload();
  await expect(label(her.page, LABELS.first)).toHaveAttribute("aria-pressed", "true");
  const { arrived, release } = await holdSubmission(her.page, "request");
  await choose(her.page, LABELS.second);
  await submitButton(her.page).click();
  await arrived;
  await away(her.page, her.title, () => publishAgain(page, her.page, her.context.taskId, her.item));
  await expect(progressText(her.page)).toHaveText("0 / 4 已送出");

  release();

  await expect(toast(her.page)).toContainText(NOT_STORED);
  expect(await readAnswer(her.page, her.context, her.item)).toMatchObject({
    status: "pending",
    outputs: null,
  });
  await choose(her.page, LABELS.first);
  await submitButton(her.page).click();
  await expect(progressText(her.page)).toHaveText("1 / 4 已送出");
});

test("[04-02-S401] 不是自己的了就說沒有存入 (6), changed after she had sent it: she is told that what she sent is submitted and what she changed since is not stored", async ({
  browser,
  page,
}) => {
  test.slow();
  const her = await atTheFirst(browser, page);
  const { arrived, release } = await holdSubmission(her.page, "answer");
  await choose(her.page, LABELS.first);
  await submitButton(her.page).click();
  await arrived;
  await choose(her.page, LABELS.second);
  await away(her.page, her.title, () => publishAgain(page, her.page, her.context.taskId, her.item));
  await expect(progressText(her.page)).toHaveText("0 / 4 已送出");

  release();

  await expect(toast(her.page)).toContainText(`樣本 1：${SUBMITTED}`);
  await expect(toast(her.page)).toContainText(NOT_STORED);
  await expect(label(her.page, LABELS.second)).toHaveAttribute("aria-pressed", "false");
  await expect(saveState(her.page)).toHaveText(NEVER);
  expect(sampleInAddress(her.page)).toBe(her.item);
  expect(await readAnswer(her.page, her.context, her.item)).toMatchObject({
    status: "pending",
    outputs: null,
  });
});
