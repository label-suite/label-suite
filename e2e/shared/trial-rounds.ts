/**
 * Tasks with trial rounds (trial-rounds design D9). A round is always really
 * published, ended (round-end.ts) and sent back to draft, through the API with the sessions of
 * the people who do it, from a dataset the create request itself carried. Only
 * what nothing can do yet is written into the database by shared/task_db.py:
 * submitting, reassigning and excluding work, an IAA result that has to be a certain one, and a
 * pool the settings API would refuse to leave empty. The revision notes are made up on purpose and hold no
 * ground-truth answer (Hard Rule 6). The overview's type is the generated
 * contract's, imported as a type only, so nothing of the frontend is loaded.
 */
import { randomUUID } from "node:crypto";

import type { Page } from "@playwright/test";

import type { TaskOverviewData } from "../../frontend/src/api/generated/label-suite.schemas.ts";

import { newPerson, type TestAccount } from "./accounts.ts";
import { test } from "./fixtures/index.ts";
import {
  SINGLE_OUTPUT,
  apiOrigin,
  createConfiguredTask,
  csrfOf,
  dataOf,
  readSettings,
  settingsApi,
  type TaskPayload,
} from "./task-settings.ts";
import { runHelper, type TestTask } from "./tasks.ts";

/** What {@link setRoundIaa} stores; the values of `computed` are made up. */
export type RoundIaa = "pending" | "failed" | "computed" | "uncomputable";

/** Who a task gets, besides its project leader. */
export interface TeamOptions {
  /** How many active annotators; 2 by default, the fewest a new task needs. */
  annotators?: number;
  /** What the annotators are called, one name for each; numbered names by default. */
  names?: readonly string[];
  /** Whether the roster has an arbiter beside its one plain reviewer; it does by default. */
  arbiter?: boolean;
  /** What the reviewer and the arbiter are called. */
  reviewerNames?: readonly [reviewer: string, arbiter: string];
}

/** The people {@link addTeam} added. */
export interface Team {
  /** The active annotators. */
  annotators: TestAccount[];
  /** The plain reviewer. */
  reviewer: TestAccount;
  /** The arbiter, or null. */
  arbiter: TestAccount | null;
}

/** The revision notes the second round and later need. */
const NOTES = {
  priorRoundFindings: "測試用的前一輪發現",
  guidelineChangeSummary: null,
  noChangeReason: "測試用的理由",
};

/** The team of each task of this worker, for who has to work as its people. */
const teams = new Map<string, Team>();

/** The people {@link addTeam} added to a task. */
export function teamOf(taskId: string): Team {
  const team = teams.get(taskId);
  if (team === undefined) throw new Error("the task has no team that addTeam made");
  return team;
}

/** Counts `accounts`, who were made elsewhere and annotate the task too, among its annotators. */
export function alsoAnnotate(taskId: string, accounts: readonly TestAccount[]): void {
  const team = teamOf(taskId);
  teams.set(taskId, { ...team, annotators: [...team.annotators, ...accounts] });
}

/** Sends a write as `page`'s person and reads its `data`. */
export async function write(
  page: Page,
  method: "POST" | "PUT",
  path: string,
  data: unknown,
  status: number,
  headers: Record<string, string> = {},
): Promise<unknown> {
  const response = await page.context().request.fetch(`${await apiOrigin(page)}${path}`, {
    method,
    headers: { "X-CSRF-Token": await csrfOf(page), ...headers },
    data,
  });
  return dataOf(response, status);
}

/** The overview of `taskId`, as `getTaskOverview` answers `page`'s person. */
export async function readOverview(page: Page, taskId: string): Promise<TaskOverviewData> {
  const response = await page
    .context()
    .request.get(`${await apiOrigin(page)}/api/v1/tasks/${taskId}/task-overview`);
  return (await dataOf(response)) as TaskOverviewData;
}

/** Creates an account for each of `people` and makes them members of the task, in one helper run. */
function createMembers(
  taskId: string,
  people: readonly { name: string; role: "annotator" | "reviewer" }[],
): TestAccount[] {
  const made = people.map(({ name, role }) => ({ ...newPerson({ name }), role }));
  // The sign-in secrets go over standard input: an argument would show in a failure's message.
  const input = made.map(({ passphrase, ...person }) => ({ ...person, password: passphrase }));
  const answer = runHelper(["add-team", "--task", taskId], JSON.stringify(input));
  const ids = (answer as { ids?: unknown } | null)?.ids;
  if (!Array.isArray(ids) || ids.length !== made.length) {
    throw new Error("task_db.py add-team answered something other than one id for each person.");
  }
  return made.map(({ email, name, passphrase }, index) => ({
    id: String(ids[index]),
    email,
    name,
    passphrase,
  }));
}

