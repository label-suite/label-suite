/**
 * Disputes and the people who rule on them (annotation-arbitration task 9.1).
 * A dispute is a review that was really sent, with another answer than the
 * annotator's, and a ruling is made on the screen or sent through the platform
 * with the arbiter's own session: nothing here is written into the database. An
 * arbiter is on the roster because the leader put him there. Every answer is made
 * up and says nothing about a ground truth (Hard Rule 6). Waits are web-first
 * assertions; there is no fixed sleep.
 */
import type { Locator, Page } from "@playwright/test";

import type {
  AnnotationOutputData,
  ItemRulingRequest,
  ReviewArbitrationRequest,
  ReviewSubmissionData,
  ReviewSubmissionRequest,
  ReviewWorkspaceUnitData,
} from "../../frontend/src/api/generated/label-suite.schemas.ts";

import { createAccount, type TestAccount } from "./accounts.ts";
import type { Context } from "./annotation-list-page.ts";
import { readUnit, unitAddress } from "./annotation-review.ts";
import { addRole } from "./annotation-submission.ts";
import { expect } from "./fixtures/index.ts";
import { storeRoster, write, type Team } from "./trial-rounds.ts";
import type { TestTask } from "./tasks.ts";

type RunType = NonNullable<Context["runType"]>;
/** One of the three choices. */
export type Choice = NonNullable<ItemRulingRequest["choice"]>;
/** The three choices, by the letters of their test ids. */
export const CHOICES = {
  annotator: "a",
  reviewer: "b",
  neither: "reject",
} as const satisfies Record<Choice, string>;

/**
 * Gives a draft one more reviewer who arbitrates, beside the arbiter of the team.
 *
 * @param leaderPage The project leader's page.
 * @param name What he is called; it has to differ from everybody else's.
 */
export async function addArbiter(
  leaderPage: Page,
  { id }: TestTask,
  team: Team,
  name: string,
): Promise<TestAccount> {
  const account = createAccount({ name });
  await addRole(leaderPage, id, account, "reviewer");
  await storeRoster(leaderPage, id, [...(team.arbiter === null ? [] : [team.arbiter]), account]);
  return account;
}

/** The path of what is written about a unit. */
function unitPath(taskId: string, unitId: string, action: string, runType: RunType): string {
  return `/api/v1/tasks/${taskId}/acting-roles/reviewer/review-workspace-units/${unitId}/${action}?runType=${runType}`;
}

/** Another answer than the annotator's to some output types; the others are approved. */
export type Corrections = Readonly<Record<string, AnnotationOutputData["value"]>>;

/**
 * Sends a review through the platform, as the reviewer signed in on `page`,
 * whose unit it is: with a correction the unit is in dispute, without any it is
 * settled. Sent once more, he has changed his mind.
 */
export async function sendCorrected(
  page: Page,
  taskId: string,
  unitId: string,
  corrections: Corrections,
  { reason = "", runType = "dry_run" }: { reason?: string; runType?: RunType } = {},
): Promise<ReviewSubmissionData> {
  const { answer, reviewRevision } = await readUnit(page, taskId, unitId, runType);
  if (reviewRevision === null) throw new Error("he cannot review this unit");
  const body: ReviewSubmissionRequest = {
    answerRevision: answer.revision,
    reviewRevision,
    startedAt: new Date().toISOString(),
    leadTimeMs: null,
    outputs: answer.outputs.map(({ outputType, value, bypassed, bypassReason }) => {
      const corrected = corrections[outputType];
      return corrected === undefined
        ? { outputType, value, bypassed, bypassReason, decision: "accept", reason: "" }
        : {
            ...{ outputType, value: corrected, bypassed: false, bypassReason: "" },
            ...{ decision: "modify" as const, reason },
          };
    }),
  };
  const path = unitPath(taskId, unitId, "review-submission", runType);
  return (await write(page, "PUT", path, body, 200)) as ReviewSubmissionData;
}

/**
 * Rules on a unit through the platform, as the arbiter signed in on `page`: one
 * choice for each item in dispute, in their order.
 */
export async function sendRuling(
  page: Page,
  taskId: string,
  unitId: string,
  choices: readonly Choice[],
  { reason = "", runType = "dry_run" }: { reason?: string; runType?: RunType } = {},
): Promise<ReviewSubmissionData> {
  const { arbitration, reviewRevision } = await readUnit(page, taskId, unitId, runType);
  if (arbitration === null || reviewRevision === null) throw new Error("he cannot rule on it");
  expect(arbitration.items).toHaveLength(choices.length);
  const body: ReviewArbitrationRequest = {
    reviewRevision,
    startedAt: new Date().toISOString(),
    leadTimeMs: null,
    items: arbitration.items.map(({ outputType, itemKey }, index) => ({
      ...{ outputType, itemKey, choice: choices[index] ?? null, reason },
    })),
  };
  const path = unitPath(taskId, unitId, "review-arbitration", runType);
  return (await write(page, "PUT", path, body, 200)) as ReviewSubmissionData;
}

/** The card where a unit is ruled on, or read once somebody has. */
export function arbitrationCard(page: Page): Locator {
  return page.getByTestId("ws-arbitration-card");
}

/** The items he can choose on. */
export function disputes(page: Page): Locator {
  return arbitrationCard(page).getByTestId("ws-arbitration-item");
}

/** One of the three choices of an item, from 0. */
export function choiceOf(page: Page, index: number, choice: Choice): Locator {
  return disputes(page).nth(index).getByTestId(`ws-arbitration-choose-${CHOICES[choice]}`);
}

/** 「送出仲裁」. */
export function rulingButton(page: Page): Locator {
  return page.getByTestId("ws-arbitration-submit");
}

/** What became of each item, wherever it is read. */
export function results(page: Page): Locator {
  return page.locator(
    "[data-testid=ws-arbitration-finalized], [data-testid=ws-arbitration-awaiting]",
  );
}

/** Opens a unit he can rule on by its address, and waits until its items are there. */
export async function openDispute(
  page: Page,
  taskId: string,
  unit: ReviewWorkspaceUnitData,
  runType: RunType = "dry_run",
): Promise<void> {
  await page.goto(unitAddress(taskId, unit, "", runType));
  await expect(disputes(page).first()).toBeVisible();
}

/** Chooses on the screen, one choice for each item from the first. */
export async function choose(page: Page, choices: readonly Choice[]): Promise<void> {
  for (const [index, choice] of choices.entries()) {
    await choiceOf(page, index, choice).click();
    await expect(choiceOf(page, index, choice)).toHaveAttribute("aria-pressed", "true");
  }
}
