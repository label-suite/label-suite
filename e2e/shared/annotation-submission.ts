/**
 * Real answers, saved and submitted, for the journeys that need them there
 * before they start (annotation-submission task 9.1). They go through the two
 * writes with the annotator's own session, so the platform checks them as it
 * checks what the page sends; `submitWork` writes made-up records straight into
 * the database and cannot be read back as an answer. The roles of a person who
 * also reviews or manages are given, disabled and removed through member
 * management with the leader's session, because the platform reads their times.
 * What is answered is made up and says nothing about a ground truth (Hard Rule 6).
 */
import type { Page } from "@playwright/test";

import type {
  AnnotationAnswerData,
  AnnotationOutputData,
  AnnotationSubmissionData,
  AnnotationWriteData,
  AnnotationWriteRequest,
  AnswerMarkData,
  TaskMemberOverviewData,
  TaskMemberSearchData,
} from "../../frontend/src/api/generated/label-suite.schemas.ts";

import type { TestAccount } from "./accounts.ts";
import { OUTPUTS, SENTENCE, type OutputSetting } from "./annotation-answering.ts";
import type { Context } from "./annotation-list-page.ts";
import { expect } from "./fixtures/index.ts";
import { apiOrigin, csrfOf, dataOf } from "./task-settings.ts";
import { setTaskMember } from "./tasks.ts";
import { write } from "./trial-rounds.ts";

/** Characters [start, end) of the question, as an answer holds them. */
function piece(start: number, end: number, label?: string): AnswerMarkData {
  const text = Array.from(SENTENCE).slice(start, end).join("");
  return { text, start, end, ...(label === undefined ? {} : { label }) };
}

/** An answer to `SENTENCE` for each output type of `OUTPUTS`; the text can be another one. */
const ANSWERS: Readonly<Record<string, (text: string) => AnnotationOutputData["value"]>> = {
  [OUTPUTS.singleLabel.type]: () => ({ paths: [["neutral"]] }),
  [OUTPUTS.multiLabel.type]: () => ({ paths: [["emotion", "joy"], ["neutral"]] }),
  [OUTPUTS.singleDimension.type]: () => ({ scores: [{ dimension: "score", value: 4 }] }),
  [OUTPUTS.multiDimension.type]: () => ({
    scores: [
      { dimension: "流暢度", value: 7 },
      { dimension: "忠實度", value: 4 },
    ],
  }),
  [OUTPUTS.sequence.type]: () => ({ spans: [{ ...piece(1, 4), label: "ORG" }] }),
  [OUTPUTS.entity.type]: () => ({
    spans: [
      { ...piece(1, 4), label: "ORG" },
      { ...piece(7, 10), label: "PER" },
    ],
  }),
  [OUTPUTS.relation.type]: () => ({
    triples: [
      { subject: piece(1, 4), relation: piece(4, 7), object: piece(7, 10), type: "works_for" },
    ],
  }),
  [OUTPUTS.freeText.type]: (text) => ({ text }),
};

/** What {@link answersTo} writes into a free text. */
export const FREE_TEXT = "測試用的一句摘要";

/**
 * A whole answer to `SENTENCE`, one entry per output type in the task's order.
 *
 * @param outputs The task's output types.
 * @param text The free text, so that two answers can differ.
 */
export function answersTo(
  outputs: readonly OutputSetting[],
  text = FREE_TEXT,
): AnnotationOutputData[] {
  return outputs.map(({ type }) => {
    const value = ANSWERS[type]?.(text);
    if (value === undefined) throw new Error(`no made-up answer for ${type}`);
    return { outputType: type, value, bypassed: false, bypassReason: "" };
  });
}

/** The same answer with one output type marked 「無法判定」 for `reason`. */
export function withBypass(
  answers: readonly AnnotationOutputData[],
  outputType: string,
  reason: string,
): AnnotationOutputData[] {
  return answers.map((each) =>
    each.outputType === outputType
      ? { outputType, value: null, bypassed: true, bypassReason: reason }
      : each,
  );
}

function itemPath({ taskId, runType = "dry_run" }: Context, itemId: string, action = ""): string {
  return `/api/v1/tasks/${taskId}/acting-roles/annotator/annotation-workspace-items/${itemId}${action}?runType=${runType}`;
}

/** His own answer to an item, as the platform gives it back. */
export async function readAnswer(
  page: Page,
  context: Context,
  itemId: string,
): Promise<AnnotationAnswerData> {
  const response = await page
    .context()
    .request.get(`${await apiOrigin(page)}${itemPath(context, itemId)}`);
  return ((await dataOf(response)) as { answer: AnnotationAnswerData }).answer;
}

