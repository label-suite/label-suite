/**
 * Who may edit the settings tab, when, and what a refused or failed request
 * shows, in a real browser against the real backend and Vite dev server
 * (task-settings-edit tasks 6.4; design D16, D17). Tasks are created through
 * the real createTask API (shared/task-settings.ts); a reviewer or annotator
 * joins with `setTaskMember`, a status other than draft is written with
 * `setTaskStatus`, and the project leader's 「編輯任務設定」 cell is closed with
 * `setTaskCell`. That cell is the whole role's, so this spec runs in the
 * matrix-exclusive project, one journey at a time (playwright.config.ts).
 *
 * Partial scenarios carry their ID and check this change's half only, as the
 * title says: S85 and S156 (the basics and the label settings; the guideline,
 * sampling and review content waits for #766), S91 (all or nothing on the
 * basics; the sampling example waits for #766) and S155 (only the three
 * choices are stored; the results and the export wait for #770). The Hard
 * Rule 6 journey calls the five endpoints as an annotator and finds neither
 * the planted canary nor the task name in any answer. Waits are web-first
 * assertions or expect.poll.
 */
import type { Browser, Page } from "@playwright/test";

import { fulfillError } from "../shared/api-stubs.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn, signedInDevice } from "../shared/fixtures/roles.ts";
import {
  detailTab,
  markDocument,
  overview,
  sameDocument,
  selectTab,
} from "../shared/task-detail-page.ts";
import { DESKTOP, member, toast } from "../shared/task-list-page.ts";
import {
  CONFLICT_LINE,
  NOT_DRAFT_NOTICE,
  NOT_DRAFT_REASON,
  NO_PERMISSION_REASON,
  REVIEWER_REASON,
  SAVED_BASIC,
  SECTIONS,
  SINGLE_OUTPUT,
  TAB_ERROR_DESCRIPTION,
  TAB_ERROR_TITLE,
  apiOrigin,
  cardButton,
  chooseSection,
  createConfiguredTask,
  csrfOf,
  dataOf,
  editButton,
  impactDialog,
  nameField,
  openSettings,
  readSettings,
  rowsOf,
  sectionCard,
  sectionNav,
  settingsApi,
  settingsHref,
  settingsPanel,
  startEdit,
  type SectionName,
  type TaskPayload,
} from "../shared/task-settings.ts";
import { setTaskCell, setTaskMember, setTaskStatus, type TestTask } from "../shared/tasks.ts";

/** Planted in the reviewers' guideline: no annotator-reachable answer may carry it. */
const CANARY = "GOLD-CANARY-6610";

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "wait" });
});

/** A project leader of a new draft task made from `payload`, signed in on `page`. */
async function leaderWith(page: Page, payload: TaskPayload = SINGLE_OUTPUT): Promise<TestTask> {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("設定權限旅程"));
  return createConfiguredTask(page, payload);
}

/**
 * A new draft task whose leader signs in on `page` to create it; then `role`
 * joins with a fresh account signed in on its own device.
 */
async function joinAs(
  page: Page,
  browser: Browser,
  role: "reviewer" | "annotator",
  payload: TaskPayload = SINGLE_OUTPUT,
): Promise<{ task: TestTask; other: Page }> {
  const task = await leaderWith(page, payload);
  const account = member(role === "reviewer" ? "設定審核員" : "設定標記員");
  setTaskMember(task.id, account, { role, status: "active" });
  const { page: other } = await signedInDevice(browser, account, { viewport: DESKTOP });
  return { task, other };
}

test("[03-03-S86] 離開草稿之後編輯不可用但看得到: aria-disabled, in the Tab order, with the reason; pressing it does nothing", async ({
  page,
}) => {
  const task = await leaderWith(page);
  setTaskStatus(task.id, "official_run_in_progress");
  await openSettings(page, task);

  const edit = editButton(page, "基本資料");
  await expect(edit).toHaveAttribute("aria-disabled", "true");
  await expect(edit).toHaveAccessibleDescription(NOT_DRAFT_REASON);
  await expect(sectionCard(page).getByText(NOT_DRAFT_REASON)).toBeVisible();
  await edit.focus();
  await expect(edit).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(cardButton(page, "儲存")).toHaveCount(0);
  await expect(nameField(page)).toHaveCount(0);
});

