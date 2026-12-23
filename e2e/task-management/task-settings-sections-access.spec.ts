/**
 * Who may edit the three sections task-members-settings builds, when, and what
 * an annotator can reach of them, in a real browser against the real backend
 * and Vite dev server (task-members-settings tasks 6.3; design D18, D19).
 * Tasks are created through the real createTask API (shared/task-settings.ts);
 * a reviewer or annotator joins with `setTaskMember`, waiting for IAA
 * confirmation is written with `setTaskStatus`, and the project leader's
 * 「編輯任務設定」 and 「管理任務成員」 cells are closed with `setTaskCell`.
 * Those cells are the whole role's, so this spec runs in the matrix-exclusive
 * project, one journey at a time (playwright.config.ts).
 *
 * The Hard Rule 6 journey plants a canary in the reviewers' guideline and a
 * reviewers' attachment, then calls the five new endpoints as an annotator
 * with the CSRF header: every answer is a 403 that carries neither the canary,
 * the task name nor an attachment's file name. A second one plants a target
 * threshold (iaa-metric-registry task 8.1) and searches what the page gets as
 * well as the four endpoints that know the thresholds. Waits are web-first
 * assertions or expect.poll.
 */
import type { APIRequestContext, Browser, Page } from "@playwright/test";

import { taskWithOutputs } from "../shared/agreement-thresholds.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn, signedInDevice } from "../shared/fixtures/roles.ts";
import { DENIED_NOTICE } from "../shared/task-detail-page.ts";
import { DESKTOP, listUrl, member, toast } from "../shared/task-list-page.ts";
import {
  NOT_DRAFT_REASON,
  NO_PERMISSION_REASON,
  REVIEWER_REASON,
  SECTIONS,
  SINGLE_OUTPUT,
  apiOrigin,
  cardButton,
  chooseSection,
  createConfiguredTask,
  csrfOf,
  dataOf,
  editButton,
  openSettings,
  pdfFile,
  readSettings,
  rowsOf,
  sectionCard,
  settingsApi,
  settingsHref,
  startEdit,
  type FilePart,
  type SectionName,
  type TaskPayload,
} from "../shared/task-settings.ts";
import { setTaskCell, setTaskMember, setTaskStatus, type TestTask } from "../shared/tasks.ts";

/** Planted in the reviewers' guideline: no annotator-reachable answer may carry it. */
const CANARY = "GOLD-CANARY-6610";
const REVIEWER_FILE = "reviewer-reference.pdf";
const ANNOTATOR_FILE = "annotator-guide.pdf";

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});

/** A project leader of a new draft task made from `payload`, signed in on `page`. */
async function leaderWith(
  page: Page,
  payload: TaskPayload = SINGLE_OUTPUT,
  annotatorFile?: FilePart,
): Promise<TestTask> {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("三區塊權限旅程"));
  return createConfiguredTask(page, payload, annotatorFile);
}

/** `role` joins `task` with a fresh account signed in on its own device. */
async function join(
  browser: Browser,
  task: TestTask,
  role: "reviewer" | "annotator",
): Promise<Page> {
  const account = member(role === "reviewer" ? "三區塊審核員" : "三區塊標記員");
  setTaskMember(task.id, account, { role, status: "active" });
  const { page } = await signedInDevice(browser, account, { viewport: DESKTOP });
  return page;
}

/**
 * As the leader on `page`, stores the reviewers' guideline `text` with one
 * reviewers' attachment through `updateTaskGuideline`, keeping the annotators'
 * half as it is.
 */
async function storeReviewerGuideline(page: Page, taskId: string, text: string): Promise<void> {
  const stored = await readSettings(page, taskId);
  const guideline = stored.guideline as {
    forceGuideline: boolean;
    annotator: { text: string; attachments: unknown[] };
  };
  const response = await page
    .context()
    .request.put(`${await apiOrigin(page)}${settingsApi(taskId, "task-guideline")}`, {
      headers: { "X-CSRF-Token": await csrfOf(page) },
      multipart: {
        payload: JSON.stringify({
          revision: stored.revision,
          annotatorGuidelineText: guideline.annotator.text,
          reviewerGuidelineText: text,
          keptAnnotatorAttachments: guideline.annotator.attachments.map((_, index) => index),
          keptReviewerAttachments: [],
          forceGuideline: guideline.forceGuideline,
        }),
        reviewerAttachments: pdfFile(REVIEWER_FILE),
      },
    });
  await dataOf(response);
}

/** The attachment address of `index` in `group` of guideline version `versionNo`. */
function attachmentPath(taskId: string, versionNo: number, group: string, index: number): string {
  return `/api/v1/tasks/${taskId}/task-guideline-attachments/${String(versionNo)}/${group}/${String(index)}`;
}

