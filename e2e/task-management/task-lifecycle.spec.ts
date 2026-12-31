/**
 * The life of a task from its overview, in a real browser against the real
 * backend (task-lifecycle tasks 9.4): what a round and the official run still
 * need, sending the task back to draft, retrying the agreement and completing
 * the task. Rounds are published and closed for real. What nobody can do yet
 * is written by shared/task_db.py: submitting and excluding work, and the end
 * of a round with its made-up IAA values. Waits are web-first assertions;
 * there is no fixed sleep.
 */
import type { Locator, Page } from "@playwright/test";

import { taskWithOutputs } from "../shared/agreement-thresholds.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import {
  currentStep,
  header,
  metrics,
  expectLinkToProgress,
  nextStep,
  openDetail,
  overview,
} from "../shared/task-detail-page.ts";
import {
  DESKTOP,
  PHONE,
  boxOf,
  expectNoSideScroll,
  member,
  toast,
} from "../shared/task-list-page.ts";
import { SINGLE_OUTPUT, type TaskPayload } from "../shared/task-settings.ts";
import type { TestTask } from "../shared/tasks.ts";
import { endRound } from "../shared/round-end.ts";
import {
  closeCycle,
  createReadyTask,
  excludeWork,
  setRoundIaa,
  publishRound,
  readOverview,
  startOfficialRun,
  submitWork,
  type RoundIaa,
} from "../shared/trial-rounds.ts";

const REASON = "測試用的退回原因";
const TRIAL_REASON = "本回合的標註、必要審核、必要仲裁與例外處置全部完成後才能新增下一回合";

/** Four output types: three with a threshold, 序列標註 without one. */
const FOUR_OUTPUTS: TaskPayload = (() => {
  const rest = taskWithOutputs("entity_recognition", "relation_identification", "sequence_tagging");
  const outputs = [SINGLE_OUTPUT, rest].flatMap(({ config }) =>
    Array.isArray(config.outputs) ? (config.outputs as unknown[]) : [],
  );
  return {
    ...rest,
    categories: ["classification", "sequence"],
    outputTypes: ["single_label", ...rest.outputTypes],
    config: { ...rest.config, outputs },
  };
})();

/** A project leader on `viewport` with a task whose R1, 10 of 100 records, is under way. */
async function runningRound(
  page: Page,
  { viewport = DESKTOP, payload }: { viewport?: typeof DESKTOP; payload?: TaskPayload } = {},
): Promise<TestTask> {
  await page.setViewportSize(viewport);
  await signIn(page, member("任務狀態旅程"));
  const task = await createReadyTask(page, 10, payload);
  await publishRound(page, task.id);
  return task;
}

/** The same after R1 ended with `iaa`, waiting for the confirmation, on its overview. */
async function waitingTask(
  page: Page,
  iaa: RoundIaa | Readonly<Record<string, number>> = "uncomputable",
  options: Parameters<typeof runningRound>[1] = {},
): Promise<TestTask> {
  const task = await runningRound(page, options);
  await endRound(page, task.id);
  // The answers are all 「無法判定」, so without another result that is what the round comes to.
  if (iaa !== "uncomputable") setRoundIaa(task.id, iaa);
  await openDetail(page, task.id, task.name);
  return task;
}

/** A button of the next-step card. */
function action(page: Page, name: string): Locator {
  return nextStep(page).getByRole("button", { name, exact: true });
}

/** The question before the task goes back to draft. */
function question(page: Page): Locator {
  return page.getByRole("dialog", { name: "退回草稿？" });
}

/** The reason field of {@link question}. */
function reasonField(page: Page): Locator {
  return question(page).getByRole("textbox", { name: "退回原因（選填）" });
}

/** Opens {@link question} and waits for focus on the reason. */
async function askToSendBack(page: Page): Promise<void> {
  await action(page, "退回草稿").click();
  await expect(reasonField(page)).toBeFocused();
}

/** Confirms {@link question}. */
async function confirmSendBack(page: Page): Promise<void> {
  await question(page).getByRole("button", { name: "退回草稿", exact: true }).click();
}