test("[03-03-S49] 載入失敗顯示重試: the tab's own error with 重試, which draws the basics without a reload; the overview still works", async ({
  page,
}) => {
  const task = await leaderWith(page);
  let failing = true;
  await page.route(
    (url) => url.pathname === settingsApi(task.id, "task-settings-detail"),
    async (route) => {
      if (failing) await fulfillError(route, 500, "INTERNAL_ERROR");
      else await route.fallback();
    },
  );
  await page.goto(settingsHref(task.id));
  await markDocument(page);

  const panel = settingsPanel(page);
  await expect(panel.getByText(TAB_ERROR_TITLE)).toBeVisible();
  await expect(panel.getByText(TAB_ERROR_DESCRIPTION)).toBeVisible();
  await expect(sectionNav(page)).toHaveCount(0);
  await expect(panel).not.toContainText("尚無資料");
  await expect(detailTab(page, "設定")).toHaveAttribute("aria-selected", "true");

  failing = false;
  await panel.getByRole("button", { name: "重試" }).click();

  await expect(sectionCard(page, "基本資料")).toBeVisible();
  expect(await sameDocument(page)).toBe(true);
  await selectTab(page, "概覽");
  await expect(overview(page)).toBeVisible();
});

test("[03-03-S85] 審核員的設定分頁沒有編輯入口 (this change's half: no 編輯 in any of the five, the basics and the label settings readable; the other three's content waits for #766)", async ({
  page,
  browser,
}) => {
  const { task, other } = await joinAs(page, browser, "reviewer");
  await openSettings(other, task);

  for (const section of SECTIONS) {
    await chooseSection(other, section);
    await expect(other.getByRole("button", { name: /^編輯/ })).toHaveCount(0);
    await expect(sectionCard(other).getByText(REVIEWER_REASON)).toBeVisible();
    if (section === "基本資料" || section === "標記設定") {
      expect((await rowsOf(sectionCard(other))).length).toBeGreaterThan(1);
    }
  }
  await other.context().close();
});

test("[03-03-S156] 等待 IAA 確認時只有標記說明能編輯 (this change's half: the other four are seen but disabled; 標記說明's own 編輯 waits for #766)", async ({
  page,
}) => {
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
});

test("[03-03-S91] 一次儲存是全有或全無 (this change's half: a valid name with a bad output type on the basics stores nothing; the sampling example waits for #766)", async ({
  page,
}) => {
  const task = await leaderWith(page);
  const before = await readSettings(page, task.id);

  const response = await page
    .context()
    .request.put(`${await apiOrigin(page)}${settingsApi(task.id, "task-basic-info")}`, {
      headers: { "X-CSRF-Token": await csrfOf(page) },
      data: {
        revision: before.revision,
        name: "合法的新名稱",
        categories: before.categories,
        inputType: before.inputType,
        outputTypes: ["no_such_type"],
        fieldRoles: before.fieldRoles,
        threadFields: before.threadFields,
        acknowledgeResets: true,
      },
    });

  expect(response.status()).toBe(400);
  expect(((await response.json()) as { code: string }).code).toBe("TASK_SETTINGS_INVALID");
  const after = await readSettings(page, task.id);
  expect(after.name).toBe(before.name);
  expect(after.revision).toBe(before.revision);
  expect(after.outputTypes).toEqual(before.outputTypes);
});

test("[03-03-S155] 改輸出類型後結果與匯出讀目前的選擇 (this change's half: the save stores only the three choices, no single task type; the results and the export wait for #770)", async ({
  page,
}) => {
  const task = await leaderWith(page);
  await openSettings(page, task);
  await startEdit(page, "基本資料");

  await sectionCard(page).getByRole("radio", { name: "多標籤", exact: true }).click();
  await cardButton(page, "儲存").click();
  const dialog = impactDialog(page, "儲存會改變標記預覽");
  await expect(dialog.getByRole("table")).toHaveCount(0);
  await dialog.getByRole("button", { name: "儲存", exact: true }).click();
  await expect(toast(page).filter({ hasText: SAVED_BASIC })).toHaveCount(1);

  const stored = await readSettings(page, task.id);
  expect(stored.categories).toEqual(["classification"]);
  expect(stored.inputType).toBe("single_item");
  expect(stored.outputTypes).toEqual(["multi_label"]);
  expect(Object.keys(stored).filter((key) => /tasktype/i.test(key))).toEqual([]);
});

