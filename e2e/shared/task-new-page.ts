/**
 * Helpers for the New Task journeys (task-new-basics tasks 6.1, 6.2): the
 * page's address and copy, its controls, and uploading in-memory datasets.
 * No data here: datasets come from shared/fixtures/task-new-datasets.ts.
 */
import type { Locator, Page, Request } from "@playwright/test";

import { expect } from "./fixtures/index.ts";
import type { UploadPayload } from "./fixtures/task-new-datasets.ts";
import { tabBar } from "./task-list-page.ts";

export const NEW_PATH = "/task-management/task-new";
export const CREATE_NOTICE = "無權限建立任務";
export const NEW_BLOCKED_TITLE = "無法開啟新增任務";
export const LEAVE_TITLE = "離開此頁面？";

/** The task name field. */
export function nameField(page: Page): Locator {
  return page.getByRole("textbox", { name: "任務名稱" });
}

/** The hidden file input behind the upload area. */
export function fileInput(page: Page): Locator {
  return page.locator('input[type="file"]');
}

/** The upload area. */
export function dropZone(page: Page): Locator {
  return page.getByRole("button", { name: /點擊或拖曳上傳資料集/ });
}

/** Every accepted file row. */
export function fileRows(page: Page): Locator {
  return page.getByTestId("dataset-file-row");
}

/** The banner above the step progress. */
export function banner(page: Page): Locator {
  return page.getByTestId("step-one-banner");
}

/** The step progress. */
export function steps(page: Page): Locator {
  return page.getByRole("list", { name: "建立步驟" });
}

/** A button of the action bar. */
export function action(page: Page, name: "取消" | "上一步" | "下一步" | "建立任務"): Locator {
  return page.getByRole("button", { name, exact: true });
}

/** The New Task tab on the strip. */
export function newTaskTab(page: Page): Locator {
  return tabBar(page).getByRole("tab", { name: "新增任務", includeHidden: true });
}

/** Opens New Task by its address and waits for step one. */
export async function openNew(page: Page): Promise<void> {
  await page.goto(NEW_PATH);
  await expect(nameField(page)).toBeVisible();
}

/** Uploads in-memory files and waits until every accepted one is read. */
export async function upload(page: Page, ...files: UploadPayload[]): Promise<void> {
  await fileInput(page).setInputFiles(files);
  await expect(fileRows(page).and(page.locator(":not([data-status='ready'])"))).toHaveCount(0);
}

/** Fills step one so that 「下一步」 may be pressed: name, a two-record file, 分類, 單一標籤, 單一項目. */
export async function fillStepOne(
  page: Page,
  file: UploadPayload,
  name = "情感分類",
): Promise<void> {
  await nameField(page).fill(name);
  await upload(page, file);
  await page.getByRole("checkbox", { name: "分類" }).click();
  await page.getByRole("radio", { name: "單一標籤" }).click();
  await page.getByRole("radio", { name: "單一項目" }).click();
  await expect(action(page, "下一步")).toBeEnabled();
}

/** The output type chips to tick, by category. */
export type Chips = [category: string, kind: "radio" | "checkbox", ...types: string[]][];

/** Fills step one with `files` and `chips` (single item) and enters step two. */
export async function reachStepTwo(
  page: Page,
  chips: Chips,
  ...files: UploadPayload[]
): Promise<void> {
  await nameField(page).fill("第二步旅程");
  await upload(page, ...files);
  for (const [category, kind, ...types] of chips) {
    await page.getByRole("checkbox", { name: category, exact: true }).click();
    for (const type of types) await page.getByRole(kind, { name: type, exact: true }).click();
  }
  await page.getByRole("radio", { name: "單一項目" }).click();
  await action(page, "下一步").click();
  await expect(page.getByRole("heading", { level: 2, name: "標記設定檔" })).toBeFocused();
}

/** On step two, uploads `config` as the settings file and applies it with 「儲存」. */
export async function applyConfig(page: Page, config: Record<string, unknown>): Promise<void> {
  await page.locator('input[type="file"][accept*=".yaml"]').setInputFiles({
    name: "config.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(config, null, 2)),
  });
  await expect(page.getByText("設定檔已載入，請按「儲存」套用", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("button", { name: "儲存" })).toBeDisabled();
}

/** The role select of `column`. */
export function roleOf(page: Page, column: string): Locator {
  return page.getByRole("combobox", { name: `角色：${column}` });
}

/** Records every request the page sends to the backend API. */
export function apiRequests(page: Page): Request[] {
  const sent: Request[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/")) sent.push(request);
  });
  return sent;
}
