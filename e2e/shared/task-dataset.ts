/**
 * Changing the source files of a draft in its basics (dataset-classify tasks
 * 11.4 to 11.6): the made-up files, the controls and the steps every journey
 * walks. The records hold no real data and no ground truth beyond the marks a
 * journey plants to look for (Hard Rule 6).
 */
import type { Locator, Page } from "@playwright/test";

import { expect } from "./fixtures/index.ts";
import type { UploadPayload } from "./fixtures/task-new-datasets.ts";
import { completeClassification, fileInput, kindOf } from "./task-new-page.ts";
import {
  cardButton,
  dataOf,
  apiOrigin,
  openSettings,
  settingsApi,
  startEdit,
} from "./task-settings.ts";
import type { TestTask } from "./tasks.ts";

/** What the page says when a save got no answer and nothing has changed yet. */
export const SAVE_UNKNOWN = "還沒有收到儲存的結果，平台可能還在處理。請稍後再按一次「儲存」確認。";
/** What the page says when the platform itself refused to go on. */
export const SAVE_FAILED = "儲存失敗，變更都沒有生效。內容還在，可以再按一次「儲存」。";

/** `count` records with the columns of the shared single-output task, told apart by `tag`. */
export function messages(count: number, tag: string): Record<string, unknown>[] {
  return Array.from({ length: count }, (_, index) => ({
    message: `${tag} 第 ${String(index + 1)} 則`,
    channel: "chat",
    answer_gold: null,
  }));
}

/** A JSON file of `content`, as the file picker takes it. */
export function datasetFile(name: string, content: unknown): UploadPayload {
  return { name, mimeType: "application/json", buffer: Buffer.from(JSON.stringify(content)) };
}

/** The row of an imported file. */
export function importedFile(page: Page, name: string): Locator {
  return page.getByTestId("imported-file-row").filter({ hasText: name });
}

/** Opens the basics of `task` in edit and waits until its files are read. */
export async function editDataset(page: Page, task: TestTask): Promise<void> {
  await openSettings(page, task);
  await startEdit(page, "基本資料");
  await expect(page.getByTestId("dataset-loading")).toHaveCount(0);
}

/** Removes a file of the list by its name. */
export async function removeFile(page: Page, name: string): Promise<void> {
  await page.getByRole("button", { name: `移除「${name}」` }).click();
}

/** Adds `files` and classifies them, every column public unless a journey chose already. */
export async function addFiles(page: Page, ...files: UploadPayload[]): Promise<void> {
  await fileInput(page).setInputFiles(files);
  await expect(
    page.getByTestId("dataset-file-row").and(page.locator("[data-status='ready']")),
  ).toHaveCount(files.length);
  await completeClassification(page);
}

/** Adds one file and classifies its columns as `kinds` says, every other one public. */
export async function addProtectedFile(
  page: Page,
  file: UploadPayload,
  kinds: Readonly<Record<string, string>>,
): Promise<void> {
  await fileInput(page).setInputFiles([file]);
  await chooseKinds(page, kinds);
  await completeClassification(page);
}

/** Chooses `kinds` in the classification table shown now, by column. */
export async function chooseKinds(
  page: Page,
  kinds: Readonly<Record<string, string>>,
): Promise<void> {
  for (const [column, label] of Object.entries(kinds)) {
    await kindOf(page, column).selectOption({ label });
  }
}

/** Presses 「儲存」 and returns the impact question. */
export async function askImpact(page: Page): Promise<Locator> {
  await cardButton(page, "儲存").click();
  const dialog = page.getByRole("alertdialog", { name: /^儲存會(重設抽樣設定|改變標記預覽)$/ });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** The impact question's own save button. */
export function confirmButton(dialog: Locator): Locator {
  return dialog.getByRole("button", { name: /^儲存(並重設)?$/ });
}

/** Presses 「儲存」 and confirms the impact question. */
export async function saveDataset(page: Page): Promise<void> {
  await confirmButton(await askImpact(page)).click();
}

/** The dataset bound to `taskId`, as `getTaskDataset` answers `page`'s person. */
export async function boundDataset(
  page: Page,
  taskId: string,
): Promise<{ versionNo: number; itemCount: number; sources: { name: string }[] } | null> {
  const url = `${await apiOrigin(page)}${settingsApi(taskId, "task-dataset")}`;
  const data = (await dataOf(await page.context().request.get(url))) as {
    dataset: { versionNo: number; itemCount: number; sources: { name: string }[] } | null;
  };
  return data.dataset;
}
