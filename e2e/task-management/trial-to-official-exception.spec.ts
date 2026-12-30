/**
 * The other half of the way in trial-to-official.spec.ts (final-exceptions task
 * 9.2; spec 03-03 §試標完成條件, §結案條件): in the trial round and in the official
 * run the arbiter takes neither side of one unit, so the stage cannot end before
 * the project leader settles it. Everybody works on a screen of his own; the
 * platform ends the round and computes the agreement by itself, and nothing here
 * writes a state, a round or a number. No page leads to the exceptions yet, so the
 * leader opens their address. Waits are web-first assertions or expect.poll;
 * there is no fixed sleep.
 */
import type { Page } from "@playwright/test";

import { choose, disputes, openDispute, rulingButton } from "../shared/annotation-arbitration.ts";
import {
  confirmButton,
  decideOn,
  exceptionAddress,
  expectAtPool,
  expectException,
  readExceptions,
  summary,
  type Action,
  type RunType,
} from "../shared/annotation-exception.ts";
import { DESKTOP, signedInPerson } from "../shared/annotation-list-page.ts";
import {
  correction,
  decide,
  finalCard,
  readUnits,
  sendButton,
  unitAddress,
  unitRow,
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
import { header, nextStep, openDetail } from "../shared/task-detail-page.ts";
import { member, toast } from "../shared/task-list-page.ts";
import type { TestTask } from "../shared/tasks.ts";
import { createReadyTask, readOverview, teamOf } from "../shared/trial-rounds.ts";

// Making a task's team triples it.
test.describe.configure({ timeout: 90_000 });

/** The dataset, and how many of it the trial round takes. */
const RECORDS = 5;
const SAMPLES = 3;

/** Presses a button of the next-step card and waits for what it says. */
async function act(page: Page, name: string, done: string): Promise<void> {
  await nextStep(page).getByRole("button", { name, exact: true }).click();
  await expect(toast(page).filter({ hasText: done })).toHaveCount(1);
}

/** Submits every item of a stage that is hers, on the screen, with one label for each. */
async function annotateAll(
  page: Page,
  taskId: string,
  runType: RunType,
  labels: readonly string[],
): Promise<void> {
  const context = { taskId, runType };
  const items = await readOwnItems(page, context);
  if (items.length === 0) return;
  await openToAnswer(page, workspaceAddress(context, items[0]!.datasetItemId));
  for (const [index, { position }] of items.entries()) {
    await expectPlace(page, position, items.length);
    const name = labels[index % labels.length] ?? LABELS.first;
    const label = answerBlock(page, LABELS.block).getByRole("button", { name, exact: true });
    await label.click();
    await expect(label).toHaveAttribute("aria-pressed", "true");
    await submitButton(page).click();
    await expect
      .poll(async () => (await readOwnItems(page, context))[index]?.status)
      .toBe("submitted");
  }
}

/** Reviews every unit of a stage on the screen: the first is corrected, the others are approved. */
async function reviewAll(page: Page, taskId: string, runType: RunType): Promise<void> {
  for (const [index, unit] of (await readUnits(page, taskId, runType)).entries()) {
    await page.goto(unitAddress(taskId, unit, "", runType));
    await expect(sendButton(page)).toBeVisible();
    if (index === 0) await correction(page).locator('button[aria-pressed="false"]').first().click();
    await decide(page, LABELS.block, index === 0 ? "modify" : "approve");
    await sendButton(page).click();
    if (index === 0) await expect(unitRow(page, unit.unitId)).toContainText("爭議中");
    else await expect(finalCard(page)).toBeVisible();
  }
}

/** The arbiter takes neither side of the one unit in dispute, on the screen. */
async function ruleNeither(page: Page, taskId: string, runType: RunType): Promise<void> {
  const [unit] = await readUnits(page, taskId, runType);
  await openDispute(page, taskId, unit!, runType);
  await expect(disputes(page)).toHaveCount(1);
  await choose(page, ["neither"]);
  await rulingButton(page).click();
  await expect(toast(page).filter({ hasText: "仲裁已送出" })).toHaveCount(1);
}

/** The leader settles the last exception of a stage, on the screen. */
async function settle(
  page: Page,
  task: TestTask,
  runType: RunType,
  action: Action,
  says: string,
): Promise<void> {
  const left = await readExceptions(page, { task, runType });
  expect(left).toHaveLength(1);
  await page.goto(exceptionAddress({ task, runType }));
  await expectException(page, left[0]!);
  await decideOn(page, action);
  await expect(summary(page)).toContainText(says);
  await confirmButton(page).click();
  await expectAtPool(page, task.id);
}

test("兩個階段各有一項經例外池收尾: the round and the task end only once the leader has settled it", async ({
  browser,
  page: leader,
}) => {
  await leader.setViewportSize(DESKTOP);
  await signIn(leader, member("例外整段負責人"));
  const task = await createReadyTask(leader, SAMPLES, { datasetRecordCount: RECORDS });
  const team = teamOf(task.id);
  const people = [...team.annotators, team.reviewer, team.arbiter!];
  const [first, second, reviewer, arbiter] = await Promise.all(
    people.map(async (each) => (await signedInPerson(browser, each)).page),
  ).then((pages) => pages as [Page, Page, Page, Page]);
  const status = async () => (await readOverview(leader, task.id)).status;

  await test.step("the trial round: what is left to the leader keeps it from ending", async () => {
    await openDetail(leader, task.id, task.name);
    await act(leader, "新增試標回合 R1", "已建立試標回合");
    // They agree on two of three.
    await annotateAll(first, task.id, "dry_run", [LABELS.first, LABELS.second, LABELS.first]);
    await annotateAll(second, task.id, "dry_run", [LABELS.first, LABELS.second, LABELS.second]);
    await reviewAll(reviewer, task.id, "dry_run");
    await ruleNeither(arbiter, task.id, "dry_run");
    expect(await status()).toBe("dry_run_in_progress");
  });

  await test.step("[03-03-S197] 試標五條都滿足才自動轉: settled, it ends, and its agreement is a real number", async () => {
    await settle(leader, task, "dry_run", "reviewer", "已選擇：採用審核員答案");
    await expect.poll(status).toBe("waiting_iaa_confirmation");
    await expect
      .poll(async () => (await readOverview(leader, task.id)).rounds[0]?.iaaStatus)
      .toBe("computed");
    await openDetail(leader, task.id, task.name);
    await expect(leader.getByTestId("trial-round-row").locator("td").nth(3)).toHaveText(
      /^-?\d\.\d{2}$/,
    );
  });

  await test.step("the official run: the task cannot be completed while one is left", async () => {
    await act(leader, "開始正式標記", "已啟動正式標記");
    await expect(header(leader).getByText("正式標記中", { exact: true })).toBeVisible();
    await annotateAll(first, task.id, "official_run", [LABELS.first]);
    await annotateAll(second, task.id, "official_run", [LABELS.second]);
    await reviewAll(reviewer, task.id, "official_run");
    await ruleNeither(arbiter, task.id, "official_run");
    await openDetail(leader, task.id, task.name);
    await expect(nextStep(leader).getByRole("button", { name: "標記完成" })).toBeDisabled();
  });

  await test.step("left out of the dataset, it is settled, and the leader completes the task", async () => {
    await settle(leader, task, "official_run", "exclude", "已選擇：排除於資料集");
    await openDetail(leader, task.id, task.name);
    await act(leader, "標記完成", "任務已標記完成");
    expect(await status()).toBe("completed");
  });
});
