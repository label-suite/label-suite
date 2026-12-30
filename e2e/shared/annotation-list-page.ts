/**
 * Tasks, locators and steps the annotation list journeys share
 * (annotation-list-shell tasks 9.1 to 9.5). A task is made the way the
 * product makes it: a real draft with a real dataset, a team, and a trial round
 * really published; only the work the annotators did (`submitWork`) is written
 * into the database. The annotators' own session reads the list. The names are
 * made up and hold no answer (Hard Rule 6). Waits are web-first assertions or
 * expect.poll; there is no fixed sleep.
 */
import type { Browser, BrowserContext, Locator, Page } from "@playwright/test";

import type { TestAccount } from "./accounts.ts";
import { expect } from "./fixtures/index.ts";
import { signIn } from "./fixtures/roles.ts";
import {
  OUTPUT_COLUMN,
  SINGLE_OUTPUT,
  apiOrigin,
  createConfiguredTask,
  createDatasetTask,
  dataOf,
  type TaskPayload,
} from "./task-settings.ts";
import { runHelper, type TestTask } from "./tasks.ts";
import { addTeam, publishRound, type Team, type TeamOptions } from "./trial-rounds.ts";

export const LIST_PATH = "/annotation/annotation-list";
export const ENTRY_QUERY = "?entry=nav";
export const NOT_FOUND_TITLE = "找不到這個任務";
export const NOT_SELECTED_TITLE = "尚未選擇任務";
export const EMPTY_PICKER_TITLE = "目前沒有可處理的標記任務";
export const NO_DATA = "目前尚無資料。";
export const NO_MATCH = "找不到符合條件的資料。";
export const DESKTOP = { width: 1440, height: 900 };
export const TABLET = { width: 768, height: 1024 };
export const PHONE = { width: 375, height: 812 };

/** The role and stage an address names. */
export interface Context {
  /** The task. */
  taskId: string;
  /** The acting role; the annotator by default. */
  role?: "annotator" | "reviewer";
  /** The annotation stage; the dry run by default. */
  runType?: "dry_run" | "official_run";
  /** More query, such as `&page=2`. */
  more?: string;
}

/** The list's address for a context, with `role` and `run_type` written in full. */
export function listAddress({
  taskId,
  role = "annotator",
  runType = "dry_run",
  more = "",
}: Context): string {
  return `${LIST_PATH}?task_id=${taskId}&role=${role}&run_type=${runType}${more}`;
}

/** A published task and the people in it. */
export interface PublishedTask {
  /** The task. */
  task: TestTask;
  /** Its annotators, reviewer and arbiter. */
  team: Team;
}

/**
 * The marks a `marked` dataset has in its protected, its answer and its public columns.
 * A split has only the platform's own words, so its column's name is the mark, and each
 * record of the test part has one more in its protected value.
 */
export const DATASET_MARKS = {
  protected: "PROTMARK-",
  answer: "ANSWERMARK-",
  public: "PUBMARK-",
  split: "CANARY-SPLIT-c91e",
  testItem: "CANARY-TESTITEM-",
} as const;

/** True when the `n`-th record of a `marked` dataset, from 1, is in the test part: every second is. */
export function isTestRecord(n: number): boolean {
  return n % 2 === 0;
}

/**
 * Creates a draft whose every record has a mark of its own in a public, a protected and an
 * answer column, and is in the test part or not by its split column.
 */
function createMarkedTask(page: Page, payload: TaskPayload): Promise<TestTask> {
  const records = Array.from({ length: payload.datasetRecordCount }, (_, index) => {
    const n = String(index + 1);
    const columns = Object.entries(payload.fieldRoles).map(([name, role]) => [
      name,
      role === "output" ? null : `${DATASET_MARKS.public}${n} 第 ${n} 句範例文字`,
    ]);
    return {
      ...Object.fromEntries(columns),
      pii_note: `${DATASET_MARKS.protected}${n}${isTestRecord(index + 1) ? ` ${DATASET_MARKS.testItem}${n}` : ""}`,
      kept_answer: `${DATASET_MARKS.answer}${n}`,
      [DATASET_MARKS.split]: isTestRecord(index + 1) ? "test" : "train",
    };
  });
  return createDatasetTask(page, payload, records, {
    answer: "kept_answer",
    other: "pii_note",
    split: DATASET_MARKS.split,
  });
}

/**
 * Creates a task with a dataset of `samples` items and a team, and publishes its
 * first trial round, as the project leader signed in on `leaderPage`. The round
 * lists every item; each annotator gets a slot for them.
 */
export async function publishedTask(
  leaderPage: Page,
  samples = 10,
  payload: Partial<TaskPayload> = {},
  team: TeamOptions = {},
  alsoAnnotating: readonly TestAccount[] = [],
  marked = false,
): Promise<PublishedTask> {
  const create = marked ? createMarkedTask : createConfiguredTask;
  const task = await create(leaderPage, { ...SINGLE_OUTPUT, ...payload, samplingValue: samples });
  return publishTo(leaderPage, task, team, alsoAnnotating);
}

/** Gives a draft a team and publishes its first trial round. */
async function publishTo(
  leaderPage: Page,
  task: TestTask,
  team: TeamOptions = {},
  alsoAnnotating: readonly TestAccount[] = [],
): Promise<PublishedTask> {
  const people = await addTeam(leaderPage, task.id, team);
  // A person who annotates two tasks: added as an annotator before the round is published.
  if (alsoAnnotating.length > 0) {
    runHelper([
      "add-members",
      "--task",
      task.id,
      ...alsoAnnotating.flatMap((each) => ["--member", `${each.email}:annotator`]),
    ]);
  }
  await publishRound(leaderPage, task.id);
  return { task, team: people };
}

