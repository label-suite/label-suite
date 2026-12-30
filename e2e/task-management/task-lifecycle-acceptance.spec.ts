/**
 * Moving a task on when something goes wrong on the way, in a real browser
 * against the real backend (#1147 acceptance; spec task-lifecycle 「動作途中失去
 * 權限，還讀得到任務」「動作途中失去權限，已讀不到任務」「回應弄丟後再按一次」
 * 「別人剛改過任務」「取消退回」; spec task-publication 「發布時失去權限」). The unit
 * tests check the same rules against a mocked API; here the backend really acts, so a
 * lost answer must not act twice.
 * Waits are web-first assertions; there is no fixed sleep.
 */
import type { Locator, Page } from "@playwright/test";

import { taskWithOutputs } from "../shared/agreement-thresholds.ts";
import type { TestAccount } from "../shared/accounts.ts";
import { errorEnvelope } from "../shared/api-stubs.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import {
  DENIED_TITLE,
  NOT_FOUND_TITLE,
  countTaskReads,
  header,
  markDocument,
  nextStep,
  openDetail,
  sameDocument,
} from "../shared/task-detail-page.ts";
import { DESKTOP, mainNav, member, toast } from "../shared/task-list-page.ts";
import { setTaskMember, type TestTask } from "../shared/tasks.ts";
import { endRound } from "../shared/round-end.ts";
import {
  closeCycle,
  createReadyTask,
  excludeWork,
  setRoundIaa,
  publishRound,
  readOverview,
  startOfficialRun,
  type RoundIaa,
} from "../shared/trial-rounds.ts";

const REASON = "測試用的退回原因";
const READ_ONLY = "只有專案負責人能操作";

let leader: TestAccount;

test.beforeEach(async ({ page }) => {
  leader = member("任務狀態途中旅程");
  await page.setViewportSize(DESKTOP);
  await signIn(page, leader);
});

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});

/** A task that waits for the IAA confirmation after an R1 that ended with `iaa`, on its overview. */
async function waitingTask(page: Page, iaa: RoundIaa = "failed"): Promise<TestTask> {
  const task = await createReadyTask(page, 10);
  await publishRound(page, task.id);
  await endRound(page, task.id);
  setRoundIaa(task.id, iaa);
  await openDetail(page, task.id, task.name);
  return task;
}

/** A task in its official run with nothing left to do, on its overview. */
async function finishedRun(page: Page): Promise<TestTask> {
  const task = await createReadyTask(page, 10);
  await publishRound(page, task.id);
  await endRound(page, task.id);
  await startOfficialRun(page, task.id);
  excludeWork(task.id);
  await openDetail(page, task.id, task.name);
  return task;
}

function action(page: Page, name: string): Locator {
  return nextStep(page).getByRole("button", { name, exact: true });
}

function question(page: Page): Locator {
  return page.getByRole("dialog", { name: "退回草稿？" });
}

function reasonField(page: Page): Locator {
  return question(page).getByRole("textbox", { name: "退回原因（選填）" });
}

async function confirm(page: Page): Promise<void> {
  await question(page).getByRole("button", { name: "退回草稿", exact: true }).click();
}

/** Opens the question and types the reason. */
async function typeReason(page: Page): Promise<void> {
  await action(page, "退回草稿").click();
  await reasonField(page).fill(REASON);
}

/** Loses the answer of the first write to `endpoint`; the backend still gets it. Counts the writes. */
async function loseFirstAnswer(page: Page, endpoint: string): Promise<() => number> {
  let sent = 0;
  await page.route(
    (url) => url.pathname.endsWith(`/${endpoint}`),
    async (route) => {
      sent += 1;
      const response = await route.fetch();
      if (sent === 1) await route.abort("connectionreset");
      else await route.fulfill({ response });
    },
  );
  return () => sent;
}