/** The CSRF header of `context`'s session. */
async function csrfHeader(request: APIRequestContext): Promise<Record<string, string>> {
  const cookie = (await request.storageState()).cookies.find(
    (each) => each.name === "__Host-ls_csrf",
  );
  return { "X-CSRF-Token": cookie?.value ?? "" };
}

test("[03-03-S85] 審核員的設定分頁沒有編輯入口", async ({ page, browser }) => {
  const task = await leaderWith(page, {
    ...SINGLE_OUTPUT,
    annotatorGuidelineText: "先讀完整句",
    reviewerGuidelineText: "審核依原句判斷",
  });
  const other = await join(browser, task, "reviewer");
  await openSettings(other, task);

  for (const section of SECTIONS) {
    await chooseSection(other, section);
    await expect(other.getByRole("button", { name: /^編輯/ })).toHaveCount(0);
    await expect(sectionCard(other).getByText(REVIEWER_REASON)).toBeVisible();
    await expect(cardButton(other, "儲存")).toHaveCount(0);
  }
  // The content of the three sections is readable.
  await chooseSection(other, "標記說明");
  for (const name of ["提供給標記員", "提供給審核員"]) {
    const group = sectionCard(other).getByRole("region", { name, exact: true });
    expect((await rowsOf(group)).map((row) => row.label)).toEqual([
      "說明內容狀態",
      "附件清單",
      "說明內容摘要",
    ]);
  }
  await expect(sectionCard(other).getByText("審核依原句判斷")).toBeVisible();
  await chooseSection(other, "抽樣設定");
  expect((await rowsOf(sectionCard(other))).map((row) => row.value)).toContain("每回合 12 筆");
  await chooseSection(other, "審核設定");
  expect((await rowsOf(sectionCard(other))).map((row) => row.label)).toEqual(["審核員", "仲裁者"]);
  await other.context().close();
});

test("[03-03-S156] 等待 IAA 確認時只有標記說明能編輯", async ({ page }) => {
  const task = await leaderWith(page);
  setTaskStatus(task.id, "waiting_iaa_confirmation");
  await openSettings(page, task);

  const four: SectionName[] = ["基本資料", "標記設定", "抽樣設定", "審核設定"];
  for (const section of four) {
    await chooseSection(page, section);
    const edit = editButton(page, section);
    await expect(edit).toBeVisible();
    await expect(edit).toHaveAttribute("aria-disabled", "true");
    await expect(edit).toHaveAccessibleDescription(NOT_DRAFT_REASON);
  }
  await chooseSection(page, "標記說明");
  await expect(editButton(page, "標記說明")).not.toHaveAttribute("aria-disabled", "true");
  await startEdit(page, "標記說明");
  await page.getByRole("textbox", { name: "標記說明內容" }).fill("等待 IAA 確認時補充的說明");
  await cardButton(page, "儲存").click();
  await expect(toast(page).filter({ hasText: "標記說明已更新" })).toHaveCount(1);
  await expect(editButton(page, "標記說明")).toBeVisible();
  const stored = (await readSettings(page, task.id)).guideline as { annotator: { text: string } };
  expect(stored.annotator.text).toBe("等待 IAA 確認時補充的說明");
});

test("編輯任務設定那一格被關掉時標記說明與抽樣設定不出現編輯", async ({ page }) => {
  const task = await leaderWith(page);
  setTaskCell("project_leader", "task.detail.edit", false);
  try {
    await openSettings(page, task);
    for (const section of ["標記說明", "抽樣設定"] as const) {
      await chooseSection(page, section);
      await expect(editButton(page, section)).toHaveCount(0);
      await expect(sectionCard(page).getByText(NO_PERMISSION_REASON)).toBeVisible();
    }
    await chooseSection(page, "審核設定");
    await expect(editButton(page, "審核設定")).toBeVisible();
  } finally {
    setTaskCell("project_leader", "task.detail.edit", true);
  }
});

test("管理任務成員那一格被關掉時審核設定不出現編輯", async ({ page }) => {
  const task = await leaderWith(page);
  setTaskCell("project_leader", "task.members.manage", false);
  try {
    await openSettings(page, task, "審核設定");
    await expect(editButton(page, "審核設定")).toHaveCount(0);
    await expect(sectionCard(page).getByText(NO_PERMISSION_REASON)).toBeVisible();
    expect((await rowsOf(sectionCard(page))).map((row) => row.label)).toEqual(["審核員", "仲裁者"]);
    await chooseSection(page, "抽樣設定");
    await expect(editButton(page, "抽樣設定")).toBeVisible();
  } finally {
    setTaskCell("project_leader", "task.members.manage", true);
  }
});

