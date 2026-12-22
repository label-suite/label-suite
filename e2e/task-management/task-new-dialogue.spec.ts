/**
 * A dialogue task made on the screen (dataset-import tasks 2.5; spec
 * task-creation 「對話串任務建立得起來」 and task-settings 「儲存基本資料時對話串只查欄位本身」).
 * The page sends the dialogue mapping as `{ column, text, speaker, turnId }`
 * with only `turns` in the purposes; the checks must accept that, create the
 * task, keep the mapping, and let the basics be saved again with a new name.
 * The dataset is built in memory and every value is synthetic.
 */
import type { Page } from "@playwright/test";

import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import { datasetUpload } from "../shared/fixtures/task-new-datasets.ts";
import { DESKTOP, member, toast } from "../shared/task-list-page.ts";
import {
  action,
  nameField as newNameField,
  openNew,
  roleOf,
  upload,
} from "../shared/task-new-page.ts";
import {
  SAVED_BASIC,
  cardButton,
  nameField,
  openSettings,
  readSettings,
  startEdit,
} from "../shared/task-settings.ts";

test.describe.configure({ timeout: 120_000 });

const CREATED = "任務建立成功，正在前往任務詳情…";
const TASK_NAME = "對話串建立旅程";

/** The task id in the detail address the page went to. */
function taskIdOf(page: Page): string {
  const id = new URL(page.url()).searchParams.get("task_id");
  if (id === null) throw new Error(`No task id in ${page.url()}.`);
  return id;
}

test("對話串任務建立得起來: the mapping chosen on the screen is stored, then the name is saved alone", async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("對話串建立旅程"));
  await openNew(page);

  await newNameField(page).fill(TASK_NAME);
  await upload(page, datasetUpload("dialogue"));
  await roleOf(page, "turns").selectOption("input");
  await page.getByRole("checkbox", { name: "分類" }).click();
  await page.getByRole("radio", { name: "單一標籤" }).click();
  await page.getByRole("radio", { name: "單一項目" }).click();
  const dialogue = page.getByTestId("dialogue-fields-block");
  await expect(dialogue.getByRole("checkbox", { name: "以對話串呈現此輸入欄位" })).toBeChecked();
  await expect(dialogue.getByRole("combobox", { name: "文字欄位" })).toHaveValue("text");
  await expect(dialogue.getByRole("combobox", { name: "發言者欄位" })).toHaveValue("speaker");
  await action(page, "下一步").click();
  await expect(page.getByRole("heading", { level: 2, name: "標記設定檔" })).toBeVisible();
  await action(page, "下一步").click();
  await expect(page.getByRole("heading", { level: 2, name: "啟動設定" })).toBeVisible();
  await page.getByRole("spinbutton", { name: "每回合抽樣筆數" }).fill("1");
  await action(page, "下一步").click();
  await expect(page.getByRole("heading", { level: 2, name: "標記說明" })).toBeVisible();
  await page.getByRole("textbox", { name: "標記說明內容" }).fill("先讀完整段對話");

  await action(page, "建立任務").click();

  await expect(toast(page)).toContainText(CREATED);
  await expect(page).toHaveURL(/\/task-management\/task-detail\?task_id=[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1, name: TASK_NAME })).toBeVisible();

  const taskId = taskIdOf(page);
  const stored = await readSettings(page, taskId);
  expect(stored.threadFields).toMatchObject({
    column: "turns",
    text: "text",
    speaker: "speaker",
    turnId: "turn_id",
  });

  // The basics save checks the mapping again: a new name alone must go through.
  const task = { id: taskId, name: TASK_NAME };
  await openSettings(page, task);
  await startEdit(page, "基本資料");
  await expect(page.getByTestId("dialogue-fields-toggle")).toBeChecked();
  await nameField(page).fill(`${TASK_NAME}（改）`);
  await cardButton(page, "儲存").click();

  await expect(toast(page).filter({ hasText: SAVED_BASIC })).toHaveCount(1);
  expect((await readSettings(page, taskId)).threadFields).toMatchObject({ column: "turns" });
});