/** Each action that needs the project leader, a publication too: the task it starts from, and pressing it to the end. */
const ACTIONS: [string, (page: Page) => Promise<TestTask>, (page: Page) => Promise<void>][] = [
  [
    "退回草稿",
    waitingTask,
    async (page) => {
      await typeReason(page);
      await confirm(page);
    },
  ],
  ["標記完成", finishedRun, (page) => action(page, "標記完成").click()],
  ["重試計算", waitingTask, (page) => action(page, "重試計算").click()],
  [
    "開始正式標記",
    (page) => waitingTask(page, "uncomputable"),
    (page) => action(page, "開始正式標記").click(),
  ],
];

for (const [name, arrange, press] of ACTIONS) {
  test(`動作途中失去權限，還讀得到任務: ${name} by someone who is only a reviewer by now`, async ({
    page,
  }) => {
    const task = await arrange(page);
    const status = await nextStep(page).getByRole("heading", { level: 3 }).innerText();
    setTaskMember(task.id, leader, { role: "reviewer", status: "active" });

    await press(page);

    await expect(nextStep(page).getByText(READ_ONLY, { exact: true })).toBeVisible();
    await expect(question(page)).toHaveCount(0);
    await expect(nextStep(page).getByRole("heading", { level: 3 })).toHaveText(status);
    await expect(
      nextStep(page)
        .getByRole("button", { name: /（唯讀）$/ })
        .first(),
    ).toBeDisabled();
    await expect(nextStep(page).getByRole("listitem")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: DENIED_TITLE })).toHaveCount(0);
    const { cycles, rounds } = await readOverview(page, task.id);
    expect(cycles).toMatchObject([{ closedAt: null }]);
    expect(rounds).toHaveLength(1);
  });
}

for (const [who, change, screen] of [
  ["an annotator only", { role: "annotator", status: "active" }, DENIED_TITLE],
  ["removed", { role: "project_leader", status: "removed" }, NOT_FOUND_TITLE],
] as const) {
  test(`動作途中失去權限，已讀不到任務: 退回草稿 by someone who is ${who} by now`, async ({
    page,
  }) => {
    const task = await waitingTask(page);
    await typeReason(page);
    setTaskMember(task.id, leader, change);

    await confirm(page);

    await expect(page.getByText(screen, { exact: true }).first()).toBeVisible();
    await expect(question(page)).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText(REASON);
  });
}

test("回應弄丟後再按一次: 退回草稿 was done, so it shows as done after one request", async ({
  page,
}) => {
  const task = await waitingTask(page, "uncomputable");
  const sent = await loseFirstAnswer(page, "task-cycle-closures");
  await typeReason(page);

  await confirm(page);

  await expect(toast(page).filter({ hasText: "任務已退回草稿" })).toHaveCount(1);
  await expect(question(page)).toHaveCount(0);
  await expect(header(page).getByText("草稿", { exact: true })).toBeVisible();
  expect(sent()).toBe(1);
  const { cycles } = await readOverview(page, task.id);
  expect(cycles).toMatchObject([{ closeReason: "returned_to_draft", rejectionReason: REASON }]);
});

test("回應弄丟後再按一次: 標記完成 shows as done, and 重試計算 shows the new state without a notice", async ({
  page,
}) => {
  await finishedRun(page);
  const closures = await loseFirstAnswer(page, "task-cycle-closures");
  await action(page, "標記完成").click();
  await expect(toast(page).filter({ hasText: "任務已標記完成" })).toHaveCount(1);
  expect(closures()).toBe(1);

  await waitingTask(page);
  const retries = await loseFirstAnswer(page, "task-iaa-retries");
  await action(page, "重試計算").click();
  await expect(action(page, "重試計算")).toHaveCount(0);
  await expect(page.getByTestId("trial-round-result")).toHaveText(/^(計算中|無法判定)$/);
  await expect(toast(page).filter({ hasText: "重試" })).toHaveCount(0);
  expect(retries()).toBe(1);
});