test("標記員在五個新端點都被擋在格那一步: five 403s with the CSRF header, no canary, task name or file name in any answer", async ({
  page,
  browser,
}) => {
  const task = await leaderWith(page, SINGLE_OUTPUT, pdfFile(ANNOTATOR_FILE));
  await storeReviewerGuideline(page, task.id, `${CANARY} the reviewers' reference`);
  const stored = await readSettings(page, task.id);
  const versionNo = (stored.guideline as { versionNo: number }).versionNo;
  const origin = await apiOrigin(page);
  const annotator = await join(browser, task, "annotator");
  const request = annotator.context().request;
  const headers = await csrfHeader(request);
  const reviewerPage = await join(browser, task, "reviewer");
  const reviewer = reviewerPage.context().request;
  const roster = (await dataOf(
    await page.context().request.get(`${origin}${settingsApi(task.id, "task-review-roster")}`),
  )) as { eligibleReviewers: { membershipId: string }[] };

  const answers = [
    await request.put(`${origin}${settingsApi(task.id, "task-guideline")}`, {
      headers,
      multipart: {
        payload: JSON.stringify({
          revision: stored.revision,
          annotatorGuidelineText: "",
          reviewerGuidelineText: "",
          keptAnnotatorAttachments: [],
          keptReviewerAttachments: [],
          forceGuideline: false,
        }),
      },
    }),
    await request.get(`${origin}${attachmentPath(task.id, versionNo, "reviewer", 0)}`),
    await request.put(`${origin}${settingsApi(task.id, "task-sampling")}`, {
      headers,
      data: {
        revision: stored.revision,
        samplingValue: 5,
        minAnnotators: 2,
        isolationEnabled: true,
        agreementThresholds: [],
      },
    }),
    await request.get(`${origin}${settingsApi(task.id, "task-review-roster")}`),
    await request.put(`${origin}${settingsApi(task.id, "task-review-roster")}`, {
      headers,
      data: {
        revision: stored.revision,
        reviewers: roster.eligibleReviewers.map((entry) => ({
          membershipId: entry.membershipId,
          arbiter: false,
        })),
      },
    }),
  ];

  for (const answer of answers) {
    const body = await answer.text();
    expect(answer.status(), body).toBe(403);
    expect((JSON.parse(body) as { code: string }).code).toBe("PERMISSION_DENIED");
    for (const secret of [CANARY, task.name, REVIEWER_FILE, ANNOTATOR_FILE]) {
      expect(body).not.toContain(secret);
    }
  }
  // The annotators' own group is no more reachable through this endpoint.
  const own = await request.get(`${origin}${attachmentPath(task.id, versionNo, "annotator", 0)}`);
  expect(own.status()).toBe(403);
  // A reviewer downloads the reviewers' attachment.
  const downloaded = await reviewer.get(
    `${origin}${attachmentPath(task.id, versionNo, "reviewer", 0)}`,
  );
  expect(downloaded.status()).toBe(200);
  expect((await downloaded.body()).equals(pdfFile(REVIEWER_FILE).buffer)).toBe(true);
  expect(downloaded.headers()["content-disposition"]).toContain("attachment");
  // Nothing changed.
  const after = await readSettings(page, task.id);
  expect(after.revision).toBe(stored.revision);
  await annotator.context().close();
  await reviewerPage.context().close();
});

test("審核員從標記說明的附件連結下載得到", async ({ page, browser }) => {
  const guide = pdfFile(ANNOTATOR_FILE);
  const task = await leaderWith(page, SINGLE_OUTPUT, guide);
  const other = await join(browser, task, "reviewer");
  await openSettings(other, task, "標記說明");

  const link = sectionCard(other)
    .getByRole("region", { name: "提供給標記員", exact: true })
    .getByRole("link", { name: new RegExp(ANNOTATOR_FILE.replace(".", "\\.")) });
  await expect(link).toHaveAttribute("target", "_blank");
  const href = await link.getAttribute("href");
  expect(href).not.toBeNull();
  const response = await other.context().request.get(new URL(href ?? "", other.url()).toString());
  expect(response.status()).toBe(200);
  expect((await response.body()).equals(guide.buffer)).toBe(true);
  await other.context().close();
});

/** Planted as a target threshold: no answer an annotator gets may carry it. */
const THRESHOLD_CANARY = 0.4321;

