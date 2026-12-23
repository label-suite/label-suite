/**
 * Locators, addresses and reads the annotation workspace journeys share
 * (annotation-workspace-open tasks 8.1 to 8.6). The task, the team, the list's
 * page and signing in as another person come from annotation-list-page.ts; what
 * an annotator is given is read through the workspace's own endpoints with her
 * session. Nothing here reads an answer (Hard Rule 6). Waits are web-first
 * assertions; there is no fixed sleep.
 */
import type { Locator, Page } from "@playwright/test";

import { publishedTask, trail, type Context, type PublishedTask } from "./annotation-list-page.ts";
import { expect } from "./fixtures/index.ts";
import { OUTPUT_COLUMN, apiOrigin, dataOf, type TaskPayload } from "./task-settings.ts";
import type { TeamOptions } from "./trial-rounds.ts";

export const WORKSPACE_PATH = "/annotation/annotation-workspace";
export const READ_ONLY_NOTE = "目前只能閱讀題目，還不能作答。";
export const GUIDELINE_TEXT = "先讀完整句，再判斷。\n同一句有兩種意思時，以主要的為準。";

/**
 * What makes a question readable: `addDataset` writes the made-up sentences into the
 * column `text`, so it is the input, and the annotators have instructions.
 */
export const READABLE: Partial<TaskPayload> = {
  fieldRoles: { text: "input", [OUTPUT_COLUMN]: "output" },
  annotatorGuidelineText: GUIDELINE_TEXT,
};

/** What {@link readableTask} may change. */
export interface ReadableTaskOptions {
  /** How many items the round lists; 10 by default. */
  samples?: number;
  /** More of the task's payload. */
  payload?: Partial<TaskPayload>;
  /** The team; two annotators, a reviewer and an arbiter by default. */
  team?: TeamOptions;
  /** The records carry `DATASET_MARKS`. */
  marked?: boolean;
}

/** `publishedTask` with sentences the workspace really shows. */
export function readableTask(
  leaderPage: Page,
  { samples = 10, payload = {}, team = {}, marked = false }: ReadableTaskOptions = {},
): Promise<PublishedTask> {
  return publishedTask(leaderPage, samples, { ...READABLE, ...payload }, team, [], marked);
}

/** The workspace's address for an item, with `role` and `run_type` written in full. */
export function workspaceAddress(
  { taskId, role = "annotator", runType = "dry_run", more = "" }: Context,
  itemId: string,
): string {
  return `${WORKSPACE_PATH}?task_id=${taskId}&sample_id=${itemId}&role=${role}&run_type=${runType}${more}`;
}

/** The item in the page's address. */
export function sampleInAddress(page: Page): string | null {
  return new URL(page.url()).searchParams.get("sample_id");
}

/** The left column. */
export function sampleColumn(page: Page): Locator {
  return page.getByRole("navigation", { name: "標記清單", exact: true });
}

/** The loaded rows of the left column. */
export function sampleRows(page: Page): Locator {
  return sampleColumn(page).getByTestId("ws-sample-item");
}

/** The row of the item in the address. */
export function currentRow(page: Page): Locator {
  return sampleColumn(page).locator('[aria-current="true"]');
}

/** The row at a place, from 1. */
export function rowAt(page: Page, position: number): Locator {
  return sampleRows(page).filter({
    has: page.getByTestId("ws-sample-position").getByText(String(position), { exact: true }),
  });
}

/** The question card. */
export function questionCard(page: Page): Locator {
  return page.getByTestId("ws-question-card");
}

/** The whole text of the question's fields. */
export function questionText(page: Page): Locator {
  return questionCard(page).getByTestId("ws-field-text");
}

/** 「上一筆」. */
export function previousButton(page: Page): Locator {
  return page.getByRole("button", { name: "上一筆", exact: true });
}

/** 「下一筆」. */
export function nextButton(page: Page): Locator {
  return page.getByRole("button", { name: "下一筆", exact: true });
}

/** 「3 / 10 已送出」. */
export function progressText(page: Page): Locator {
  return page.getByTestId("ws-progress-text");
}

/** 「說明與檔案」 beside the question; it is not there on a phone. */
export function guidelineColumn(page: Page): Locator {
  return page.getByRole("complementary", { name: "說明與檔案", exact: true });
}

/** 「說明與檔案」 on a phone. */
export function guidelineDrawer(page: Page): Locator {
  return page.getByTestId("ws-guideline-drawer");
}

/** The handle of the phone's drawer. */
export function drawerHandle(page: Page): Locator {
  return page.getByTestId("ws-guideline-mobile-drawer-handle");
}

/** The breadcrumb's level at `index`, from 0. */
export function crumb(page: Page, index: number): Locator {
  return trail(page).locator('li:not([role="presentation"])').nth(index);
}

/** Expects the workspace to stand at a place: the breadcrumb, the current row and the question. */
export async function expectPlace(page: Page, position: number, total: number): Promise<void> {
  await expect(crumb(page, 2)).toHaveText(`樣本 ${String(position)} / ${String(total)}`);
  await expect(currentRow(page).getByTestId("ws-sample-position")).toHaveText(String(position));
  await expect(questionText(page).first()).toBeVisible();
}

/** Opens `address` and waits for the question of the item. */
export async function openWorkspace(page: Page, address: string): Promise<void> {
  await page.goto(address);
  await expect(questionText(page).first()).toBeVisible();
  await expect(currentRow(page)).toBeVisible();
}

/** The workspace as `getAnnotationWorkspace` answers `page`'s person. */
export interface WorkspaceFrame {
  /** The task's name. */
  taskName: string;
  /** How many items are hers. */
  itemCount: number;
  /** How many of them she has submitted. */
  submittedCount: number;
  /** The annotators' instructions. */
  guidelineText: string;
  /** The item that would be opened. */
  currentItem: { datasetItemId: string; position: number } | null;
}

/** One item of the person's own share as `listAnnotationWorkspaceItems` answers. */
export interface OwnItem {
  /** The platform id of the item. */
  datasetItemId: string;
  /** Its place in her own share, from 1. */
  position: number;
  /** The completion state. */
  status: "submitted" | "saved" | "pending";
  /** The summary, or null. */
  summary: string | null;
}

/** Reads one of the workspace's endpoints as `page`'s person. */
async function read(
  page: Page,
  { taskId, role, runType }: Context,
  rest: string,
): Promise<unknown> {
  const response = await page
    .context()
    .request.get(
      `${await apiOrigin(page)}/api/v1/tasks/${taskId}/acting-roles/${role ?? "annotator"}/${rest}runType=${runType ?? "dry_run"}`,
    );
  return dataOf(response);
}

/** What the workspace says of her share, asked about `itemId` or about none. */
export async function readWorkspace(
  page: Page,
  context: Context,
  itemId?: string,
): Promise<WorkspaceFrame> {
  const asked = itemId === undefined ? "" : `datasetItemId=${itemId}&`;
  return (await read(page, context, `annotation-workspace?${asked}`)) as WorkspaceFrame;
}

/** Her own items, in order; the first 100. */
export async function readOwnItems(page: Page, context: Context): Promise<OwnItem[]> {
  const answer = await read(page, context, "annotation-workspace-items?limit=100&");
  return (answer as { items: OwnItem[] }).items;
}
