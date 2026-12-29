/**
 * Review units that are really there, and the steps of who reviews them
 * (annotation-review-unit task 9.1). The task is made and published as the
 * product does it, the annotators submit through the platform, and the platform
 * hands the units out; the one reviewer of a team without an arbiter gets all.
 * A review is sent on the screen or through the platform; only a unit that goes to
 * somebody else is written by shared/task_db.py. Every answer is made up and says
 * nothing about a ground truth (Hard Rule 6). Waits are web-first assertions or
 * expect.poll; there is no fixed sleep.
 */
import type { Browser, Locator, Page } from "@playwright/test";

import type {
  AnnotationOutputData,
  ReviewSubmissionData,
  ReviewSubmissionRequest,
  ReviewWorkspaceUnitContentData,
  ReviewWorkspaceUnitData,
} from "../../frontend/src/api/generated/label-suite.schemas.ts";

import type { TestAccount } from "./accounts.ts";
import { answeringTask, questions, type AnsweringTask } from "./annotation-answering.ts";
import {
  DESKTOP,
  signedInPerson,
  type Context,
  type PublishedTask,
} from "./annotation-list-page.ts";
import { answersTo, submitAnswer } from "./annotation-submission.ts";
import { readOwnItems, workspaceAddress } from "./annotation-workspace-page.ts";
import { expect } from "./fixtures/index.ts";
import {
  apiOrigin,
  csrfOf,
  dataOf,
  readSettings,
  settingsApi,
  type FilePart,
} from "./task-settings.ts";
import { runHelper } from "./tasks.ts";
import { write } from "./trial-rounds.ts";

/** The interface languages. */
export const LANGUAGES = ["zh-TW", "en"] as const;
/** An interface language. */
export type Language = (typeof LANGUAGES)[number];
/** The annotation stage. */
type RunType = NonNullable<Context["runType"]>;
/** One of the three decisions. */
export type Decision = "approve" | "modify" | "bypass";

/** What a task to review is made of; one record more than its round lists. */
export interface ReviewTask extends Omit<AnsweringTask, "records"> {
  /** How many items the round lists; 2 by default. */
  items?: number;
  /** The records, when not the usual sentence; one of them stays out of the round. */
  records?: AnsweringTask["records"];
  /** What an annotator, from 0, answers to an item, from 1; an answer to every output type by default. */
  answers?: (annotator: number, position: number) => AnnotationOutputData[];
  /** How many of the annotators submit; all of them by default. */
  submitting?: number;
  /** How long each of them looked at each item; not known by default. */
  leadTimeMs?: number;
}

/** A task whose annotators have all submitted, and its reviewer. */
export interface ReviewedTask extends PublishedTask {
  /** The reviewer's page, signed in. */
  page: Page;
  /** His units in the order of his column. */
  units: ReviewWorkspaceUnitData[];
}

/** Submits every item an annotator has, through the platform and with a session of her own. */
export async function submitAll(
  browser: Browser,
  taskId: string,
  annotator: TestAccount,
  answers: (position: number) => AnnotationOutputData[],
  leadTimeMs: number | null = null,
): Promise<void> {
  const { context, page } = await signedInPerson(browser, annotator);
  for (const { datasetItemId, position } of await readOwnItems(page, { taskId })) {
    await submitAnswer(page, { taskId }, datasetItemId, answers(position), leadTimeMs);
  }
  await context.close();
}

/**
 * Makes a task, has each annotator submit all of it, and signs its reviewer in.
 * The team has no arbiter unless one is asked for, so every unit is his.
 */
export async function reviewTask(
  browser: Browser,
  leaderPage: Page,
  {
    items = 2,
    records = questions(items + 1),
    answers,
    leadTimeMs,
    submitting,
    ...task
  }: ReviewTask,
  viewport = DESKTOP,
): Promise<ReviewedTask> {
  const made = await answeringTask(leaderPage, {
    ...task,
    records,
    team: { arbiter: false, ...task.team },
  });
  const answer = answers ?? (() => answersTo(task.outputs));
  for (const [index, annotator] of made.team.annotators.slice(0, submitting).entries()) {
    await submitAll(
      browser,
      made.task.id,
      annotator,
      (position) => answer(index, position),
      leadTimeMs,
    );
  }
  const { page } = await signedInPerson(browser, made.team.reviewer, viewport);
  return { ...made, page, units: await readUnits(page, made.task.id) };
}

