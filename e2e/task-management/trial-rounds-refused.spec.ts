/**
 * What stops a publication and how the screen says it, in a real browser
 * against the real backend (trial-rounds tasks 10.8; design D9). A pool that
 * leaves nothing for the official run is written by shared/task_db.py, because
 * neither the settings nor publishing can produce one. Waits are web-first
 * assertions; there is no fixed sleep.
 */
import { randomUUID } from "node:crypto";

import type { Browser, Locator, Page } from "@playwright/test";

import { markDeleted, setActive } from "../shared/accounts.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn, signedInDevice } from "../shared/fixtures/roles.ts";
import { nextStep, openDetail, selectTab } from "../shared/task-detail-page.ts";
import { DESKTOP, member, toast } from "../shared/task-list-page.ts";
import {
  SINGLE_OUTPUT,
  apiOrigin,
  createConfiguredTask,
  createDatasetTask,
  csrfOf,
} from "../shared/task-settings.ts";
import { createOldDraft, journeyTag, setTaskMember, type TestTask } from "../shared/tasks.ts";
import { endRound } from "../shared/round-end.ts";
import {
  addTeam,
  createReadyTask,
  setRoundIaa,
  publishRound,
  readOverview,
  setPool,
  setSampling,
} from "../shared/trial-rounds.ts";

const POOL_EMPTY = "正式標記池剩餘 0 筆，無法開始正式標記";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("擋下發布旅程"));
});

/** A task waiting for the IAA confirmation after an R1 of 10 of 100 records. */
async function waitingTask(page: Page): Promise<TestTask> {
  const task = await createReadyTask(page, 10);
  await publishRound(page, task.id);
  await endRound(page, task.id);
  return task;
}

/** A button of the next-step card. */
function action(page: Page, name: string): Locator {
  return nextStep(page).getByRole("button", { name });
}

