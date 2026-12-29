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

/** The column classification of the step 「欄位分類」. */
export function classification(page: Page): Locator {
  return page.getByTestId("dataset-classification");
}

/** The classification select of `column`. */
export function kindOf(page: Page, column: string): Locator {
  return classification(page).getByRole("combobox", { name: `${column} 的分類`, exact: true });
}

/** Fills step one with `files`, 分類 › 單一標籤 and 單一項目, and enters 「欄位分類」. */
export async function reachClassification(
  page: Page,
  taskName: string,
  ...files: UploadPayload[]
): Promise<void> {
  await nameField(page).fill(taskName);
  await upload(page, ...files);
  await page.getByRole("checkbox", { name: "分類" }).click();
  await page.getByRole("radio", { name: "單一標籤" }).click();
  await page.getByRole("radio", { name: "單一項目" }).click();
  await action(page, "下一步").click();
  await expect(page.getByRole("heading", { level: 2, name: "欄位分類" })).toBeFocused();
}

/** The button that shows `fileName` on 「欄位分類」, with what is still missing in it. */
export function classificationFile(page: Page, fileName: string): Locator {
  return page.getByTestId("classification-file").filter({ hasText: fileName });
}

/** The personal data review of `fileName`. */
export function reviewOf(page: Page, fileName: string): Locator {
  return classification(page).getByRole("region", { name: `個資審查：${fileName}`, exact: true });
}

/** Attaches the supporting document of the shown file's review. */
export async function attachEvidence(page: Page, name: string, buffer: Buffer): Promise<void> {
  await page
    .getByTestId("review-evidence-input")
    .setInputFiles({ name, mimeType: "application/pdf", buffer });
}

/**
 * On 「欄位分類」: makes every column still open public and fills in every review
 * still empty, file by file; what a journey has chosen itself is kept.
 */
export async function completeClassification(page: Page): Promise<void> {
  const files = classification(page)
    .getByRole("group", { name: "資料集", exact: true })
    .getByRole("button");
  await expect(files.first()).toBeVisible();
  for (const file of await files.all()) {
    await file.click();
    for (const select of await classification(page).getByRole("combobox").all()) {
      if ((await select.inputValue()) === "") await select.selectOption({ label: "可公開" });
    }
    const basis = classification(page).getByRole("textbox", { name: "審查依據" });
    if ((await basis.inputValue()) !== "") continue;
    await classification(page).getByRole("radio", { name: "有，上傳前已經去識別化" }).check();
    await basis.fill("編造的資料，沒有真實個資。");
  }
}

/** From step one: through 「欄位分類」, filled in, to 「標記設定檔」. */
export async function toLabelConfig(page: Page): Promise<void> {
  await action(page, "下一步").click();
  await expect(page.getByRole("heading", { level: 2, name: "欄位分類" })).toBeFocused();
  await completeClassification(page);
  await action(page, "下一步").click();
  await expect(page.getByRole("heading", { level: 2, name: "標記設定檔" })).toBeFocused();
}

/** The output type chips to tick, by category. */
export type Chips = [category: string, kind: "radio" | "checkbox", ...types: string[]][];

/** Fills step one with `files` and `chips` (single item) and enters the label settings. */
export async function reachLabelConfig(
  page: Page,
  chips: Chips,
  ...files: UploadPayload[]
): Promise<void> {
  await nameField(page).fill("標記設定旅程");
  await upload(page, ...files);
  for (const [category, kind, ...types] of chips) {
    await page.getByRole("checkbox", { name: category, exact: true }).click();
    for (const type of types) await page.getByRole(kind, { name: type, exact: true }).click();
  }
  await page.getByRole("radio", { name: "單一項目" }).click();
  await toLabelConfig(page);
}

/** On the label settings, uploads `config` as the settings file and applies it with 「儲存」. */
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