/** Reads one of a reviewer's endpoints as `page`'s person. */
async function read(
  page: Page,
  taskId: string,
  rest: string,
  runType: RunType = "dry_run",
): Promise<unknown> {
  const response = await page
    .context()
    .request.get(
      `${await apiOrigin(page)}/api/v1/tasks/${taskId}/acting-roles/reviewer/review-workspace-units${rest}runType=${runType}`,
    );
  return dataOf(response);
}

/** The units of the reviewer signed in on `page` in a stage, the first 100. */
export async function readUnits(
  page: Page,
  taskId: string,
  runType: RunType = "dry_run",
): Promise<ReviewWorkspaceUnitData[]> {
  const found = await read(page, taskId, "?limit=100&", runType);
  return (found as { items: ReviewWorkspaceUnitData[] }).items;
}

/** One unit of a stage as the platform gives it to the reviewer signed in on `page`, with his draft. */
export async function readUnit(
  page: Page,
  taskId: string,
  unitId: string,
  runType?: RunType,
): Promise<ReviewWorkspaceUnitContentData> {
  return (await read(page, taskId, `/${unitId}?`, runType)) as ReviewWorkspaceUnitContentData;
}

/** What is saved of his decisions on a unit: each output type's key with its decision. */
export async function savedDecisions(
  page: Page,
  taskId: string,
  unitId: string,
  runType?: RunType,
): Promise<Record<string, string>> {
  const { draft } = await readUnit(page, taskId, unitId, runType);
  return Object.fromEntries(
    (draft?.decisions ?? []).map(({ outputType, decision }) => [outputType, decision]),
  );
}

/** The unit at a place of his column, from 1. */
export function unitAt(units: readonly ReviewWorkspaceUnitData[], position: number) {
  const found = units[position - 1];
  if (found === undefined) throw new Error(`he has no unit ${String(position)}`);
  return found;
}

/** Hands a unit nobody has reviewed to another reviewer of the task. */
export function giveUnit(taskId: string, unitId: string, to: TestAccount): void {
  runHelper(["give-unit", "--task", taskId, "--unit", unitId, "--to", to.email]);
}

/**
 * Sends a review of a unit through the platform, as the reviewer signed in on
 * `page`, whose it is: 「通過」 for everything settles it, and 「無法裁決」 for the
 * first output type leaves it in dispute.
 */
export async function sendReview(
  page: Page,
  taskId: string,
  unitId: string,
  state: ReviewSubmissionData["state"],
  runType: RunType = "dry_run",
): Promise<ReviewSubmissionData> {
  const { answer, reviewRevision } = await readUnit(page, taskId, unitId, runType);
  if (reviewRevision === null) throw new Error("he cannot review this unit");
  const body: ReviewSubmissionRequest = {
    answerRevision: answer.revision,
    reviewRevision,
    startedAt: new Date().toISOString(),
    leadTimeMs: null,
    outputs: answer.outputs.map(({ outputType, value, bypassed, bypassReason }, index) => ({
      ...{ outputType, value, bypassed, bypassReason, reason: "" },
      decision: state === "disputed" && index === 0 ? "bypass" : "accept",
    })),
  };
  const path = `/api/v1/tasks/${taskId}/acting-roles/reviewer/review-workspace-units/${unitId}/review-submission?runType=${runType}`;
  const sent = (await write(page, "PUT", path, body, 200)) as ReviewSubmissionData;
  expect(sent.state).toBe(state);
  return sent;
}

/** Approves every unit of a stage that waits for the reviewer signed in on `page`. */
export async function reviewRound(page: Page, taskId: string, runType?: RunType): Promise<void> {
  for (const { unitId, state } of await readUnits(page, taskId, runType)) {
    if (state === "pending") await sendReview(page, taskId, unitId, "finalized", runType);
  }
}

/** The instructions of one group of people. */
export interface Guide {
  /** The text. */
  text: string;
  /** The one file. */
  file: FilePart;
}

/** Gives a draft its instructions for annotators and for reviewers, through the settings API. */
export async function storeGuides(
  leaderPage: Page,
  taskId: string,
  { annotator, reviewer }: { annotator: Guide; reviewer: Guide },
): Promise<void> {
  const { revision } = (await readSettings(leaderPage, taskId)) as { revision: string };
  const form = new FormData();
  form.append(
    "payload",
    JSON.stringify({
      revision,
      annotatorGuidelineText: annotator.text,
      reviewerGuidelineText: reviewer.text,
      keptAnnotatorAttachments: [],
      keptReviewerAttachments: [],
      forceGuideline: false,
    }),
  );
  for (const [field, { file }] of [
    ["annotatorAttachments", annotator],
    ["reviewerAttachments", reviewer],
  ] as const) {
    const { name, mimeType, buffer } = file;
    form.append(field, new File([new Uint8Array(buffer)], name, { type: mimeType }));
  }
  const saved = await leaderPage
    .context()
    .request.put(`${await apiOrigin(leaderPage)}${settingsApi(taskId, "task-guideline")}`, {
      headers: { "X-CSRF-Token": await csrfOf(leaderPage) },
      multipart: form,
    });
  await dataOf(saved);
}