test("沒有收到結果: the request never arrived, so the reason stays and pressing again sends the task back", async ({
  page,
}) => {
  const task = await waitingTask(page);
  await typeReason(page);
  await page.route(
    (url) => url.pathname.endsWith("/task-cycle-closures"),
    (route) => route.abort("connectionrefused"),
    { times: 1 },
  );

  await confirm(page);

  await expect(toast(page)).toContainText("沒有收到退回草稿的結果。請再按一次，不會重複退回。");
  await expect(reasonField(page)).toHaveValue(REASON);
  expect((await readOverview(page, task.id)).status).toBe("waiting_iaa_confirmation");

  await confirm(page);

  await expect(question(page)).toHaveCount(0);
  expect((await readOverview(page, task.id)).status).toBe("draft");
});

test("別人剛改過任務: somebody else sent it back first, for another reason", async ({ page }) => {
  const task = await waitingTask(page);
  await typeReason(page);
  await closeCycle(page, task.id, "另一位負責人的原因");

  await confirm(page);

  await expect(
    toast(page).filter({
      hasText: "任務剛剛有變動，這次沒有退回草稿。畫面已更新，請確認後再試一次。",
    }),
  ).toHaveCount(1);
  await expect(question(page)).toHaveCount(0);
  await expect(action(page, "新增試標回合 R1")).toBeVisible();
  expect((await readOverview(page, task.id)).cycles).toMatchObject([
    { rejectionReason: "另一位負責人的原因" },
  ]);
});

test("a 401 while the session is alive keeps the question and its reason", async ({ page }) => {
  const task = await waitingTask(page);
  await typeReason(page);
  await page.route(
    (url) => url.pathname.endsWith("/task-cycle-closures"),
    (route) =>
      route.fulfill({
        status: 401,
        contentType: "application/json",
        body: errorEnvelope("AUTH_REQUIRED"),
      }),
  );

  await confirm(page);

  await expect(toast(page)).toContainText("沒有收到退回草稿的結果。");
  await expect(reasonField(page)).toHaveValue(REASON);
  await page.unrouteAll({ behavior: "wait" });
  await confirm(page);
  await expect(question(page)).toHaveCount(0);
  expect((await readOverview(page, task.id)).status).toBe("draft");
});

test("登入真的過期時: sending the task back goes to the sign-in page, and signing in shows no reason", async ({
  page,
  context,
}) => {
  const task = await waitingTask(page);
  await typeReason(page);
  await context.clearCookies();

  await confirm(page);

  await expect(page).toHaveURL(/\/account\/login/);
  await expect(page.locator("body")).not.toContainText(REASON);
  expect(page.url()).not.toContain(encodeURIComponent(REASON));
  await signIn(page, leader);
  await openDetail(page, task.id, task.name);
  await expect(question(page)).toHaveCount(0);
  expect((await readOverview(page, task.id)).status).toBe("waiting_iaa_confirmation");
});

test("登出時動作還在送出: the next person in the same tab gets neither the notice nor the project leader's page", async ({
  page,
}) => {
  const task = await waitingTask(page);
  const reviewer = member("任務狀態下一位");
  setTaskMember(task.id, reviewer, { role: "reviewer", status: "active" });
  await markDocument(page);
  let release = () => undefined as void;
  const held = new Promise<void>((resolve) => (release = resolve));
  let answered = false;
  // The backend retries at once; only its answer waits until the next person is in.
  await page.route(
    (url) => url.pathname.endsWith("/task-iaa-retries"),
    async (route) => {
      const response = await route.fetch();
      answered = true;
      await held;
      await route.fulfill({ response }).catch(() => undefined);
    },
  );
  await action(page, "重試計算").click();
  await expect.poll(() => answered).toBe(true);

  await page.getByRole("banner").getByRole("button", { name: "登出" }).click();
  const leave = page.getByRole("button", { name: "放棄變更", exact: true });
  await expect(page.getByLabel("電子郵件").or(leave)).toBeVisible();
  if (await leave.isVisible()) await leave.click();
  // Typed here instead of with signIn, which loads the document again and with it a new cache.
  await page.getByLabel("電子郵件").fill(reviewer.email);
  await page.getByLabel("密碼", { exact: true }).fill(reviewer.passphrase);
  await page.getByRole("button", { name: "登入", exact: true }).click();
  await mainNav(page).getByRole("link", { name: "任務管理" }).click();
  await page.getByRole("main").getByRole("link", { name: task.name }).first().click();
  await expect(nextStep(page).getByText(READ_ONLY, { exact: true })).toBeVisible();
  // The list's own notice of opening the task stays for as long as an assertion waits.
  await expect(toast(page)).toHaveCount(0, { timeout: 10_000 });
  const reads = countTaskReads(page, task.id);
  const late = page.waitForEvent("requestfinished", {
    predicate: (request) => request.url().endsWith("/task-iaa-retries"),
    timeout: 3000,
  });
  release();
  await late.catch(() => undefined);

  await expect(nextStep(page).getByText(READ_ONLY, { exact: true })).toBeVisible();
  await expect(nextStep(page).getByRole("listitem")).toHaveCount(0);
  await expect(toast(page)).toHaveCount(0);
  expect(reads()).toBe(0);
  expect(await sameDocument(page)).toBe(true);
});

