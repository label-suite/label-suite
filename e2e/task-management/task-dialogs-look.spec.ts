/**
 * The task pages' dialogs as the prototype draws them (#1185; spec
 * component-gallery 「共用對話框照原型呈現」), measured in a real browser: each
 * one's width and title at 1470 and 390, its actions on a phone in both
 * languages, the mask and the panel in both themes, and that focus, Esc and a
 * click on the mask behave as before. Nothing here confirms a dialog. Real
 * backend and Vite dev server.
 */
import type { Page } from "@playwright/test";

import { taskWithOutputs } from "../shared/agreement-thresholds.ts";
import { createAccount } from "../shared/accounts.ts";
import { datasetUpload, recordsUpload } from "../shared/fixtures/task-new-datasets.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import {
  expectActionsOnTheRight,
  expectDialog,
  expectDialogSurface,
  openDialog,
} from "../shared/prototype-look.ts";
import {
  DESKTOP,
  PHONE,
  boxOf,
  expectNoSideScroll,
  member,
  openList,
  rowOf,
} from "../shared/task-list-page.ts";
import { openMembers, rowButton } from "../shared/task-members.ts";
import {
  LEAVE_TITLE,
  action,
  nameField,
  openNew,
  reachLabelConfig,
  upload,
} from "../shared/task-new-page.ts";
import {
  LEAVE_TITLE as SETTINGS_LEAVE_TITLE,
  cardButton,
  createConfiguredTask,
  nameField as taskNameField,
  openSettings,
  sectionCard,
  startEdit,
  type TaskPayload,
} from "../shared/task-settings.ts";
import { setTaskMember, type TestTask } from "../shared/tasks.ts";

/**
 * The characters of one preview page, copied from PREVIEW_PAGE_CHARACTERS in
 * frontend/src/features/task-management/task-new/dataset/analyze-dataset.ts
 * (e2e does not import frontend code).
 */
const PREVIEW_PAGE_CHARACTERS = 1_000_000;

/** A project leader signed in at 1470 pixels, with a new draft task from `payload`. */
async function leaderWith(
  page: Page,
  payload: TaskPayload = taskWithOutputs("entity_recognition"),
): Promise<TestTask> {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("外觀負責人"));
  return createConfiguredTask(page, payload);
}

/** A platform member signed in at 1470 pixels, on step one of New Task. */
async function arriveNew(page: Page): Promise<void> {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("外觀新增任務"));
  await openNew(page);
}

/** The open dialog has no line above its actions and leaves no room for a close button. */
async function expectPlain(page: Page): Promise<void> {
  const { header, footer } = openDialog(page);
  await expect(header).toHaveCSS("padding-right", "0px");
  await expect(footer).toHaveCSS("border-top-width", "0px");
}

test("刪除任務：520px、面板與遮罩、按鈕並排靠右、沒有分隔線", async ({ page }) => {
  const task = await leaderWith(page);
  await openList(page);
  await rowOf(page, task.name).getByRole("button", { name: /^刪除/ }).click();
  await expect(openDialog(page).panel).toHaveAccessibleName("確認刪除任務");

  await expectDialog(page, { width: 520 });
  for (const viewport of [DESKTOP, PHONE]) {
    await page.setViewportSize(viewport);
    await expectDialogSurface(page);
    await expectActionsOnTheRight(page);
    await expectPlain(page);
  }
});

test("離開新增任務：520px；焦點在繼續編輯，Esc 關閉後回到取消", async ({ page }) => {
  await arriveNew(page);
  await nameField(page).fill("外觀旅程");
  await action(page, "取消").click();
  const { panel, buttons } = openDialog(page);
  await expect(panel).toHaveAccessibleName(LEAVE_TITLE);

  await expect(buttons.first()).toHaveText("繼續編輯");
  await expect(buttons.first()).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(buttons.last()).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(buttons.first()).toBeFocused();
  await expectDialog(page, { width: 520 });
  await expectActionsOnTheRight(page);
  await expectPlain(page);

  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(action(page, "取消")).toBeFocused();
});