/** As the leader on `page`, stores `THRESHOLD_CANARY` for 實體辨識 of `task`. */
async function storeThresholdCanary(page: Page, task: TestTask): Promise<void> {
  const stored = await readSettings(page, task.id);
  await dataOf(
    await page
      .context()
      .request.put(`${await apiOrigin(page)}${settingsApi(task.id, "task-sampling")}`, {
        headers: { "X-CSRF-Token": await csrfOf(page) },
        data: {
          revision: stored.revision,
          samplingValue: 12,
          minAnnotators: 2,
          isolationEnabled: true,
          agreementThresholds: [
            { outputType: "entity_recognition", targetThreshold: THRESHOLD_CANARY },
          ],
        },
      }),
  );
}

test("標記員讀不到目標門檻與生效門檻: neither by the address nor by the four endpoints", async ({
  page,
  browser,
}) => {
  const task = await leaderWith(page, taskWithOutputs("entity_recognition"));
  await storeThresholdCanary(page, task);
  const stored = await readSettings(page, task.id);
  const secrets = [
    String(THRESHOLD_CANARY),
    "agreementThresholds",
    "targetThreshold",
    "effectiveThreshold",
  ];
  // The control: the same search finds all four in the leader's own read.
  for (const secret of secrets) expect(JSON.stringify(stored)).toContain(secret);
  const origin = await apiOrigin(page);
  const annotator = await join(browser, task, "annotator");

  // Through the page: every API answer it gets on the way is searched too.
  const answered: Promise<string>[] = [];
  annotator.on("response", (response) => {
    if (new URL(response.url()).pathname.startsWith("/api/v1/")) {
      answered.push(response.text().catch(() => ""));
    }
  });
  await annotator.goto(settingsHref(task.id, "抽樣設定"));
  await expect(annotator).toHaveURL(listUrl());
  await expect(annotator.getByText(DENIED_NOTICE)).toHaveCount(1);
  await expect(sectionCard(annotator)).toHaveCount(0);
  await expect(annotator.locator("body")).not.toContainText(String(THRESHOLD_CANARY));
  const bodies = await Promise.all(answered);
  expect(bodies.some((body) => body.includes("PERMISSION_DENIED"))).toBe(true);
  for (const secret of secrets) expect(bodies.join("\n")).not.toContain(secret);

  // Through the endpoints directly, with bodies that a leader could send.
  const request = annotator.context().request;
  const headers = await csrfHeader(request);
  const answers = [
    await request.get(`${origin}${settingsApi(task.id, "task-settings-detail")}`),
    await request.get(`${origin}${settingsApi(task.id, "task-settings-options")}`),
    await request.post(`${origin}${settingsApi(task.id, "task-basic-info-impacts")}`, {
      headers,
      data: {
        revision: stored.revision,
        name: stored.name,
        categories: ["sequence", "generation"],
        inputType: stored.inputType,
        outputTypes: ["entity_recognition", "free_text"],
        fieldRoles: stored.fieldRoles,
        listTitle: stored.listTitle,
        threadFields: stored.threadFields,
      },
    }),
    await request.put(`${origin}${settingsApi(task.id, "task-sampling")}`, {
      headers,
      data: {
        revision: stored.revision,
        samplingValue: 5,
        minAnnotators: 2,
        isolationEnabled: true,
        agreementThresholds: [{ outputType: "entity_recognition", targetThreshold: 0.9 }],
      },
    }),
  ];
  for (const answer of answers) {
    const body = await answer.text();
    expect(answer.status(), body).toBe(403);
    expect(JSON.parse(body)).toMatchObject({ code: "PERMISSION_DENIED", data: null });
    for (const secret of secrets) expect(body).not.toContain(secret);
  }
  expect(await readSettings(page, task.id)).toEqual(stored);
  await annotator.context().close();
});

test("審核員看得到指標與目標門檻，沒有編輯", async ({ page, browser }) => {
  const task = await leaderWith(
    page,
    taskWithOutputs("entity_recognition", "sequence_tagging", "free_text"),
  );
  await storeThresholdCanary(page, task);
  const reviewer = await join(browser, task, "reviewer");

  await openSettings(reviewer, task, "抽樣設定");

  const rows = await rowsOf(sectionCard(reviewer));
  expect(rows.slice(1, 4)).toEqual([
    { label: "實體辨識", value: "Pairwise Entity-level F1（strict）（目標門檻 0.43）" },
    { label: "序列標註", value: "Krippendorff 單位化 u-α" },
    { label: "自由文字", value: "不適用—由審核員評估" },
  ]);
  await expect(reviewer.getByRole("button", { name: /^編輯/ })).toHaveCount(0);
  await expect(sectionCard(reviewer).getByText(REVIEWER_REASON)).toBeVisible();
  await expect(sectionCard(reviewer).getByRole("textbox")).toHaveCount(0);
  await reviewer.context().close();
});