/** The address of a unit. */
export function unitAddress(
  taskId: string,
  { sample, annotator }: Pick<ReviewWorkspaceUnitData, "sample" | "annotator">,
  more = "",
  runType: RunType = "dry_run",
): string {
  return workspaceAddress(
    { taskId, role: "reviewer", runType, more: `&annotator_id=${annotator.annotatorId}${more}` },
    sample.datasetItemId,
  );
}

/** Opens a unit that can be reviewed by its address, and waits until it is there. */
export async function openUnit(
  page: Page,
  taskId: string,
  unit: ReviewWorkspaceUnitData,
): Promise<void> {
  await page.goto(unitAddress(taskId, unit));
  await expectUnit(page, unit);
}

/** Expects a unit that can be reviewed to be on the page, in the address and in the column. */
export async function expectUnit(page: Page, unit: ReviewWorkspaceUnitData): Promise<void> {
  await expect(currentUnit(page)).toHaveAttribute("data-unit-id", unit.unitId);
  await expect(reviewCards(page).first()).toBeVisible();
  const { searchParams } = new URL(page.url());
  expect(searchParams.get("sample_id")).toBe(unit.sample.datasetItemId);
  expect(searchParams.get("annotator_id")).toBe(unit.annotator.annotatorId);
}

/** The rows of his column. */
export function unitRows(page: Page): Locator {
  return page.getByTestId("ws-unit-item");
}

/** The row of one unit. */
export function unitRow(page: Page, unitId: string): Locator {
  return page.locator(`[data-testid="ws-unit-item"][data-unit-id="${unitId}"]`);
}

/** The row of the unit in the address. */
export function currentUnit(page: Page): Locator {
  return page.locator('[data-testid="ws-unit-item"][aria-current="true"]');
}

/** The breadcrumb's third level, in either language. */
export function unitCrumb(page: Page): Locator {
  return page.getByTestId("entry-breadcrumb").locator('[aria-current="page"]');
}

/** The cards of a unit, one for each output type or for two that go together. */
export function reviewCards(page: Page): Locator {
  return page.getByTestId("ws-review-card");
}

/** The three buttons of an output type, by its name in the interface language. */
export function decisionGroup(page: Page, name: string): Locator {
  return page
    .getByTestId("ws-decision-row")
    .getByRole("group", { name: new RegExp(`^${name}[，,]`) });
}

/** One of the three buttons of an output type. */
export function decisionButton(page: Page, name: string, decision: Decision): Locator {
  return decisionGroup(page, name).getByTestId(`ws-decision-${decision}`);
}

/** Expects what is decided on an output type; null for nothing. */
export async function expectDecision(
  page: Page,
  name: string,
  decision: Decision | null,
): Promise<void> {
  for (const each of ["approve", "modify", "bypass"] as const) {
    const isChosen = String(each === decision);
    await expect(decisionButton(page, name, each)).toHaveAttribute("aria-pressed", isChosen);
  }
}

/** The controls the answer is corrected with, in the card at `index`. */
export function correction(page: Page, index = 0): Locator {
  return reviewCards(page).nth(index).getByTestId("ws-correction");
}

/** The one line above the row at the bottom; it is there when a decision was not saved. */
export function draftNote(page: Page): Locator {
  return page.getByTestId("ws-action-note");
}

/** Decides on an output type; a decision that is made already is not taken back by a second press. */
export async function decide(page: Page, name: string, decision: Decision): Promise<void> {
  const button = decisionButton(page, name, decision);
  if ((await button.getAttribute("aria-pressed")) !== "true") await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
}

/** 「送出審核」. */
export function sendButton(page: Page): Locator {
  return page.getByTestId("ws-review-submit-btn");
}

/** What sending now would do, left of the button. */
export function consequence(page: Page): Locator {
  return page.getByTestId("ws-review-submit-consequence");
}

/** The card of a settled unit. */
export function finalCard(page: Page): Locator {
  return page.getByTestId("ws-review-finalized-card");
}

/** The card of the review he sent of a unit in dispute. */
export function ownReviewCard(page: Page): Locator {
  return page.getByTestId("ws-review-submitted-card");
}