/**
 * As {@link publishedTask}, with an item for each of `texts` but one: its only input. A
 * round is always smaller than its dataset, and which one stays out is drawn, so a
 * journey gives every kind of text it needs at least twice. The records have no `id`,
 * so the list numbers them from 1.
 */
export async function publishedTexts(
  leaderPage: Page,
  texts: readonly string[],
): Promise<PublishedTask> {
  const payload = {
    ...SINGLE_OUTPUT,
    fieldRoles: { message: "input", [OUTPUT_COLUMN]: "output" } as const,
    datasetRecordCount: texts.length,
    samplingValue: texts.length - 1,
  };
  const records = texts.map((message) => ({ message, [OUTPUT_COLUMN]: null }));
  return publishTo(leaderPage, await createDatasetTask(leaderPage, payload, records));
}

/** The sidebar's link to the annotation module, once it is drawn as a link. */
export function annotationLink(page: Page): Locator {
  return page.locator(`nav[aria-label="主導覽"] a[href="${LIST_PATH}${ENTRY_QUERY}"]`);
}

/** A second browser context signed in as `account`: another person, with a session of her own. */
export async function signedInPerson(
  browser: Browser,
  account: TestAccount,
  viewport = DESKTOP,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ locale: "zh-TW", viewport });
  const page = await context.newPage();
  await signIn(page, account);
  return { context, page };
}

/** Opens `address` and waits for the page's own heading. */
export async function openAnnotationList(page: Page, address: string): Promise<void> {
  await page.goto(address);
  await expect(heading(page)).toBeVisible();
}

/** The page's heading. */
export function heading(page: Page): Locator {
  return page.getByRole("heading", { level: 1, name: "標記清單", exact: true });
}

/** The breadcrumb. */
export function trail(page: Page): Locator {
  return page.getByRole("navigation", { name: "頁面路徑" });
}

/** The task information card. */
export function infoCard(page: Page): Locator {
  return page.getByRole("region", { name: "任務資訊" });
}

/** The list's table. */
export function listTable(page: Page): Locator {
  return page.getByRole("table", { name: "標記清單", exact: true });
}

/** The body rows of the list's table. */
export function listRows(page: Page): Locator {
  return listTable(page).locator("tbody tr");
}

/**
 * Opens the list of a context and waits until it shows what the platform lists for `page`'s
 * person, each item by its id. The rows are there before that: placeholders stand in their
 * places while it is read.
 */
export async function openListed(page: Page, context: Context): Promise<void> {
  // First, because finding out where the API answers may lead the page somewhere else.
  const { items } = await readItems(page, context);
  expect(items.length).toBeGreaterThan(0);
  await openAnnotationList(page, listAddress(context));
  await expect(listRows(page)).toContainText(items.map(({ sampleId }) => sampleId));
}

/** The annotator's filter row. */
export function filterRow(page: Page): Locator {
  return page.getByRole("search", { name: "標記清單搜尋與篩選", exact: true });
}

/** The filter of the completion state. */
export function statusFilter(page: Page): Locator {
  return filterRow(page).getByRole("combobox", { name: "依完成狀態篩選" });
}

/** The search box. */
export function searchBox(page: Page): Locator {
  return filterRow(page).getByRole("searchbox");
}

/** The tasks to pick. */
export function picker(page: Page): Locator {
  return page.getByRole("region", { name: "可挑的任務" });
}

/** The page bar. */
export function pageBar(page: Page): Locator {
  return page.getByRole("navigation", { name: "分頁", exact: true });
}

/** The annotation task as `getAnnotationTask` answers `page`'s person. */
export async function readTaskCard(
  page: Page,
  { taskId, role = "annotator", runType = "dry_run" }: Context,
): Promise<{
  itemCount: number | null;
  resumeDatasetItemId: string | null;
  workStats: { completionRate: number; submittedToday: number; allSubmitted: boolean } | null;
  cycleNo: number | null;
  roundNo: number | null;
}> {
  const response = await page
    .context()
    .request.get(
      `${await apiOrigin(page)}/api/v1/tasks/${taskId}/acting-roles/${role}/annotation-task?runType=${runType}`,
    );
  return (await dataOf(response)) as Awaited<ReturnType<typeof readTaskCard>>;
}

/** One row of the list as `listAnnotationItems` answers `page`'s person. */
export interface ListedItem {
  /** The platform id of the item. */
  datasetItemId: string;
  /** The id as shown. */
  sampleId: string;
  /** The completion state. */
  status: "submitted" | "saved" | "pending";
  /** When it was submitted, or null. */
  submittedAt: string | null;
  /** The text it is summed up by. */
  summary: string;
}

/** The first `limit` rows of the list as `page`'s person is answered. */
export async function readItems(
  page: Page,
  { taskId, role = "annotator", runType = "dry_run" }: Context,
  limit = 100,
): Promise<{ total: number; items: ListedItem[] }> {
  const response = await page
    .context()
    .request.get(
      `${await apiOrigin(page)}/api/v1/tasks/${taskId}/acting-roles/${role}/annotation-items?runType=${runType}&limit=${String(limit)}`,
    );
  return (await dataOf(response)) as { total: number; items: ListedItem[] };
}
