/**
 * The totals of a real dataset in the task overview (dataset-import tasks 9.2;
 * spec dataset-item-source 「總筆數是綁定版本的真實筆數」, 03-03-S18, S56 and S68).
 * Each task is created through the real `createTask` request that carries its
 * dataset, so the total is what the platform counted in the file, never a
 * declared number. The records are made up.
 */
import type { Page } from "@playwright/test";

import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { metrics, nextStep, openDetail, overview } from "../shared/task-detail-page.ts";
import { DESKTOP, member } from "../shared/task-list-page.ts";
import {
  OUTPUT_COLUMN,
  SINGLE_OUTPUT,
  createConfiguredTask,
  createDatasetTask,
} from "../shared/task-settings.ts";
import { addTeam, finishRound, publishRound } from "../shared/trial-rounds.ts";
import type { TestTask } from "../shared/tasks.ts";

test.describe.configure({ timeout: 120_000 });

/** A hundred records with the columns of the shared single-output task. */
const RECORDS = Array.from({ length: 100 }, (_, index) => ({
  message: `第 ${String(index + 1)} 則範例訊息`,
  channel: "chat",
  [OUTPUT_COLUMN]: null,
}));

/** The four numbers of the overview's metric row. */
async function metricValues(page: Page): Promise<string[]> {
  await expect(metrics(page)).toHaveCount(4);
  return metrics(page).evaluateAll((all) =>
    all.map((each) => each.querySelector("strong")?.textContent ?? ""),
  );
}

/** A project leader on a desktop with a 100-record draft that samples `samplingValue` a round. */
async function leaderWithDataset(page: Page, samplingValue: number): Promise<TestTask> {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("資料集總筆數旅程"));
  const task = await createDatasetTask(page, { ...SINGLE_OUTPUT, samplingValue }, RECORDS);
  await addTeam(page, task.id);
  return task;
}

test("[03-03-S56] 草稿任務的概覽: the dataset's own total, no round yet, and a form without a dataset shows a dash", async ({
  page,
}) => {
  const task = await leaderWithDataset(page, 20);
  await openDetail(page, task.id, task.name);

  expect(await metricValues(page)).toEqual(["—", "—", "0 / 100", "100"]);
  await expect(page.getByTestId("overview-split-summary")).toHaveText("總筆數 100 筆");
  await expect(page.getByTestId("sample-pool-legend-item")).toHaveText(["總筆數 100 筆"]);
  await expect(page.getByTestId("sample-pool-segment")).toHaveCount(1);
  await expect(overview(page).getByRole("table")).toHaveCount(0);

  const oldForm = await createConfiguredTask(page, SINGLE_OUTPUT);
  await openDetail(page, oldForm.id, oldForm.name);

  expect(await metricValues(page)).toEqual(["—", "—", "—", "—"]);
  await expect(page.getByTestId("overview-split-summary")).toHaveText("總筆數 —");
});

test("[03-03-S18] 已用試標顯示成分數: R1 of 20 records out of the dataset's 100", async ({
  page,
}) => {
  const task = await leaderWithDataset(page, 20);
  await publishRound(page, task.id);

  await openDetail(page, task.id, task.name);

  expect(await metricValues(page)).toEqual(["R1", "—", "20 / 100", "80"]);
});

test("[03-03-S68] 樣本池顯示三段摘要: R1 and R2 of 10 records each, then what is left for the official run", async ({
  page,
}) => {
  const task = await leaderWithDataset(page, 10);
  await publishRound(page, task.id);
  finishRound(task.id);
  await publishRound(page, task.id);

  await openDetail(page, task.id, task.name);

  await expect(page.getByTestId("overview-split-summary")).toHaveText(
    "總筆數 100 筆 · 已用試標 20 筆 · 可進正式 80 筆",
  );
  await expect(page.getByTestId("sample-pool-legend-item")).toHaveText([
    "R1 10 筆",
    "R2 10 筆",
    "正式 80 筆",
  ]);
  await expect(nextStep(page)).toBeVisible();
});
