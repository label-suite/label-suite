/**
 * Who may move a task on, and who may read why it went back to draft, in a real
 * browser against the real backend (task-lifecycle tasks 9.5; Hard Rule 6). The
 * reason carries a made-up canary: a reviewer reads it, and it is nowhere an
 * annotator can reach, no page, address, browser storage or answer of the API.
 * Waits are web-first assertions or expect.poll; there is no fixed sleep.
 */
import type { Page } from "@playwright/test";

import { followAnswers, followed, reachable } from "../shared/answer-log.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn, signedInDevice } from "../shared/fixtures/roles.ts";
import {
  DENIED_NOTICE,
  detailHref,
  nextStep,
  openDetail,
  overview,
} from "../shared/task-detail-page.ts";
import { DESKTOP, admin, listUrl, member, openList, toast } from "../shared/task-list-page.ts";
import { apiOrigin, csrfOf } from "../shared/task-settings.ts";
import { setTaskMember, type TestTask } from "../shared/tasks.ts";
import { endRound } from "../shared/round-end.ts";
import {
  closeCycle,
  createReadyTask,
  setRoundIaa,
  publishRound,
  readOverview,
} from "../shared/trial-rounds.ts";

/** Built from pieces, so no source file holds it whole. */
const CANARY = ["CANARY", "reason"].join("-");

// The other people's browsers are closed even when the journey fails.
test.afterEach(async () => {
  for (const context of followed.splice(0)) {
    await context.unrouteAll({ behavior: "wait" });
    await context.close();
  }
});

/** A task waiting after an R1 whose computation failed; `page` is its project leader's. */
async function failedRound(page: Page): Promise<TestTask> {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("任務狀態負責人"));
  const task = await createReadyTask(page, 10);
  await publishRound(page, task.id);
  await endRound(page, task.id);
  setRoundIaa(task.id, "failed");
  return task;
}

/** The status and code of both endpoints, called directly as `page`'s person. */
async function callBoth(page: Page, taskId: string): Promise<[number, string][]> {
  const base = `${await apiOrigin(page)}/api/v1/tasks/${taskId}`;
  const headers = { "X-CSRF-Token": await csrfOf(page) };
  const { request } = page.context();
  const answers = [
    await request.post(`${base}/task-cycle-closures`, {
      headers,
      data: { kind: "returned_to_draft", cycleNo: 1, roundNo: 1, reason: "" },
    }),
    await request.post(`${base}/task-iaa-retries`, { headers, data: { cycleNo: 1, roundNo: 1 } }),
  ];
  return Promise.all(
    answers.map(async (answer): Promise<[number, string]> => {
      const { code } = (await answer.json()) as { code: string };
      return [answer.status(), code];
    }),
  );
}

test("[03-03-S318] 審核員看不到重試計算", async ({ page, browser }) => {
  const task = await failedRound(page);
  const reviewer = member("任務狀態審核員");
  setTaskMember(task.id, reviewer, { role: "reviewer", status: "active" });
  const { context, page: other } = await signedInDevice(browser, reviewer, { viewport: DESKTOP });
  followed.push(context);

  await openDetail(other, task.id, task.name);

  await expect(other.getByTestId("overview-decision")).toContainText("IAA 計算失敗");
  await expect(other.getByTestId("trial-round-result")).toHaveText("計算失敗");
  await expect(nextStep(other).getByRole("button")).toHaveText([
    "開始正式標記（唯讀）",
    "新增試標回合 R2（唯讀）",
    "退回草稿（唯讀）",
  ]);
  await expect(other.getByRole("button", { name: /重試計算/ })).toHaveCount(0);
  await openDetail(page, task.id, task.name);
  await expect(nextStep(page).getByRole("button", { name: "重試計算" })).toBeEnabled();
});

test("[03-03-S374] 退回原因給審核員看、不給標記員看", async ({ page, browser }) => {
  const task = await failedRound(page);
  await closeCycle(page, task.id, CANARY);
  await publishRound(page, task.id);
  const reviewer = member("任務狀態審核員");
  const annotator = member("任務狀態標記員");
  setTaskMember(task.id, reviewer, { role: "reviewer", status: "active" });
  setTaskMember(task.id, annotator, { role: "annotator", status: "active" });

  const reviewing = await signedInDevice(browser, reviewer, { viewport: DESKTOP });
  followed.push(reviewing.context);
  await openDetail(reviewing.page, task.id, task.name);
  await expect(reviewing.page.getByTestId("trial-cycle-separator")).toHaveText([
    `第 1 輪試標（已退回：${CANARY}）`,
    "第 2 輪試標（進行中）",
  ]);

  const { context, page: other } = await signedInDevice(browser, annotator, { viewport: DESKTOP });
  const answers = await followAnswers(context, CANARY);
  await other.goto(detailHref(task.id));
  await expect(toast(other).filter({ hasText: DENIED_NOTICE })).toHaveCount(1);
  await expect(other).toHaveURL(listUrl());
  await expect(overview(other)).toHaveCount(0);
  expect(await reachable(other)).not.toContain(CANARY);
  await answers.expectClean(`/tasks/${task.id}`, "/api/v1/tasks");
  await openList(other);
  expect(await reachable(other)).not.toContain(CANARY);
  await other.goto("/dashboard/dashboard");
  await expect(other.getByRole("heading", { level: 1 })).toBeVisible();
  expect(await reachable(other)).not.toContain(CANARY);
  await answers.expectClean("/task-role-summary");
});

test("直接呼叫兩個端點: only the project leader gets through, and the task stays as it was", async ({
  page,
  browser,
}) => {
  const task = await failedRound(page);
  const reviewer = member("任務狀態審核員");
  const annotator = member("任務狀態標記員");
  setTaskMember(task.id, reviewer, { role: "reviewer", status: "active" });
  setTaskMember(task.id, annotator, { role: "annotator", status: "active" });
  const before = await readOverview(page, task.id);
  const denied = [403, "PERMISSION_DENIED"];
  const notFound = [404, "NOT_FOUND"];
  const people = [
    { who: reviewer, answer: denied },
    { who: annotator, answer: denied },
    { who: member("路過的人"), answer: notFound },
    { who: admin("沒有角色的系統管理員"), answer: notFound },
  ];

  for (const { who, answer } of people) {
    const { context, page: other } = await signedInDevice(browser, who, { viewport: DESKTOP });
    followed.push(context);
    expect(await callBoth(other, task.id), who.name).toEqual([answer, answer]);
  }

  expect(await readOverview(page, task.id)).toEqual(before);
});