/** Waits for the notice `text` and for focus on the card's title, as after every success. */
async function expectDone(page: Page, text: string): Promise<void> {
  await expect(toast(page).filter({ hasText: text })).toHaveCount(1);
  await expect(nextStep(page).getByRole("heading", { level: 3 })).toBeFocused();
}

/** The rows over each cycle of the round table. */
function separators(page: Page): Locator {
  return page.getByTestId("trial-cycle-separator");
}

/** The results of the rounds, top to bottom. */
function results(page: Page): Locator {
  return page.getByTestId("trial-round-result");
}

/** Counts, from now on, the writes `page` sends to `endpoint` of a task. */
function countWrites(page: Page, endpoint: string): () => number {
  let sent = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith(`/${endpoint}`)) sent += 1;
  });
  return () => sent;
}

test("主要旅程: R1, retry, back to draft, a new R1, the official run and completing the task", async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("任務狀態旅程"));
  const task = await createReadyTask(page, 10);
  await openDetail(page, task.id, task.name);
  const closures = countWrites(page, "task-cycle-closures");
  const retries = countWrites(page, "task-iaa-retries");

  await action(page, "新增試標回合 R1").click();
  await expectDone(page, "已建立試標回合");
  await endRound(page, task.id);
  setRoundIaa(task.id, "failed");
  await page.reload();
  await expect(results(page)).toHaveText(["計算失敗"]);

  await action(page, "重試計算").click();
  await expect(action(page, "重試計算")).toHaveCount(0);
  await expect(nextStep(page).getByRole("heading", { level: 3 })).toBeFocused();
  // The computation runs apart from the retry and the page does not follow it by itself.
  await expect
    .poll(async () => (await readOverview(page, task.id)).rounds[0]?.iaaStatus)
    .toBe("uncomputable");
  await page.reload();
  await expect(results(page)).toHaveText(["無法判定"]);
  expect(retries()).toBe(1);

  await askToSendBack(page);
  await reasonField(page).fill(REASON);
  await confirmSendBack(page);
  await expect(question(page)).toHaveCount(0);
  await expectDone(page, "任務已退回草稿");
  await expect(header(page).getByText("草稿", { exact: true })).toBeVisible();
  await expect(page.getByTestId("overview-decision")).toContainText("尚未建立試標回合");

  await action(page, "新增試標回合 R1").click();
  await expectDone(page, "已建立試標回合");
  await expect(header(page).getByText("試標階段 · 第 1 回合", { exact: true })).toBeVisible();
  await endRound(page, task.id);
  await page.reload();
  await action(page, "開始正式標記").click();
  await expectDone(page, "已啟動正式標記");
  await expect(action(page, "標記完成")).toBeDisabled();

  excludeWork(task.id);
  await page.reload();
  await expect(nextStep(page).getByTestId("condition-status")).toHaveText(
    Array.from({ length: 5 }, () => "已滿足"),
  );
  await action(page, "標記完成").dblclick();
  await expectDone(page, "任務已標記完成");
  await expect(currentStep(page)).toHaveText("已完成");
  await expect(page.getByTestId("overview-decision")).toContainText("正式標記已完成，共 90 筆");
  await expect(separators(page)).toHaveText([`第 1 輪試標（已退回：${REASON}）`, "第 2 輪試標"]);
  expect(closures()).toBe(2);
  expect((await readOverview(page, task.id)).status).toBe("completed");
  const shown = `${page.url()}${await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))}`;
  expect(shown).not.toContain(REASON);
});

