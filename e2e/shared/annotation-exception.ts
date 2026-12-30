/**
 * Exceptions and the project leader who settles them (final-exceptions task 9.1).
 * An exception is what is left when an arbiter really ruled 「兩者皆非」 on a dispute
 * a reviewer really sent, and it is settled on the screen or through the platform
 * with a project leader's own session: nothing here is written into the database.
 * Every answer is made up and says nothing about a ground truth (Hard Rule 6). Waits
 * are web-first assertions; there is no fixed sleep.
 */
import type { Browser, Locator, Page } from "@playwright/test";

import type {
  AnnotationOutputData,
  ExceptionCustomAnswerRequest,
  ExceptionItemContentData,
  ExceptionItemData,
  ExceptionResolutionData,
  ExceptionResolutionRequest,
  ItemRulingRequest,
  ReviewWorkspaceUnitData,
} from "../../frontend/src/api/generated/label-suite.schemas.ts";

import {
  addArbiter,
  sendCorrected,
  sendRuling,
  type Corrections,
} from "./annotation-arbitration.ts";
import { questions } from "./annotation-answering.ts";
import { signedInPerson, type Context, type PublishedTask } from "./annotation-list-page.ts";
import {
  readUnit,
  readUnits,
  reviewRound,
  reviewTask,
  type ReviewTask,
} from "./annotation-review.ts";
import { answersTo, submitAnswer } from "./annotation-submission.ts";
import { WORKSPACE_PATH, readOwnItems } from "./annotation-workspace-page.ts";
import type { TestAccount } from "./accounts.ts";
import { expect } from "./fixtures/index.ts";
import { apiOrigin, dataOf, useOrigin } from "./task-settings.ts";
import { setSampling, startOfficialRun, write } from "./trial-rounds.ts";

/** The annotation stage. */
export type RunType = NonNullable<Context["runType"]>;
/** One of the four decisions. */
export type Action = ExceptionResolutionRequest["action"];
type Choice = NonNullable<ItemRulingRequest["choice"]>;

/** The decisions, by the letters of their test ids. */
const ACTIONS = {
  annotator: "adopt_annotator",
  reviewer: "adopt_reviewer",
  custom: "custom_answer",
  exclude: "exclude_from_dataset",
} as const satisfies Record<Action, string>;

/** How many items the trial round of a task that goes on to the official run lists. */
const TRIAL_ITEMS = 2;

/** What a task with units to dispute is made of. */
export interface ExceptionTask extends Omit<ReviewTask, "answers" | "submitting" | "leadTimeMs"> {
  /** The stage its units are in. */
  runType: RunType;
  /** What an annotator answers; an answer to every output type by default. */
  answers?: () => AnnotationOutputData[];
  /** The names of more reviewers who arbitrate, and so are given nothing to review here. */
  others?: readonly string[];
}

/** A task whose annotators have submitted a stage, with everybody signed in. */
export interface DisputedTask extends PublishedTask {
  runType: RunType;
  /** The units of the stage, in the order of the reviewer's column. */
  units: ReviewWorkspaceUnitData[];
  reviewer: Page;
  arbiter: Page;
  /** The other arbiters. */
  others: Page[];
}

/** Signs somebody in whose page has loaded nothing of the API yet. */
async function person(browser: Browser, account: TestAccount, origin: string): Promise<Page> {
  const { page } = await signedInPerson(browser, account);
  useOrigin(page, origin);
  return page;
}

/**
 * Makes a task and takes it to the units of a stage. For the official run the
 * trial round is annotated and approved first, as its people do.
 *
 * @param leader The project leader's page.
 */