/** Sends a whole answer with the revision that is stored now, as somebody who just opened the item. */
async function send(
  page: Page,
  context: Context,
  itemId: string,
  outputs: AnnotationOutputData[],
  action: "/annotation-draft" | "/annotation-submission",
  leadTimeMs: number | null = null,
): Promise<unknown> {
  const { revision } = await readAnswer(page, context, itemId);
  const body: AnnotationWriteRequest = {
    revision,
    startedAt: new Date().toISOString(),
    leadTimeMs,
    outputs,
  };
  return write(page, "PUT", itemPath(context, itemId, action), body, 200);
}

/** Saves an answer as a draft, as the annotator signed in on `page`. */
export async function saveDraft(
  page: Page,
  context: Context,
  itemId: string,
  outputs: AnnotationOutputData[],
): Promise<AnnotationWriteData> {
  return (await send(page, context, itemId, outputs, "/annotation-draft")) as AnnotationWriteData;
}

/** Submits an answer, as the annotator signed in on `page`, after `leadTimeMs` when that is known. */
export async function submitAnswer(
  page: Page,
  context: Context,
  itemId: string,
  outputs: AnnotationOutputData[],
  leadTimeMs: number | null = null,
): Promise<AnnotationSubmissionData> {
  return (await send(
    page,
    context,
    itemId,
    outputs,
    "/annotation-submission",
    leadTimeMs,
  )) as AnnotationSubmissionData;
}

/**
 * Makes `account` one more project leader, so that the first can be removed.
 * This is written straight into the database, as no page gives that role; the
 * role a journey is about is always given and taken by member management.
 */
export function addSecondLeader(taskId: string, account: TestAccount): void {
  setTaskMember(taskId, account, { role: "project_leader", status: "active" });
}

/** The roles member management can give. A project leader is who created the task. */
export type AddableRole = "annotator" | "reviewer";

function memberPath(taskId: string, rest: string): string {
  return `/api/v1/tasks/${taskId}/${rest}`;
}

/** Gives `account` one more role in the task, as member management does after a search. */
export async function addRole(
  leaderPage: Page,
  taskId: string,
  account: TestAccount,
  role: AddableRole,
): Promise<void> {
  const query = new URLSearchParams({ keyword: account.email, taskRole: role });
  const response = await leaderPage
    .context()
    .request.get(
      `${await apiOrigin(leaderPage)}${memberPath(taskId, `task-member-search?${query.toString()}`)}`,
    );
  const { items } = (await dataOf(response)) as TaskMemberSearchData;
  const found = items.find(({ email }) => email === account.email);
  if (found === undefined) throw new Error("the search does not offer the account");
  const added = { userId: found.userId, taskRole: role };
  await write(leaderPage, "POST", memberPath(taskId, "task-memberships"), added, 201);
}

/** The id of the row that gives `account` a role in the task. */
async function membershipId(
  leaderPage: Page,
  taskId: string,
  account: TestAccount,
  role: AddableRole | "project_leader",
): Promise<string> {
  const response = await leaderPage
    .context()
    .request.get(
      `${await apiOrigin(leaderPage)}${memberPath(taskId, "task-member-overview?limit=100")}`,
    );
  const { members } = (await dataOf(response)) as TaskMemberOverviewData;
  const row = members.items.find(
    ({ email, taskRole }) => email === account.email && taskRole === role,
  );
  if (row === undefined) throw new Error(`the account has no ${role} row`);
  return row.id;
}

/** Disables one of `account`'s roles in the task; the others stay. */
export async function disableRole(
  leaderPage: Page,
  taskId: string,
  account: TestAccount,
  role: AddableRole | "project_leader",
): Promise<void> {
  const id = await membershipId(leaderPage, taskId, account, role);
  const path = memberPath(taskId, `task-membership-statuses/${id}`);
  await write(leaderPage, "PUT", path, { status: "disabled" }, 200);
}

/** Removes one of `account`'s roles from the task; the others stay. */
export async function removeRole(
  leaderPage: Page,
  taskId: string,
  account: TestAccount,
  role: AddableRole | "project_leader",
): Promise<void> {
  const id = await membershipId(leaderPage, taskId, account, role);
  const response = await leaderPage
    .context()
    .request.delete(
      `${await apiOrigin(leaderPage)}${memberPath(taskId, `task-memberships/${id}`)}`,
      { headers: { "X-CSRF-Token": await csrfOf(leaderPage) } },
    );
  expect(response.status(), await response.text()).toBe(204);
}