test("編輯任務設定那一格被關掉時不出現編輯", async ({ page }) => {
  const task = await leaderWith(page);
  setTaskCell("project_leader", "task.detail.edit", false);
  try {
    await openSettings(page, task);
    for (const section of ["基本資料", "標記設定"] as const) {
      await chooseSection(page, section);
      await expect(editButton(page, section)).toHaveCount(0);
      await expect(sectionCard(page).getByText(NO_PERMISSION_REASON)).toBeVisible();
    }
  } finally {
    setTaskCell("project_leader", "task.detail.edit", true);
  }
});

test("別的頁籤先存了之後再存被拒: the stale line and 儲存 off", async ({ page }) => {
  const task = await leaderWith(page);
  const second = await page.context().newPage();
  await second.setViewportSize(DESKTOP);
  for (const each of [page, second]) {
    await openSettings(each, task);
    await startEdit(each, "基本資料");
  }

  await nameField(page).fill(`先存 ${task.name}`);
  await cardButton(page, "儲存").click();
  await expect(toast(page).filter({ hasText: SAVED_BASIC })).toHaveCount(1);
  await nameField(second).fill(`後存 ${task.name}`);
  await cardButton(second, "儲存").click();

  await expect(sectionCard(second).getByRole("alert")).toHaveText(CONFLICT_LINE);
  await expect(cardButton(second, "儲存")).toHaveAttribute("aria-disabled", "true");
  await expect(nameField(second)).toHaveValue(`後存 ${task.name}`);
  expect((await readSettings(page, task.id)).name).toBe(`先存 ${task.name}`);
  await second.close();
});

test("途中任務離開草稿: the notice to close by hand, back in view, 編輯 off with the reason", async ({
  page,
}) => {
  const task = await leaderWith(page);
  await openSettings(page, task);
  await startEdit(page, "基本資料");
  await nameField(page).fill("改過的名稱");
  setTaskStatus(task.id, "official_run_in_progress");

  await cardButton(page, "儲存").click();

  await expect(toast(page).filter({ hasText: NOT_DRAFT_NOTICE })).toHaveCount(1);
  await expect(nameField(page)).toHaveCount(0);
  await expect(editButton(page, "基本資料")).toHaveAttribute("aria-disabled", "true");
  await expect(editButton(page, "基本資料")).toHaveAccessibleDescription(NOT_DRAFT_REASON);
  expect((await readSettings(page, task.id)).name).toBe(task.name);
});

test("標記員在五個端點都被擋在格那一步: five 403s with the CSRF header, no canary and no task name in any answer", async ({
  page,
  browser,
}) => {
  const task = await leaderWith(page, {
    ...SINGLE_OUTPUT,
    reviewerGuidelineText: `${CANARY} the reviewers' reference`,
  });
  const stored = await readSettings(page, task.id);
  const origin = await apiOrigin(page);
  const annotator = member("設定標記員");
  setTaskMember(task.id, annotator, { role: "annotator", status: "active" });
  const { context } = await signedInDevice(browser, annotator);
  const csrf = (await context.cookies()).find((cookie) => cookie.name === "__Host-ls_csrf");
  const headers = { "X-CSRF-Token": csrf?.value ?? "" };
  const basics = {
    revision: stored.revision,
    name: stored.name,
    categories: stored.categories,
    inputType: stored.inputType,
    outputTypes: stored.outputTypes,
    fieldRoles: stored.fieldRoles,
    threadFields: stored.threadFields,
  };

  const answers = [
    await context.request.get(`${origin}${settingsApi(task.id, "task-settings-detail")}`),
    await context.request.get(`${origin}${settingsApi(task.id, "task-settings-options")}`),
    await context.request.post(`${origin}${settingsApi(task.id, "task-basic-info-impacts")}`, {
      headers,
      data: basics,
    }),
    await context.request.put(`${origin}${settingsApi(task.id, "task-basic-info")}`, {
      headers,
      data: { ...basics, acknowledgeResets: true },
    }),
    await context.request.put(`${origin}${settingsApi(task.id, "task-label-config")}`, {
      headers,
      data: { revision: stored.revision, config: stored.config, configFileName: null },
    }),
  ];

  for (const answer of answers) {
    const body = await answer.text();
    expect(answer.status(), body).toBe(403);
    expect((JSON.parse(body) as { code: string }).code).toBe("PERMISSION_DENIED");
    expect(body).not.toContain(CANARY);
    expect(body).not.toContain(task.name);
  }
  expect(
    await dataOf(
      await page.context().request.get(`${origin}${settingsApi(task.id, "task-settings-detail")}`),
    ),
  ).not.toHaveProperty("reviewerGuidelineText");
  await context.close();
});