/**
 * Adds annotators and a review roster, so the task has everyone a publication
 * needs. Preparing the task takes longer than most journeys, so this one gets more time.
 */
export async function addTeam(
  page: Page,
  taskId: string,
  {
    names,
    annotators = names?.length ?? 2,
    arbiter = true,
    reviewerNames: [reviewerName, arbiterName] = ["測試審核員", "測試仲裁者"],
  }: TeamOptions = {},
): Promise<Team> {
  test.slow();
  const made = createMembers(taskId, [
    ...Array.from({ length: annotators }, (_, index) => ({
      name: names?.[index] ?? `測試標記員 ${String(index + 1)}`,
      role: "annotator" as const,
    })),
    ...[reviewerName, ...(arbiter ? [arbiterName] : [])].map((name) => ({
      name,
      role: "reviewer" as const,
    })),
  ]);
  const team: Team = {
    annotators: made.slice(0, annotators),
    reviewer: made[annotators]!,
    arbiter: made[annotators + 1] ?? null,
  };
  await storeRoster(page, taskId, team.arbiter === null ? [] : [team.arbiter]);
  teams.set(taskId, team);
  return team;
}

/**
 * Makes the draft's project leader, signed in on `page`, its only annotator and its only
 * reviewer too, so that one person can take the task all the way.
 */
export async function addLeaderToTeam(
  page: Page,
  taskId: string,
  leader: TestAccount,
): Promise<void> {
  const roles = ["annotator", "reviewer"].flatMap((role) => [
    "--member",
    `${leader.email}:${role}`,
  ]);
  runHelper(["add-members", "--task", taskId, ...roles]);
  await storeRoster(page, taskId, []);
}

/** Puts every reviewer of a draft on the review roster, `arbiters` as the ones who arbitrate. */
export async function storeRoster(
  page: Page,
  taskId: string,
  arbiters: readonly TestAccount[],
): Promise<void> {
  const path = settingsApi(taskId, "task-review-roster");
  const read = await page.context().request.get(`${await apiOrigin(page)}${path}`);
  const roster = (await dataOf(read)) as {
    revision: string;
    eligibleReviewers: { membershipId: string; name: string }[];
  };
  const reviewers = roster.eligibleReviewers.map(({ membershipId, name }) => ({
    membershipId,
    arbiter: arbiters.some((each) => each.name === name),
  }));
  await write(page, "PUT", path, { revision: roster.revision, reviewers }, 200);
}

/** Stores the sample count of a draft, and the minimum annotators when given, through the real settings API. */
export async function setSampling(
  page: Page,
  taskId: string,
  change: { samplingValue: number; minAnnotators?: number },
): Promise<void> {
  const { revision, sampling: stored } = (await readSettings(page, taskId)) as {
    revision: string;
    sampling: { minAnnotators: number; isolationEnabled: boolean };
  };
  const sampling = {
    minAnnotators: stored.minAnnotators,
    isolationEnabled: stored.isolationEnabled,
  };
  await write(
    page,
    "PUT",
    settingsApi(taskId, "task-sampling"),
    { revision, ...sampling, ...change, agreementThresholds: [] },
    200,
  );
}

/** Publishes `kind` through the API from the round the task is on now. */
async function publish(
  page: Page,
  taskId: string,
  kind: "dry_run" | "official_run",
  findings = NOTES.priorRoundFindings,
): Promise<void> {
  const { currentCycleNo, currentRoundNo } = await readOverview(page, taskId);
  iaaEnded.delete(taskId);
  await write(
    page,
    "POST",
    `/api/v1/tasks/${taskId}/task-publications`,
    {
      kind,
      cycleNo: currentCycleNo,
      latestRoundNo: currentRoundNo,
      revisionNotes:
        kind === "dry_run" && currentRoundNo !== null
          ? { ...NOTES, priorRoundFindings: findings }
          : null,
    },
    201,
    { "Idempotency-Key": randomUUID() },
  );
}

/** Publishes the next trial round; from the second on with made-up revision notes, or `findings` in them. */
export async function publishRound(page: Page, taskId: string, findings?: string): Promise<void> {
  await publish(page, taskId, "dry_run", findings);
}

/** Starts the official run. */
export async function startOfficialRun(page: Page, taskId: string): Promise<void> {
  await publish(page, taskId, "official_run");
}

/** The tasks whose latest round has ended and whose IAA was computed. */
const iaaEnded = new Set<string>();

/** Notes that the computation of a round's IAA has ended; `endRound` waits for that. */
export function noteIaaEnded(taskId: string): void {
  iaaEnded.add(taskId);
}