export async function disputedTask(
  browser: Browser,
  leader: Page,
  { runType, answers, items = 2, others: names = [], ...task }: ExceptionTask,
): Promise<DisputedTask> {
  const isOfficial = runType === "official_run";
  const accounts: TestAccount[] = [];
  const answer = answers ?? (() => answersTo(task.outputs));
  const total = items + (isOfficial ? TRIAL_ITEMS : 1);
  const { page, units, ...made } = await reviewTask(browser, leader, {
    ...task,
    ...{ items, answers: answer, records: task.records ?? questions(total) },
    team: { arbiter: true, ...task.team },
    beforeRound: async (draft, team) => {
      for (const name of names) accounts.push(await addArbiter(leader, draft, team, name));
      if (isOfficial) await setSampling(leader, draft.id, { samplingValue: TRIAL_ITEMS });
      await task.beforeRound?.(draft, team);
    },
  });
  const origin = await apiOrigin(leader);
  useOrigin(page, origin);
  if (isOfficial) {
    await reviewRound(page, made.task.id);
    await startOfficialRun(leader, made.task.id);
    const context = { taskId: made.task.id, runType };
    for (const account of made.team.annotators) {
      const hers = await person(browser, account, origin);
      for (const { datasetItemId } of await readOwnItems(hers, context))
        await submitAnswer(hers, context, datasetItemId, answer());
      await hers.context().close();
    }
  }
  const arbiters: Page[] = [];
  for (const account of [made.team.arbiter!, ...accounts])
    arbiters.push(await person(browser, account, origin));
  const [arbiter, ...others] = arbiters;
  return {
    ...{ ...made, runType, reviewer: page, arbiter: arbiter!, others },
    units: isOfficial ? await readUnits(page, made.task.id, runType) : units,
  };
}

/**
 * Leaves exceptions in a unit: the reviewer corrects it and the arbiter rules.
 *
 * @param made The task.
 * @param unit One of its units.
 * @param corrections What the reviewer sends instead of the annotator's answer.
 * @param choose What the arbiter chooses for an item, by its output type and place; 「兩者皆非」 by default.
 */
export async function leaveExceptions(
  made: DisputedTask,
  { unitId }: ReviewWorkspaceUnitData,
  corrections: Corrections,
  choose: (outputType: string, index: number) => Choice = () => "neither",
  reasons: { review?: string; ruling?: string } = {},
): Promise<void> {
  const { task, reviewer, arbiter, runType } = made;
  await sendCorrected(reviewer, task.id, unitId, corrections, {
    ...{ runType, reason: reasons.review ?? "" },
  });
  const { arbitration } = await readUnit(arbiter, task.id, unitId, runType);
  const choices = (arbitration?.items ?? []).map(({ outputType }, index) =>
    choose(outputType, index),
  );
  await sendRuling(arbiter, task.id, unitId, choices, { runType, reason: reasons.ruling ?? "" });
}

const itemsPath = (taskId: string, rest = "") =>
  `/api/v1/tasks/${taskId}/acting-roles/project_leader/exception-items${rest}`;

async function read(page: Page, path: string, query: string): Promise<unknown> {
  return dataOf(await page.context().request.get(`${await apiOrigin(page)}${path}?${query}`));
}

/** What is left of a stage, the first 100, as the platform lists it to the project leader on `page`. */
export async function readExceptions(
  page: Page,
  { task, runType }: Pick<DisputedTask, "task" | "runType">,
): Promise<ExceptionItemData[]> {
  const found = await read(page, itemsPath(task.id), `runType=${runType}&limit=100`);
  return (found as { items: ExceptionItemData[] }).items;
}

/**
 * Settles an exception through the platform, as the project leader signed in on
 * `page`, who has just read it.
 */
export async function resolve(
  page: Page,
  { task, runType }: Pick<DisputedTask, "task" | "runType">,
  { exceptionId }: Pick<ExceptionItemData, "exceptionId">,
  action: Action,
  customAnswer: ExceptionCustomAnswerRequest | null = null,
): Promise<ExceptionResolutionData> {
  const path = itemsPath(task.id, `/${exceptionId}`);
  const { resolutionRevision } = (await read(
    page,
    path,
    `runType=${runType}`,
  )) as ExceptionItemContentData;
  const body: ExceptionResolutionRequest = {
    ...{ resolutionRevision, action, customAnswer, reason: "" },
    ...{ startedAt: new Date().toISOString(), leadTimeMs: null },
  };
  const to = `${path}/exception-resolution?runType=${runType}`;
  return (await write(page, "PUT", to, body, 200)) as ExceptionResolutionData;
}