test.describe("while a round is under way", () => {
  test("[03-03-S190] 試標中那顆按鈕停用且寫出原因, with what is left in five rows", async ({
    page,
  }) => {
    const task = await runningRound(page);
    await openDetail(page, task.id, task.name);
    const button = action(page, "新增試標回合 R2");

    await expect(button).toBeVisible();
    await expect(button).toBeDisabled();
    await expect(nextStep(page).getByText(TRIAL_REASON, { exact: true })).toBeVisible();
    await expect(button).toHaveAccessibleDescription(new RegExp(`^${TRIAL_REASON}`));
    await expect(nextStep(page).getByRole("listitem")).toHaveText([
      "已滿足 沒有未指派的作業",
      "未滿足 標註全部送出 尚有 20 筆標註未送出",
      "未滿足 審核單位全部定稿 尚無審核資料，所有審核單位須定稿後才能完成本回合",
      "未滿足 爭議都已仲裁 尚無審核資料，爭議須仲裁完畢後才能完成本回合 前往標記進度",
      "已滿足 最終例外池已處置",
    ]);
    await expectLinkToProgress(page, task.id, "爭議都已仲裁");
  });

  test("[03-03-S191] 點停用的按鈕不會建立回合", async ({ page }) => {
    const task = await runningRound(page);
    await openDetail(page, task.id, task.name);
    const sent = countWrites(page, "task-publications");

    await action(page, "新增試標回合 R2").click({ force: true });

    await expect(page.getByRole("dialog")).toHaveCount(0);
    const { status, rounds } = await readOverview(page, task.id);
    expect({ status, rounds: rounds.length }).toEqual({ status: "dry_run_in_progress", rounds: 1 });
    expect(sent()).toBe(0);
  });

  test("[03-03-S198] 還有待審就維持試標中: one submission waits for review, everything else is excluded", async ({
    page,
  }) => {
    const task = await runningRound(page);
    submitWork(task.id, 1);
    excludeWork(task.id);

    await openDetail(page, task.id, task.name);

    await expect(header(page).getByText("試標階段 · 第 1 回合", { exact: true })).toBeVisible();
    await expect(nextStep(page).getByRole("listitem")).toHaveText([
      "已滿足 沒有未指派的作業",
      "已滿足 標註全部送出",
      "未滿足 審核單位全部定稿 尚有 1 個審核單位未定稿",
      "已滿足 爭議都已仲裁",
      "已滿足 最終例外池已處置",
    ]);
    expect((await readOverview(page, task.id)).status).toBe("dry_run_in_progress");
  });
});

test.describe("while the task waits for the IAA confirmation", () => {
  test("[03-03-S62] 提醒不會讓按鈕停用: the official run starts below the target", async ({
    page,
  }) => {
    const task = await waitingTask(page, { single_label: 0.62 });
    const reminder = nextStep(page).getByRole("listitem").last();

    await expect(reminder).toHaveText(
      "提醒 IAA 未達目標 IAA 0.62，低於目標 0.80；只是提醒，不阻擋任何動作",
    );
    await action(page, "開始正式標記").click();

    await expectDone(page, "已啟動正式標記");
    expect((await readOverview(page, task.id)).status).toBe("official_run_in_progress");
  });

  test("[03-03-S192] 等待確認時兩顆並列", async ({ page }) => {
    await waitingTask(page);

    const [start, add] = [action(page, "開始正式標記"), action(page, "新增試標回合 R2")];

    await expect(start).toBeEnabled();
    await expect(add).toBeEnabled();
    expect((await boxOf(start)).y).toBe((await boxOf(add)).y);
  });

  test("[03-03-S235] 等待 IAA 確認有退回草稿的入口", async ({ page }) => {
    await waitingTask(page);

    await expect(nextStep(page).getByRole("button")).toHaveText([
      "開始正式標記",
      "新增試標回合 R2",
      "退回草稿",
    ]);
    await expect(action(page, "退回草稿")).toBeEnabled();
    await expect(action(page, "退回草稿")).toHaveAttribute("data-variant", "outline");
  });

  test("[03-03-S315] 計算中兩顆都停用", async ({ page }) => {
    await waitingTask(page, "pending");

    for (const name of ["開始正式標記", "新增試標回合 R2"]) {
      await expect(action(page, name)).toBeDisabled();
      await expect(action(page, name)).toHaveAccessibleDescription(/IAA 計算中，完成後才能繼續/);
    }
    await expect(nextStep(page).getByRole("listitem").first()).toHaveText(
      "未滿足 IAA 計算完成 IAA 計算中，完成後才能繼續",
    );
    await expect(action(page, "重試計算")).toHaveCount(0);
  });

  test("[03-03-S321] 算完之後未達標不停用", async ({ page }) => {
    await waitingTask(page, { single_label: 0.62 });

    await expect(results(page)).toHaveText(["未通過"]);
    await expect(action(page, "開始正式標記")).toBeEnabled();
    await expect(action(page, "新增試標回合 R2")).toBeEnabled();
    await expect(
      nextStep(page).locator("li[data-status='reminder']").getByTestId("condition-label"),
    ).toHaveText(["IAA 未達目標"]);
    await expect(nextStep(page).locator("li[data-status='unmet']")).toHaveCount(0);
  });

  test("[03-03-S370] 好幾種輸出類型有一種低於門檻", async ({ page }) => {
    await waitingTask(
      page,
      { single_label: 0.84, entity_recognition: 0.71, sequence_tagging: 0.66 },
      { payload: FOUR_OUTPUTS },
    );

    await expect(metrics(page).nth(1)).toHaveText("最新 IAA1/3 達標");
    await expect(page.getByTestId("trial-round-row")).toHaveCount(1);
    await expect(
      page.getByTestId("trial-round-row").locator("td").nth(3).getByTestId("round-output-line"),
    ).toHaveText(["單一標籤 0.84", "實體辨識 0.71", "關係識別 無法計算", "序列標註 0.66"]);
    await expect(results(page)).toHaveText(["未通過"]);
    await expect(page.getByTestId("overview-decision")).toContainText("R1 未達標");
    await expect(nextStep(page).locator("li[data-status='reminder']")).toHaveText([
      "提醒 IAA 未達目標 實體辨識：IAA 0.71，低於目標 0.80；只是提醒，不阻擋任何動作",
    ]);
  });
});

