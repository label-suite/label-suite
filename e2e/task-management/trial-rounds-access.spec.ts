/**
 * Who sees and does what with trial rounds, in a real browser against the real
 * backend (trial-rounds tasks 10.10; Hard Rule 6). The revision notes carry a
 * made-up canary, which must be nowhere a reviewer or an annotator can reach:
 * no page, no address, no browser storage and no answer of the API. Waits are
 * web-first assertions or expect.poll; there is no fixed sleep.
 */
import { randomUUID } from "node:crypto";

import type { BrowserContext, Page } from "@playwright/test";

import type { TestAccount } from "../shared/accounts.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn, signedInDevice } from "../shared/fixtures/roles.ts";
import {
  DENIED_NOTICE,
  NOT_FOUND_TITLE,
  REVIEWER_TABS,
  detailHref,
  nextStep,
  openDetail,
  overview,
  panelOf,
  selectTab,
} from "../shared/task-detail-page.ts";
import { DESKTOP, LIST_PATH, listUrl, member, openList, toast } from "../shared/task-list-page.ts";
import { SECTIONS, apiOrigin, chooseSection, csrfOf } from "../shared/task-settings.ts";
import { setTaskMember, type TestTask } from "../shared/tasks.ts";
import {
  createReadyTask,
  finishRound,
  publishRound,
  readOverview,
} from "../shared/trial-rounds.ts";

/** Built from pieces, so no source file holds it whole. */
const CANARY = ["CANARY", "note", "1146"].join("-");

/** A task waiting after R2, whose revision notes carry the canary; `page` is its project leader's. */
async function taskWithNotes(page: Page): Promise<TestTask> {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("試標隔離負責人"));
  const task = await createReadyTask(page, 10);
  await publishRound(page, task.id);
  finishRound(task.id);
  await publishRound(page, task.id, CANARY);
  finishRound(task.id);
  return task;
}

/** Everything `page`'s person can read of the page now: its document, address and storage. */
async function reachable(page: Page): Promise<string> {
  const storage = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
  return `${await page.content()}${page.url()}${storage}`;
}

/** Collects the body of every JSON answer the API gives `context` from now on. */
function recordAnswers(context: BrowserContext): Promise<string>[] {
  const bodies: Promise<string>[] = [];
  context.on("response", (response) => {
    if (new URL(response.url()).pathname.startsWith("/api/v1/")) {
      bodies.push(response.text().catch(() => ""));
    }
  });
  return bodies;
}

/** The status and code of both endpoints, called directly as `page`'s person. */
async function callBoth(page: Page, taskId: string): Promise<[number, string][]> {
  const base = `${await apiOrigin(page)}/api/v1/tasks/${taskId}`;
  const { request } = page.context();
  const answers = [
    await request.get(`${base}/task-overview`),
    await request.post(`${base}/task-publications`, {
      headers: { "X-CSRF-Token": await csrfOf(page), "Idempotency-Key": randomUUID() },
      data: { kind: "official_run", latestRoundNo: 2, revisionNotes: null },
    }),
  ];
  return Promise.all(
    answers.map(async (answer): Promise<[number, string]> => {
      const { code } = (await answer.json()) as { code: string };
      return [answer.status(), code];
    }),
  );
}

test("審核員: a read-only card without conditions, and no trace of the revision notes on any page", async ({
  page,
  browser,
}) => {
  const task = await taskWithNotes(page);
  const reviewer = member("試標隔離審核員");
  setTaskMember(task.id, reviewer, { role: "reviewer", status: "active" });
  // Also an annotator: the overview shows such a person no more than any reviewer.
  setTaskMember(task.id, reviewer, { role: "annotator", status: "active", keepOtherRoles: true });
  const { context, page: other } = await signedInDevice(browser, reviewer, { viewport: DESKTOP });
  const answers = recordAnswers(context);

  await openDetail(other, task.id, task.name);

  const card = nextStep(other);
  await expect(card.getByRole("button")).toHaveText([
    "開始正式標記（唯讀）",
    "新增試標回合 R3（唯讀）",
    "退回草稿（唯讀）",
  ]);
  for (const button of await card.getByRole("button").all()) await expect(button).toBeDisabled();
  await expect(card.getByText("只有專案負責人能操作")).toBeVisible();
  await expect(card.getByRole("list")).toHaveCount(0);
  await expect(other.getByTestId("trial-round-row")).toHaveCount(2);

  for (const name of REVIEWER_TABS) {
    await selectTab(other, name);
    await expect(panelOf(other, name)).toBeVisible();
    expect(await reachable(other)).not.toContain(CANARY);
  }
  await selectTab(other, "設定");
  for (const section of SECTIONS) {
    await chooseSection(other, section);
    expect(await reachable(other)).not.toContain(CANARY);
  }
  await openList(other);
  expect(await reachable(other)).not.toContain(CANARY);
  expect((await Promise.all(answers)).join("")).not.toContain(CANARY);
  expect(await readOverview(other, task.id)).toMatchObject({ publications: null });
  expect((await callBoth(other, task.id))[1]).toEqual([403, "PERMISSION_DENIED"]);
  await context.close();
});

test("標記員: sent back to the task list, refused by both endpoints, and nothing of the notes in reach", async ({
  page,
  browser,
}) => {
  const task = await taskWithNotes(page);
  const annotator: TestAccount = member("試標隔離標記員");
  setTaskMember(task.id, annotator, { role: "annotator", status: "active" });
  const { context, page: other } = await signedInDevice(browser, annotator, { viewport: DESKTOP });
  const answers = recordAnswers(context);

  await other.goto(detailHref(task.id));

  await expect(toast(other).filter({ hasText: DENIED_NOTICE })).toHaveCount(1);
  await expect(other).toHaveURL(listUrl());
  await expect(overview(other)).toHaveCount(0);
  for (const path of [LIST_PATH, "/dashboard/dashboard"]) {
    await other.goto(path);
    await expect(other.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await reachable(other)).not.toContain(CANARY);
  }
  expect((await Promise.all(answers)).join("")).not.toContain(CANARY);
  expect(await callBoth(other, task.id)).toEqual([
    [403, "PERMISSION_DENIED"],
    [403, "PERMISSION_DENIED"],
  ]);
  await context.close();
});

test("沒有角色的人: the not-found screen, and the same 404 from both endpoints", async ({
  page,
  browser,
}) => {
  const task = await taskWithNotes(page);
  const { context, page: other } = await signedInDevice(browser, member("路過的人"), {
    viewport: DESKTOP,
  });

  await other.goto(detailHref(task.id));

  await expect(other.getByRole("heading", { level: 2, name: NOT_FOUND_TITLE })).toBeVisible();
  expect(await reachable(other)).not.toContain(CANARY);
  expect(await callBoth(other, task.id)).toEqual([
    [404, "NOT_FOUND"],
    [404, "NOT_FOUND"],
  ]);
  expect(await readOverview(page, task.id)).toMatchObject({
    status: "waiting_iaa_confirmation",
    currentRoundNo: 2,
  });
  await context.close();
});
