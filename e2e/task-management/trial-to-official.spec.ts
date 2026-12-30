/**
 * A task from its first trial round to its completion, each person on a screen
 * of his own (annotation-arbitration task 9.3, taken over from #1419; spec 03-03
 * §試標完成條件, §結案條件): two annotators, a reviewer who approves some and
 * corrects one, an arbiter who settles what is in dispute, and the project leader
 * who reads what became of the agreement and starts the official run. The task moves on by
 * itself; nothing here writes a state, a round or a number. Waits are web-first
 * assertions or expect.poll; there is no fixed sleep.
 */
import type { Page } from "@playwright/test";

import { choose, disputes, openDispute, rulingButton } from "../shared/annotation-arbitration.ts";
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
import { createReadyTask, readOverview, teamOf } from "../shared/trial-rounds.ts";

test.describe.configure({ timeout: 180_000 });

type RunType = "dry_run" | "official_run";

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
): Promise<number> {
  const context = { taskId, runType };
  const items = await readOwnItems(page, context);
  if (items.length === 0) return 0;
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
  return items.length;
}

/** Reviews every unit of a stage on the screen: the first is corrected, the others are approved. */
async function reviewAll(page: Page, taskId: string, runType: RunType): Promise<void> {
  const units = await readUnits(page, taskId, runType);
  for (const [index, unit] of units.entries()) {
    await page.goto(unitAddress(taskId, unit, "", runType));
    await expect(sendButton(page)).toBeVisible();
    if (index > 0) {
      await decide(page, LABELS.block, "approve");
      await sendButton(page).click();
      await expect(finalCard(page)).toBeVisible();
      continue;
    }
    const other = correction(page).locator('button[aria-pressed="false"]').first();
    await other.click();
    await decide(page, LABELS.block, "modify");
    await sendButton(page).click();
    await expect(unitRow(page, unit.unitId)).toContainText("爭議中");
  }
}

/** Settles the one unit in dispute, on the screen. */
async function rule(page: Page, taskId: string, runType: RunType): Promise<void> {
  const [unit] = await readUnits(page, taskId, runType);
  await openDispute(page, taskId, unit!, runType);
  await expect(disputes(page)).toHaveCount(1);
  await choose(page, ["reviewer"]);
  await rulingButton(page).click();
  await expect(finalCard(page)).toContainText("仲裁採用審核員答案");
}

test("從試標走到正式標記到完成: annotated, reviewed and ruled on by five people, and nobody helps it along", async ({
  browser,
  page: leader,
}) => {
  await leader.setViewportSize(DESKTOP);
  await signIn(leader, member("整段旅程負責人"));
  const task = await createReadyTask(leader, SAMPLES, { datasetRecordCount: RECORDS });
  const team = teamOf(task.id);
  const people = [...team.annotators, team.reviewer, team.arbiter!];
  const [first, second, reviewer, arbiter] = await Promise.all(
    people.map(async (each) => (await signedInPerson(browser, each)).page),
  ).then((pages) => pages as [Page, Page, Page, Page]);
  const status = async () => (await readOverview(leader, task.id)).status;

  await test.step("the leader publishes the first round, and both annotators submit it", async () => {
    await openDetail(leader, task.id, task.name);
    await act(leader, "新增試標回合 R1", "已建立試標回合");
    // They agree on two of three.
    await annotateAll(first, task.id, "dry_run", [LABELS.first, LABELS.second, LABELS.first]);
    await annotateAll(second, task.id, "dry_run", [LABELS.first, LABELS.second, LABELS.second]);
  });

  await test.step("one is corrected and the others are approved: the round goes on", async () => {
    await reviewAll(reviewer, task.id, "dry_run");
    expect(await status()).toBe("dry_run_in_progress");
  });

  await test.step("the arbiter settles the last one: the round is over, and its agreement was computed", async () => {
    await rule(arbiter, task.id, "dry_run");
    await expect.poll(status).toBe("waiting_iaa_confirmation");
    await expect
      .poll(async () => (await readOverview(leader, task.id)).rounds[0]?.iaaStatus)
      .not.toBe("pending");
    await openDetail(leader, task.id, task.name);
    const cells = leader.getByTestId("trial-round-row").locator("td");
    await expect(cells.nth(0)).toHaveText("R1");
    // This run computes with the stand-in, which never gives a number (spec e2e-testing
    // 「IAA 替身」); with the real measures the same journey shows one here.
    await expect(cells.nth(3)).toHaveText("無法計算");
  });

  await test.step("the official run: annotated, reviewed and ruled on once more", async () => {
    await act(leader, "開始正式標記", "已啟動正式標記");
    await expect(header(leader).getByText("正式標記中", { exact: true })).toBeVisible();
    const done = [
      await annotateAll(first, task.id, "official_run", [LABELS.first]),
      await annotateAll(second, task.id, "official_run", [LABELS.second]),
    ];
    expect(done[0]! + done[1]!).toBeGreaterThanOrEqual(RECORDS - SAMPLES);
    await reviewAll(reviewer, task.id, "official_run");
    await openDetail(leader, task.id, task.name);
    await expect(nextStep(leader).getByRole("button", { name: "標記完成" })).toBeDisabled();
    await rule(arbiter, task.id, "official_run");
  });

  await test.step("nothing is left, and the leader completes the task", async () => {
    await openDetail(leader, task.id, task.name);
    await act(leader, "標記完成", "任務已標記完成");
    expect(await status()).toBe("completed");
  });
});