/** The address of a stage's exceptions, or of one of them. */
export function exceptionAddress(
  { task, runType }: Pick<DisputedTask, "task" | "runType">,
  exceptionId?: string,
): string {
  const one = exceptionId === undefined ? "" : `&exception_id=${exceptionId}`;
  return `${WORKSPACE_PATH}?task_id=${task.id}&role=project_leader&run_type=${runType}${one}`;
}

/** The exception in the page's address. */
export function exceptionInAddress(page: Page): string | null {
  return new URL(page.url()).searchParams.get("exception_id");
}

/** The card of the open exception. */
export function exceptionCard(page: Page): Locator {
  return page.getByTestId("ws-exception-pool");
}

/** Which item it is. */
export function exceptionName(page: Page): Locator {
  return exceptionCard(page).getByTestId("ws-exception-pool-item-name");
}

/** One of the four decisions. */
export function actionButton(page: Page, action: Action): Locator {
  return exceptionCard(page).getByTestId(`ws-exception-pool-action-${ACTIONS[action]}`);
}

/** Every decision that is offered. */
export function actionButtons(page: Page): Locator {
  return exceptionCard(page).locator('[data-testid^="ws-exception-pool-action-"]');
}

/** 「確認處置」. */
export function confirmButton(page: Page): Locator {
  return page.getByTestId("ws-exception-pool-confirm");
}

/** What the decision leads to. */
export function summary(page: Page): Locator {
  return page.getByTestId("ws-exception-pool-summary");
}

/** The box of his reason. */
export function dispositionReason(page: Page): Locator {
  return page.getByTestId("ws-exception-pool-reason");
}

/** The controls of an answer of his own. */
export function customAnswer(page: Page): Locator {
  return page.getByTestId("ws-exception-pool-custom-answer");
}

/** The rows of the left column. */
export function queueRows(page: Page): Locator {
  return page.getByTestId("ws-exception-queue-item");
}

/** The two buttons that move, whatever the language. */
export function moveButton(page: Page, to: "previous" | "next"): Locator {
  return page.getByTestId(to === "next" ? "ws-next-btn" : "ws-prev-btn");
}

/** Expects an exception to be open and ready to be decided on. */
export async function expectException(
  page: Page,
  { exceptionId }: Pick<ExceptionItemData, "exceptionId">,
): Promise<void> {
  await expect.poll(() => exceptionInAddress(page)).toBe(exceptionId);
  await expect(exceptionName(page)).toBeVisible();
  await expect(actionButton(page, "annotator")).toBeEnabled();
}

/** Opens one by its address. */
export async function openException(
  page: Page,
  made: Pick<DisputedTask, "task" | "runType">,
  exception: Pick<ExceptionItemData, "exceptionId">,
): Promise<void> {
  await page.goto(exceptionAddress(made, exception.exceptionId));
  await expectException(page, exception);
}

/** Decides without confirming. A press the page did not take while it was drawn is made again. */
export async function decideOn(page: Page, action: Action): Promise<void> {
  const button = actionButton(page, action);
  await expect(async () => {
    if ((await button.getAttribute("aria-pressed")) !== "true") await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true", { timeout: 1_000 });
  }).toPass();
}

/** Expects to be where the task's exception pool is. */
export async function expectAtPool(page: Page, taskId: string): Promise<void> {
  await expect(page).toHaveURL(
    (url) =>
      `${url.pathname}${url.search}${url.hash}` ===
      `/task-management/task-detail?task_id=${taskId}&tab=annotation-progress#final-exception-pool`,
  );
}