/**
 * Stores another IAA result for the latest round, which `endRound` has ended: a status no
 * journey can bring about, or a number that has to be a certain one. Neither the
 * round nor the task changes. With numbers by output type key instead of a
 * status, an output type left out has no value; `"computed"` gives every one the
 * same number.
 */
export function setRoundIaa(
  taskId: string,
  iaa: RoundIaa | Readonly<Record<string, number>>,
): void {
  if (!iaaEnded.has(taskId)) throw new Error("its computation may still write over this result");
  const status = typeof iaa === "string" ? iaa : "computed";
  const values = typeof iaa === "string" ? [] : Object.entries(iaa);
  runHelper([
    ...["set-round-iaa", "--task", taskId, "--iaa", status],
    ...values.flatMap(([key, value]) => ["--value", `${key}=${String(value)}`]),
  ]);
}

/** Which slots {@link submitWork} writes and how. */
export interface WorkOptions {
  /** Only the slots this account holds; the first ones of anyone by default. */
  member?: TestAccount;
  /** Only the slots of these items (`datasetItemId`), so a gap can be left between them. */
  items?: readonly string[];
  /** `draft` stores them saved and not submitted; submitted by default. */
  status?: "submitted" | "draft";
  /** When they were saved or submitted, ISO 8601 with an offset; now by default. */
  at?: string;
  /** A mark written into the made-up answer, so it can be told from another person's. */
  mark?: string;
}

/**
 * Writes the first `count` slots nobody submitted yet of the run the task is on now, as
 * made-up records (the answer is `{"made_up": true}`).
 */
export function submitWork(taskId: string, count: number, options: WorkOptions = {}): void {
  const args = ["submit-work", "--task", taskId, "--count", String(count)];
  if (options.member !== undefined) args.push("--member", options.member.email);
  for (const item of options.items ?? []) args.push("--item", item);
  if (options.status !== undefined) args.push("--status", options.status);
  if (options.at !== undefined) args.push("--at", options.at);
  if (options.mark !== undefined) args.push("--mark", options.mark);
  runHelper(args);
}

/** Excludes every slot nobody submitted of the run the task is on now. */
export function excludeWork(taskId: string): void {
  runHelper(["exclude-work", "--task", taskId]);
}

/**
 * Takes named items `from` holds and has not submitted away from her: they go to `to`, or
 * back to the pool without one. No page reassigns a single item yet.
 */
export function moveItems(
  taskId: string,
  from: TestAccount,
  itemIds: readonly string[],
  to?: TestAccount,
): void {
  runHelper([
    ...["move-items", "--task", taskId, "--member", from.email],
    ...itemIds.flatMap((id) => ["--item", id]),
    ...(to === undefined ? [] : ["--to", to.email]),
  ]);
}

/** Excludes named items `from` holds and has not submitted; the others keep theirs. */
export function excludeItems(taskId: string, from: TestAccount, itemIds: readonly string[]): void {
  runHelper([
    ...["exclude-items", "--task", taskId, "--member", from.email],
    ...itemIds.flatMap((id) => ["--item", id]),
  ]);
}

/**
 * Sends the task back to draft through the API, for `reason` or for none; it has
 * to wait for the IAA confirmation. Its rounds are kept.
 */
export async function closeCycle(page: Page, taskId: string, reason = ""): Promise<void> {
  const { currentCycleNo, currentRoundNo } = await readOverview(page, taskId);
  await write(
    page,
    "POST",
    `/api/v1/tasks/${taskId}/task-cycle-closures`,
    { kind: "returned_to_draft", cycleNo: currentCycleNo, roundNo: currentRoundNo, reason },
    201,
  );
}

/**
 * Stores the sample count even where it leaves no official pool, and with `useUp` puts
 * every item that is left into the latest round's list, so that none is left to draw.
 */
export function setPool(
  taskId: string,
  { samplingValue, useUp }: { samplingValue?: number; useUp?: boolean },
): void {
  const args = ["set-pool", "--task", taskId];
  if (samplingValue !== undefined) args.push("--sampling-value", String(samplingValue));
  if (useUp === true) args.push("--use-up");
  runHelper(args);
}

/**
 * Creates a draft with a real dataset of `datasetRecordCount` records (100 by default),
 * `samplingValue` a round, that the project leader signed in on `page` can publish at once.
 */
export async function createReadyTask(
  page: Page,
  samplingValue: number,
  payload: Partial<TaskPayload> = {},
  team: TeamOptions = {},
): Promise<TestTask> {
  const task = await createConfiguredTask(page, { ...SINGLE_OUTPUT, ...payload, samplingValue });
  await addTeam(page, task.id, team);
  return task;
}