test.describe("sending the task back to draft", () => {
  test("[03-03-S237] 退回草稿要先確認", async ({ page }) => {
    const task = await waitingTask(page);
    const sent = countWrites(page, "task-cycle-closures");

    await askToSendBack(page);

    await expect(question(page)).toContainText("這會關閉目前這一輪試標並把任務退回草稿。");
    await expect(question(page)).toContainText("都不會被刪除或改寫");
    await question(page).getByRole("button", { name: "取消", exact: true }).click();
    await expect(question(page)).toHaveCount(0);
    await expect(action(page, "退回草稿")).toBeFocused();
    expect(sent()).toBe(0);
    expect((await readOverview(page, task.id)).status).toBe("waiting_iaa_confirmation");
  });

  test("[03-03-S238] 退回的理由是選填", async ({ page }) => {
    const task = await waitingTask(page);
    await askToSendBack(page);
    await expect(reasonField(page)).toHaveValue("");
    await expect(
      question(page).getByRole("button", { name: "退回草稿", exact: true }),
    ).toBeEnabled();

    await confirmSendBack(page);

    await expectDone(page, "任務已退回草稿");
    const { status, cycles } = await readOverview(page, task.id);
    expect(status).toBe("draft");
    expect(cycles).toMatchObject([{ closeReason: "returned_to_draft", rejectionReason: "" }]);
  });

  test("[03-03-S239] 退回草稿的入口不被那兩顆的條件停用, computing or failed", async ({ page }) => {
    const task = await runningRound(page);
    await endRound(page, task.id);
    for (const iaa of ["pending", "failed"] as const) {
      setRoundIaa(task.id, iaa);
      await openDetail(page, task.id, task.name);

      await expect(action(page, "開始正式標記")).toBeDisabled();
      await expect(action(page, "退回草稿")).toBeEnabled();
    }
    await askToSendBack(page);
    await confirmSendBack(page);
    await expectDone(page, "任務已退回草稿");
  });

  test("[03-03-S240] 剛退回還沒發新回合", async ({ page }) => {
    await waitingTask(page);
    await askToSendBack(page);
    await reasonField(page).fill(REASON);

    await confirmSendBack(page);

    await expectDone(page, "任務已退回草稿");
    await expect(page.getByTestId("trial-round-row")).toHaveCount(1);
    await expect(separators(page)).toHaveCount(0);
    await expect(overview(page)).not.toContainText(REASON);
    await expect(metrics(page)).toHaveText([
      "目前回合—",
      "最新 IAA—",
      "已用試標0 / 100",
      "正式標記池100",
    ]);
  });

  test("[03-03-S241] 已關閉的輪次留在回合表上, with its reason or as sent back alone", async ({
    page,
  }) => {
    const task = await runningRound(page);
    await endRound(page, task.id);
    await closeCycle(page, task.id, REASON);
    await publishRound(page, task.id);
    await endRound(page, task.id);
    await closeCycle(page, task.id);
    await publishRound(page, task.id);

    await openDetail(page, task.id, task.name);

    await expect(separators(page)).toHaveText([
      `第 1 輪試標（已退回：${REASON}）`,
      "第 2 輪試標（已退回）",
      "第 3 輪試標（進行中）",
    ]);
    await expect(page.getByTestId("trial-round-row").locator("td:first-child")).toHaveText([
      "R1",
      "R1",
      "R1",
    ]);
  });

  test("[03-03-S373] 退回原因超過 500 字時退不回去", async ({ page }) => {
    const task = await waitingTask(page);
    const sent = countWrites(page, "task-cycle-closures");
    const long = "長".repeat(501);
    await askToSendBack(page);
    await reasonField(page).fill(long);

    await confirmSendBack(page);

    await expect(question(page).getByTestId("back-to-draft-reason-error")).toHaveText(
      "最多 500 字，目前 501 字，請刪減後再退回。",
    );
    await expect(reasonField(page)).toBeFocused();
    await expect(reasonField(page)).toHaveValue(long);
    expect(sent()).toBe(0);
    expect((await readOverview(page, task.id)).status).toBe("waiting_iaa_confirmation");
  });

  test("390 寬退回與長原因: the reason wraps in the table's own box and nothing scrolls sideways", async ({
    page,
  }) => {
    const task = await waitingTask(page, "uncomputable", { viewport: PHONE });
    const long = `https://example.com/${"made-up-path-".repeat(20)}`;
    await askToSendBack(page);
    await reasonField(page).fill(long);
    await expectNoSideScroll(page);
    await confirmSendBack(page);
    await expectDone(page, "任務已退回草稿");
    await publishRound(page, task.id);
    await page.reload();

    const text = separators(page).first().locator("span");
    await expect(text).toContainText(long);
    await expectNoSideScroll(page);
    const box = overview(page)
      .locator("[data-slot='data-table']")
      .filter({ has: page.getByTestId("trial-round-table") });
    expect((await boxOf(text)).width).toBeLessThanOrEqual((await boxOf(box)).width);
  });
});