test("切換語言時輸出類型的名稱跟著換: changed while the page is being read again after an action", async ({
  page,
}) => {
  const { name, ...payload } = taskWithOutputs("entity_recognition", "sequence_tagging");
  const task = await createReadyTask(page, 10, payload);
  await publishRound(page, task.id);
  await endRound(page, task.id);
  setRoundIaa(task.id, { entity_recognition: 0.84, sequence_tagging: 0.66 });
  await openDetail(page, task.id, task.name);
  const names = page.getByTestId("round-output-line");
  await expect(names.first(), name).toHaveText("實體辨識 0.84");
  let release = () => undefined as void;
  const held = new Promise<void>((resolve) => (release = resolve));
  let reads = 0;
  await page.route(
    (url) => url.pathname.endsWith("/task-overview"),
    async (route) => {
      reads += 1;
      if (reads === 1) await held;
      await route.continue();
    },
  );

  await action(page, "開始正式標記").click();
  await expect.poll(() => reads).toBeGreaterThan(0);
  await page.getByRole("banner").getByTestId("lang-toggle").click();
  await expect(page.getByRole("banner").getByTestId("lang-toggle")).toContainText("EN");
  release();

  await expect(names).toHaveText([
    "Entity Recognition 0.84",
    "Sequence Tagging 0.66",
    /^\S+$/,
    /^\S+$/,
  ]);
  await expect(nextStep(page).getByRole("button", { name: "Mark complete" })).toBeVisible();
  await expect(toast(page)).toHaveCount(1);
  await expect(toast(page)).not.toContainText(/[一-龥]/);
});

test("取消退回, with the keyboard alone: the order of Tab, Esc, and a click on the mask", async ({
  page,
}) => {
  const task = await waitingTask(page);
  await action(page, "退回草稿").focus();
  await page.keyboard.press("Enter");
  await expect(reasonField(page)).toBeFocused();
  await page.keyboard.type(REASON);
  const cancel = question(page).getByRole("button", { name: "取消", exact: true });
  const send = question(page).getByRole("button", { name: "退回草稿", exact: true });
  await page.keyboard.press("Tab");
  await expect(cancel).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(send).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(question(page).locator(":focus")).toHaveCount(1);

  await page.mouse.click(5, 5);
  await expect(reasonField(page)).toHaveValue(REASON);
  await page.keyboard.press("Escape");
  await expect(question(page)).toHaveCount(0);
  await expect(action(page, "退回草稿")).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(reasonField(page)).toHaveValue("");
  await expect(reasonField(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(toast(page).filter({ hasText: "任務已退回草稿" })).toHaveCount(1);
  await expect(nextStep(page).getByRole("heading", { level: 3 })).toBeFocused();
  expect((await readOverview(page, task.id)).status).toBe("draft");
});