test("刪除標籤分支：520px；焦點在刪除，點遮罩不關，Esc 關閉後回到刪除鈕", async ({ page }) => {
  await arriveNew(page);
  await reachLabelConfig(page, [["分類", "radio", "多標籤"]], datasetUpload("array"));
  // Only a label with children is asked about.
  await page.getByRole("button", { name: "新增子標籤至 emotion", exact: true }).click();
  const opener = page.getByRole("button", { name: "刪除 emotion", exact: true });
  await opener.click();
  const { panel, buttons } = openDialog(page);
  await expect(panel).toHaveAccessibleName("刪除標籤分支？");

  await expect(buttons.last()).toBeFocused();
  await page.mouse.click(5, 5);
  await expect(panel).toBeVisible();
  await expectDialog(page, { width: 520 });
  await expectActionsOnTheRight(page);
  await expectPlain(page);

  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test("資料集預覽：1280px、最高 88vh，只有 JSON 在捲，標題與關閉鈕不動", async ({ page }) => {
  await arriveNew(page);
  // One record longer than a preview page and under the 1 MB a record may take, so 「載入更多」 is on screen.
  await upload(page, recordsUpload(1, { note: "x".repeat(PREVIEW_PAGE_CHARACTERS + 1000) }));
  await page.getByRole("button", { name: "預覽資料集" }).click();
  const { panel, title, description, close } = openDialog(page);
  await expect(panel).toHaveAccessibleName("資料集預覽");
  await expect(panel.getByRole("button", { name: "載入更多" })).toBeVisible();
  const json = page.getByTestId("dataset-preview-json");
  await expect(json).toBeVisible();

  await expectDialog(page, { width: 1280, phoneWidth: PHONE.width * 0.92 });
  await expect(description).toHaveCSS("font-size", "12px");
  await expect(description).toHaveCSS("line-height", "21.6px");
  await expect(description).toHaveCSS("font-weight", "400");
  for (const viewport of [DESKTOP, PHONE]) {
    await page.setViewportSize(viewport);
    const parts = async () => ({ title: await boxOf(title), close: await boxOf(close) });
    const before = await parts();
    expect((await boxOf(panel)).height).toBeLessThanOrEqual(viewport.height * 0.88 + 1);
    await json.evaluate((element) => {
      element.scrollTop = 400;
    });
    expect(await json.evaluate((element) => element.scrollTop)).toBe(400);
    expect(await panel.evaluate((element) => element.scrollHeight - element.clientHeight)).toBe(0);
    expect(await json.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
    expect(await parts()).toEqual(before);
    await expectNoSideScroll(page);
  }
});

test("關閉資料隔離：520px；焦點在取消，點遮罩不關，Esc 關閉後回到開關", async ({ page }) => {
  const task = await leaderWith(page);
  await openSettings(page, task, "抽樣設定");
  await startEdit(page, "抽樣設定");
  const toggle = sectionCard(page).getByRole("switch");
  await toggle.click();
  const { panel, buttons } = openDialog(page);
  await expect(panel).toBeVisible();

  await expect(buttons.first()).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(buttons.first()).toBeFocused();
  await page.mouse.click(5, 5);
  await expect(panel).toBeVisible();
  await expectDialog(page, { width: 520 });
  await expectActionsOnTheRight(page);
  await expectPlain(page);

  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(toggle).toBeFocused();
});

test("離開設定：520px", async ({ page }) => {
  const task = await leaderWith(page);
  await openSettings(page, task, "基本資料");
  await startEdit(page, "基本資料");
  await taskNameField(page).fill("改過的名稱");
  await cardButton(page, "取消").click();
  await expect(openDialog(page).panel).toHaveAccessibleName(SETTINGS_LEAVE_TITLE);

  await expectDialog(page, { width: 520 });
  await expectActionsOnTheRight(page);
  await expectPlain(page);
});

test("儲存影響：520px，手機的三欄表格不能左右捲", async ({ page }) => {
  const task = await leaderWith(page);
  await openSettings(page, task, "抽樣設定");
  await startEdit(page, "抽樣設定");
  await sectionCard(page).getByRole("textbox", { name: "目標門檻 - 實體辨識" }).fill("0.9");
  await cardButton(page, "儲存").click();
  await expect(cardButton(page, "儲存")).toHaveCount(0);
  await openSettings(page, task, "基本資料");
  await startEdit(page, "基本資料");
  await sectionCard(page).getByRole("checkbox", { name: "生成", exact: true }).click();
  await sectionCard(page).getByRole("checkbox", { name: "自由文字", exact: true }).click();
  await cardButton(page, "儲存").click();
  const { panel } = openDialog(page);
  await expect(panel).toHaveAccessibleName("儲存會重設抽樣設定");

  await expectDialog(page, { width: 520 });
  for (const viewport of [DESKTOP, PHONE]) {
    await page.setViewportSize(viewport);
    await expectActionsOnTheRight(page);
    const table = panel.getByRole("region");
    expect(await table.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
  }
});

test("成員操作：520px", async ({ page }) => {
  const task = await leaderWith(page);
  const annotator = createAccount({ name: "外觀標記員" });
  setTaskMember(task.id, annotator, { role: "annotator", status: "active" });
  await openMembers(page, task);
  await rowButton(page, "停用", annotator.name, "標記員").click();
  await expect(openDialog(page).title).toHaveText(`停用${annotator.name}（標記員）？`);

  await expectDialog(page, { width: 520 });
  await expectActionsOnTheRight(page);
  await expectPlain(page);
});