/** The revision notes of R2, opened from the card. */
async function openNotes(page: Page): Promise<Locator> {
  await action(page, "新增試標回合 R2").click();
  const dialog = page.getByRole("dialog", { name: "新增試標回合 R2：本輪修訂紀錄" });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Checks that the task still waits after its one round. */
async function expectStillWaiting(page: Page, task: TestTask): Promise<void> {
  expect(await readOverview(page, task.id)).toMatchObject({
    status: "waiting_iaa_confirmation",
    currentRoundNo: 1,
  });
}

test("[03-03-S211] 第二回合起要填修訂紀錄: every missing field says so, and nothing is created", async ({
  page,
}) => {
  const task = await waitingTask(page);
  await openDetail(page, task.id, task.name);
  const dialog = await openNotes(page);

  await dialog.getByRole("button", { name: "建立 R2" }).click();

  await expect(dialog.getByTestId("prior-round-findings-error")).toHaveText(
    "請填寫前一輪發現摘要。",
  );
  await expect(dialog.getByTestId("guideline-change-summary-error")).toHaveText(
    "請填寫指引異動摘要，或勾選「本輪未變更指引」並說明理由。",
  );
  await expect(dialog.getByRole("textbox", { name: /前一輪發現摘要/ })).toBeFocused();
  await expectStillWaiting(page, task);
});

test("[03-03-S213] 勾未變更仍要填理由", async ({ page }) => {
  const task = await waitingTask(page);
  await openDetail(page, task.id, task.name);
  const dialog = await openNotes(page);
  await dialog.getByRole("textbox", { name: /前一輪發現摘要/ }).fill("測試用的前一輪發現");
  await dialog.getByRole("checkbox", { name: "本輪未變更指引" }).check();

  await dialog.getByRole("button", { name: "建立 R2" }).click();

  await expect(dialog.getByTestId("no-change-reason-error")).toHaveText(
    "勾選「本輪未變更指引」時，請填寫未變更理由。",
  );
  await expect(dialog.getByTestId("prior-round-findings-error")).toHaveCount(0);
  await expectStillWaiting(page, task);
});

test("[03-03-S217] 試標不得吃光正式標記池: the button is off and says what is left", async ({
  page,
}) => {
  const task = await createReadyTask(page, 1, { datasetRecordCount: 2 });
  await publishRound(page, task.id);
  await endRound(page, task.id);

  await openDetail(page, task.id, task.name);

  await expect(action(page, "新增試標回合 R2")).toBeDisabled();
  await expect(action(page, "新增試標回合 R2")).toHaveAccessibleDescription(
    /每回合抽樣 1 筆，超過目前可用的 0 筆，至少要留 1 筆給正式標記。要再試標，請先退回草稿。$/,
  );
  await expect(action(page, "開始正式標記")).toBeEnabled();
  await expectStillWaiting(page, task);
});

test("[03-03-S218] 正式池為 0 擋下發布", async ({ page }) => {
  const task = await waitingTask(page);
  setPool(task.id, { useUp: true });

  await openDetail(page, task.id, task.name);

  await expect(action(page, "開始正式標記")).toBeDisabled();
  await expect(action(page, "開始正式標記")).toHaveAccessibleDescription(new RegExp(POOL_EMPTY));
  await expectStillWaiting(page, task);
});

test("[03-03-S219] 資料池不足與 IAA 分開講", async ({ page }) => {
  const task = await createReadyTask(page, 10);
  await publishRound(page, task.id);
  await endRound(page, task.id);
  setRoundIaa(task.id, "computed");
  setPool(task.id, { useUp: true });

  await openDetail(page, task.id, task.name);

  await expect(
    nextStep(page).locator("li[data-status='unmet']").getByTestId("condition-value").first(),
  ).toHaveText(POOL_EMPTY);
  await expect(nextStep(page)).not.toContainText(/未達標|計算中/);
  expect((await readOverview(page, task.id)).rounds[0]?.iaaStatus).toBe("computed");
});

test("[03-03-S220] 草稿就提前揭露池不足", async ({ page }) => {
  const task = await createReadyTask(page, 10);
  setPool(task.id, { samplingValue: 100 });

  await openDetail(page, task.id, task.name);

  await expect(action(page, "新增試標回合 R1")).toBeDisabled();
  await expect(action(page, "新增試標回合 R1")).toHaveAccessibleDescription(
    /依目前抽樣數，發布後正式標記池將剩 0 筆，請調降抽樣數$/,
  );
  await expect(nextStep(page).getByTestId("condition-status")).toHaveText([
    "未滿足",
    "已滿足",
    "已滿足",
    "提醒",
  ]);
});

test.describe("測試集有紀錄沒有標準答案", () => {
  /** 60 of 100 records are the test set and none of them has an answer. */
  const RECORDS = Array.from({ length: 100 }, (_, index) => ({
    message: `第 ${String(index + 1)} 則範例訊息`,
    channel: "chat",
    gold: index < 60 ? "" : "refund",
    split: index < 60 ? "test" : "train",
  }));

  /** A project leader of such a task with everyone a publication needs, on a device of their own. */
  async function leaderOf(browser: Browser, alsoAnnotates: boolean) {
    const leader = member("缺答案的負責人");
    const device = await signedInDevice(browser, leader, { viewport: DESKTOP });
    const task = await createDatasetTask(
      device.page,
      {
        ...SINGLE_OUTPUT,
        fieldRoles: { message: "input", channel: "evidence" },
        samplingValue: 10,
      },
      RECORDS,
      { answer: "gold", split: "split" },
      "CANARY-FILE.json",
    );
    await addTeam(device.page, task.id);
    if (alsoAnnotates) {
      const both = { role: "annotator", status: "active", keepOtherRoles: true } as const;
      setTaskMember(task.id, leader, both);
    }
    await openDetail(device.page, task.id, task.name);
    await action(device.page, "新增試標回合 R1").click();
    return { ...device, task };
  }

  test("告訴負責人是哪幾筆: 60 of them, the first 50 by the file's order, without its name; leaving forgets them", async ({
    browser,
  }) => {
    const { page: own, context, task } = await leaderOf(browser, false);

    const alert = nextStep(own).getByTestId("missing-answer-alert");
    await expect(alert).toContainText("測試集有 60 筆沒有標準答案，不能發布試標。");
    await expect(alert).toContainText("以下是前 50 筆。");
    await expect(alert.getByRole("listitem")).toHaveCount(1);
    await expect(alert.getByRole("listitem")).toContainText(/^第 1 個檔案第 1、2、3、.*、50 筆$/);
    await expect(alert).not.toContainText("CANARY");
    await expect(action(own, "新增試標回合 R1")).toBeFocused();
    expect((await readOverview(own, task.id)).rounds).toEqual([]);

    await selectTab(own, "設定");
    await selectTab(own, "概覽");
    await expect(nextStep(own)).toBeVisible();
    await expect(alert).toHaveCount(0);
    await context.close();
  });

  test("[03-03-S436] 只剩資料集沒滿足時仍可按發布: two answers missing, one annotator short as well, no dataset at all", async ({
    page,
    browser,
  }) => {
    const name = "新增試標回合 R1";
    const row = (of: Page) => nextStep(of).getByTestId("condition-value").first();
    const records = RECORDS.map((record, index) => ({
      ...record,
      gold: index < 58 ? "refund" : record.gold,
    }));

    const missing = await createDatasetTask(
      page,
      {
        ...SINGLE_OUTPUT,
        fieldRoles: { message: "input", channel: "evidence" },
        samplingValue: 10,
      },
      records,
      { answer: "gold", split: "split" },
    );
    await addTeam(page, missing.id);
    await openDetail(page, missing.id, missing.name);
    await expect(row(page)).toHaveText("資料集還沒有準備好，暫時不能發布");
    await action(page, name).click();
    const alert = nextStep(page).getByTestId("missing-answer-alert");
    await expect(alert).toContainText("測試集有 2 筆沒有標準答案，不能發布試標。");
    await expect(alert.getByRole("listitem")).toHaveText(["第 1 個檔案第 59、60 筆"]);
    expect(await readOverview(page, missing.id)).toMatchObject({ status: "draft", rounds: [] });

    await setSampling(page, missing.id, { samplingValue: 10, minAnnotators: 3 });
    await openDetail(page, missing.id, missing.name);
    await expect(action(page, name)).toBeDisabled();
    await expect(nextStep(page)).not.toContainText("標準答案");
    expect(await readOverview(page, missing.id)).toMatchObject({ status: "draft", rounds: [] });

    const owner = member("沒有資料集的負責人");
    const old = createOldDraft(owner, `舊草稿 ${journeyTag()}`);
    const { page: own, context } = await signedInDevice(browser, owner, { viewport: DESKTOP });
    await addTeam(own, old.id);
    await openDetail(own, old.id, old.name);
    await expect(row(own)).toHaveText("這個任務還沒有資料集");
    await action(own, name).click();
    await expect(toast(own)).toContainText("這個任務還沒有資料集");
    expect(await readOverview(own, old.id)).toMatchObject({ status: "draft", rounds: [] });
    await context.close();
  });

  test("兼任標記員的負責人只看到總數", async ({ browser }) => {
    const { page: own, context } = await leaderOf(browser, true);

    const alert = nextStep(own).getByTestId("missing-answer-alert");
    await expect(alert).toContainText("測試集有 60 筆沒有標準答案，不能發布試標。");
    await expect(alert).toContainText("你也是這個任務的標記員，所以不列出是哪幾筆。");
    await expect(alert.getByRole("listitem")).toHaveCount(0);
    await context.close();
  });
});

test("[03-03-S311] 標記員人數不足擋下發布: in the list, in the draft and while waiting, and by the backend anyway", async ({
  page,
}) => {
  const draft = await createReadyTask(page, 10);
  await setSampling(page, draft.id, { samplingValue: 10, minAnnotators: 3 });
  await openDetail(page, draft.id, draft.name);
  await expect(action(page, "新增試標回合 R1")).toBeDisabled();
  await expect(action(page, "新增試標回合 R1")).toHaveAccessibleDescription(/標記員還差 1 位$/);

  const task = await createConfiguredTask(page, { ...SINGLE_OUTPUT, samplingValue: 10 });
  const { annotators } = await addTeam(page, task.id);
  await publishRound(page, task.id);
  await endRound(page, task.id);
  const [away] = annotators;
  if (away === undefined) throw new Error("the team has no annotator");
  setTaskMember(task.id, away, { role: "annotator", status: "disabled" });
  await openDetail(page, task.id, task.name);
  for (const name of ["開始正式標記", "新增試標回合 R2"]) {
    await expect(action(page, name)).toBeDisabled();
    await expect(action(page, name)).toHaveAccessibleDescription(/標記員還差 1 位/);
  }
  const answer = await page
    .context()
    .request.post(`${await apiOrigin(page)}/api/v1/tasks/${task.id}/task-publications`, {
      headers: { "X-CSRF-Token": await csrfOf(page), "Idempotency-Key": randomUUID() },
      data: { kind: "official_run", cycleNo: 1, latestRoundNo: 1, revisionNotes: null },
    });
  expect(answer.status()).toBe(400);
  expect(await answer.json()).toMatchObject({
    code: "TASK_PUBLICATION_INVALID",
    errors: [{ code: "annotators_short" }],
  });
  await expectStillWaiting(page, task);
});

test("[03-03-S312] 審核員不足一位擋下發布", async ({ page }) => {
  const task = await createConfiguredTask(page, { ...SINGLE_OUTPUT, samplingValue: 10 });
  const { reviewer } = await addTeam(page, task.id, { arbiter: false });
  setTaskMember(task.id, reviewer, { role: "reviewer", status: "disabled" });

  await openDetail(page, task.id, task.name);

  await expect(action(page, "新增試標回合 R1")).toBeDisabled();
  await expect(action(page, "新增試標回合 R1")).toHaveAccessibleDescription(/審核員還差 1 位$/);
  expect((await readOverview(page, task.id)).rounds).toEqual([]);
});

test("[03-03-S314] 仲裁者留空不擋發布但要警示", async ({ page }) => {
  const task = await createReadyTask(page, 10, {}, { arbiter: false });
  await openDetail(page, task.id, task.name);

  await action(page, "新增試標回合 R1").click();

  const dialog = page.getByRole("alertdialog", { name: "發布試標回合 R1？" });
  await expect(dialog).toContainText(
    "這個任務沒有指定仲裁者，之後的爭議由專案負責人在「標記進度」分頁逐項裁定。",
  );
  await expect(dialog).not.toContainText("任務將無法結案");
  await expect(dialog.getByRole("button", { name: "取消" })).toBeFocused();
  expect((await readOverview(page, task.id)).rounds).toEqual([]);

  await dialog.getByRole("button", { name: "發布" }).click();

  await expect(dialog).toHaveCount(0);
  await expect(toast(page)).toContainText("已建立試標回合");
  expect((await readOverview(page, task.id)).currentRoundNo).toBe(1);
});

for (const account of ["usable", "disabled", "deleted"] as const) {
  test(`[03-03-S423] 帳號已停用的審核員不算在發布檢查裡: the plain reviewer's account is ${account}`, async ({
    page,
  }) => {
    const task = await createConfiguredTask(page, { ...SINGLE_OUTPUT, samplingValue: 10 });
    const { reviewer } = await addTeam(page, task.id);
    if (account === "disabled") setActive(reviewer.email, false);
    if (account === "deleted") markDeleted(reviewer.email);
    await openDetail(page, task.id, task.name);
    const publish = action(page, "新增試標回合 R1");

    if (account === "usable") {
      await publish.click();
      await expect
        .poll(async () => (await readOverview(page, task.id)).status)
        .toBe("dry_run_in_progress");
      return;
    }
    await expect(publish).toBeDisabled();
    await expect(publish).toHaveAccessibleDescription(/至少需 1 位未被指定為仲裁者的啟用中審核員$/);
    await expect(nextStep(page)).not.toContainText("帳號");
    expect(await readOverview(page, task.id)).toMatchObject({ status: "draft", rounds: [] });
  });
}