test.describe("completing the task", () => {
  /** A task in its official run with nothing left to do, on its overview. */
  async function finishedRun(page: Page): Promise<TestTask> {
    const task = await runningRound(page);
    await endRound(page, task.id);
    await startOfficialRun(page, task.id);
    excludeWork(task.id);
    await openDetail(page, task.id, task.name);
    return task;
  }

  test("[03-03-S194] 已完成不顯示執行按鈕", async ({ page }) => {
    await finishedRun(page);
    await action(page, "標記完成").click();
    await expectDone(page, "任務已標記完成");

    await expect(nextStep(page)).toHaveText("任務已完成，無待執行動作");
    await expect(nextStep(page).getByRole("button")).toHaveCount(0);
  });

  test("英文走一次標記完成", async ({ page }) => {
    const task = await finishedRun(page);
    await page.getByRole("banner").getByTestId("lang-toggle").click();
    await expect(nextStep(page).getByRole("listitem")).toHaveText([
      "Met All annotations submitted",
      "Met All review units finalized",
      "Met All disputes arbitrated",
      "Met Final exception pool handled",
      "Met Quality metrics ready",
    ]);

    await action(page, "Mark complete").click();

    await expectDone(page, "Task marked as completed");
    await expect(nextStep(page)).toHaveText("Task completed; no pending action");
    expect((await readOverview(page, task.id)).status).toBe("completed");
  });
});
