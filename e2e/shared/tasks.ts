/**
 * Tasks for the task list journeys (task-list design decision 13). There is no
 * endpoint that creates a task yet, so shared/task_db.py writes them into this
 * run's SQLite file through the backend's ORM, the way the backend's own test
 * factory does. Nothing here issues a sign-in cookie: every journey still
 * signs in through the real sign-in page. Each journey names its tasks with a
 * random tag, so journeys stay independent when Playwright runs them in
 * parallel.
 *
 * A permission cell is closed through the real role settings page
 * (`setCellOnRoleSettings`, as e2e/admin/role-settings.spec.ts does); only a
 * missing row, which no API can produce, is written by the helper, which also
 * puts any cell back open after a journey. Likewise a task cell outside the PRD
 * ceiling stored on, which the API refuses, is written by the helper
 * (`setTaskCell`). A membership changed while a journey has the task open is
 * written by the helper too (`setTaskMember`): no member-management page exists
 * yet to change it through. A task moved out of draft is written by the helper
 * as well (`setTaskStatus`): no transition endpoint exists yet.
 */
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import path from "node:path";

import type { Page } from "@playwright/test";

import type { TestAccount } from "./accounts.ts";
import { expect } from "./fixtures/index.ts";
import { BACKEND_DIR, E2E_DIR, SQLITE_PATH } from "./run-paths.ts";

/** The helper script, run with the backend's interpreter. */
const HELPER = path.join(E2E_DIR, "shared", "task_db.py");

/** This run's SQLite file and the backend on the import path; never an inherited DATABASE_URL. */
const HELPER_ENV: NodeJS.ProcessEnv = Object.fromEntries(
  Object.entries({ ...process.env, SQLITE_PATH, PYTHONPATH: BACKEND_DIR }).filter(
    ([name]) => name !== "DATABASE_URL",
  ),
);

/**
 * Runs one helper command, feeding `input` on standard input, and reads its JSON answer. `env` is
 * added to the helper's environment.
 */
export function runHelper(args: string[], input = "", env: NodeJS.ProcessEnv = {}): unknown {
  const output = execFileSync("uv", ["run", "python", HELPER, ...args], {
    cwd: BACKEND_DIR,
    env: { ...HELPER_ENV, ...env },
    input,
    encoding: "utf8",
  });
  const lines = output.trim().split("\n");
  return JSON.parse(lines[lines.length - 1] ?? "null");
}

/** A random tag that keeps one journey's task names apart from every other's. */
export function journeyTag(): string {
  return randomBytes(4).toString("hex");
}

/** The five task statuses. */
export type TaskStatus =
  | "draft"
  | "dry_run_in_progress"
  | "waiting_iaa_confirmation"
  | "official_run_in_progress"
  | "completed";

/** A task role an account holds in a task. */
export type TaskRole = "project_leader" | "reviewer" | "annotator";

/** A membership's status, as the database's CHECK allows it. */
export type MembershipStatus = "active" | "invited" | "disabled" | "removed";

/** One membership of a new task. */
export interface NewMember {
  /** Who holds the role. */
  account: TestAccount;
  /** The task role. */
  role: TaskRole;
  /** The membership was removed: the account no longer takes part. */
  removed?: boolean;
}

/** Options for a new task. */
export interface NewTask {
  /** The account recorded as creator. */
  creator: TestAccount;
  /** The task's one name. */
  name: string;
  /** The status; draft by default. */
  status?: TaskStatus;
  /** Output type keys, in the task's order; one single label by default. */
  outputs?: readonly string[];
  /** When it last changed, ISO 8601 with an offset; now by default. */
  updatedAt?: string;
  /** The task is already archived. */
  archived?: boolean;
  /** Its memberships. */
  members?: readonly NewMember[];
  /** How many such tasks; with more than one each name ends with its two-digit number. */
  count?: number;
  /** The reviewers' guideline text of version 1, which annotators must never receive; empty by default. */
  reviewerGuideline?: string;
}

/** A task a journey created. */
export interface TestTask {
  /** The task's id. */
  id: string;
  /** The task's name. */
  name: string;
}

/** Creates the tasks with their first configuration and their memberships. */
export function createTasks(task: NewTask): TestTask[] {
  const args = ["add", "--creator", task.creator.email, "--name", task.name];
  if (task.status !== undefined) args.push("--status", task.status);
  if (task.outputs !== undefined) args.push("--outputs", task.outputs.join(","));
  if (task.updatedAt !== undefined) args.push("--updated-at", task.updatedAt);
  if (task.archived === true) args.push("--archived");
  if (task.count !== undefined) args.push("--count", String(task.count));
  if (task.reviewerGuideline !== undefined)
    args.push("--reviewer-guideline", task.reviewerGuideline);
  for (const member of task.members ?? []) {
    const removed = member.removed === true ? ":removed" : "";
    args.push("--member", `${member.account.email}:${member.role}${removed}`);
  }
  const answer = runHelper(args);
  if (
    !Array.isArray(answer) ||
    !answer.every(
      (item: unknown) =>
        typeof item === "object" && item !== null && "id" in item && "name" in item,
    )
  ) {
    throw new Error("task_db.py answered something other than the new tasks.");
  }
  return answer.map((item: { id: unknown; name: unknown }) => ({
    id: String(item.id),
    name: String(item.name),
  }));
}

/** Creates one task with its first configuration and its memberships. */
export function createTask(task: Omit<NewTask, "count">): TestTask {
  const [created] = createTasks(task);
  if (created === undefined) throw new Error("task_db.py created no task.");
  return created;
}

/** One task as the database holds it. */
export interface StoredTask {
  /** The status. */
  status: TaskStatus;
  /** Whether it was moved to the archive. */
  archived: boolean;
}

/** Reads one task back from this run's database. */
export function showTask(id: string): StoredTask {
  return runHelper(["show", "--id", id]) as StoredTask;
}

/** A system role of the matrix. */
export type SystemRole = "user" | "super_admin";

/** Removes a system-role cell's row, so the matrix has no such row (spec 03-01 「那一格缺列」). */
export function dropCell(role: SystemRole, key: string): void {
  runHelper(["drop-cell", "--role", role, "--key", key]);
}

/** Puts a system-role cell back open, adding its row when it is missing. */
export function restoreCell(role: SystemRole, key: string): void {
  runHelper(["restore-cell", "--role", role, "--key", key]);
}

/**
 * Writes one task-role cell's stored value straight into the database. The
 * role settings API refuses a task cell outside the PRD ceiling set on, so this
 * is the only way to store one (spec 06-02-S80), and how the journey puts it
 * back off afterwards.
 */
export function setTaskCell(role: TaskRole, key: string, allowed: boolean): void {
  runHelper(["set-task-cell", "--role", role, "--key", key, "--allowed", String(allowed)]);
}

/**
 * On a page signed in as a system administrator, opens the role settings page
 * and saves one cell, named 「角色 × 說明」 as the page reads it, through the real
 * matrix API.
 */
export async function setCellOnRoleSettings(
  page: Page,
  cell: string,
  allowed: boolean,
): Promise<void> {
  await page.goto("/admin/role-settings");
  await expect(page.getByRole("table", { name: "角色權限矩陣" })).toBeVisible();
  await page.getByRole("button", { name: "編輯" }).click();
  await page.getByRole("checkbox", { name: cell }).setChecked(allowed);
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("button", { name: "編輯" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: cell })).toBeChecked({ checked: allowed });
}

/** How a journey changes one account's membership of a task. */
export type MemberChange =
  | {
      /** The one task role the account keeps; every other role it holds is removed. */
      role: TaskRole;
      /** The kept role's status. */
      status: MembershipStatus;
      /** Leaves the account's other roles in the task as they are, for a person with two roles. */
      keepOtherRoles?: boolean;
    }
  | {
      /** Deletes every membership row of the account in the task. */
      drop: true;
    };

/**
 * Changes `account`'s membership of task `taskId` straight in the database
 * (task-detail-overview design D11), for a journey that has the task open.
 */
export function setTaskMember(taskId: string, account: TestAccount, change: MemberChange): void {
  const args = ["set-member", "--task", taskId, "--email", account.email];
  if ("drop" in change) args.push("--drop");
  else {
    args.push("--role", change.role, "--status", change.status);
    if (change.keepOtherRoles === true) args.push("--keep-other-roles");
  }
  runHelper(args);
}

/**
 * Stores `status` on task `taskId` straight in the database, touching only its
 * status and update time (task-settings-edit design D16): no transition
 * endpoint exists yet to move a task out of draft.
 */
export function setTaskStatus(taskId: string, status: TaskStatus): void {
  runHelper(["set-status", "--task", taskId, "--status", status]);
}

/**
 * Stores 「允許無法判定」 of `outputType` off in the current settings of task
 * `taskId`, as a draft from before the platform kept it on (#1159): the API
 * stores it on, whatever is sent.
 */
export function turnOffBypass(taskId: string, outputType: string): void {
  runHelper(["turn-off-bypass", "--task", taskId, "--output-type", outputType]);
}

/** One stored change of a task's data isolation. */
export interface IsolationRecord {
  /** Isolation before the change. */
  before: boolean;
  /** Isolation after it. */
  after: boolean;
  /** The fixed reason code. */
  reason: string;
}

/** Reads the isolation change records of `taskId`, oldest first; the screen shows only the last. */
export function isolationRecords(taskId: string): IsolationRecord[] {
  return runHelper(["isolation-records", "--task", taskId]) as IsolationRecord[];
}

/** A pending invitation the helper wrote, with its link code. */
export interface WrittenInvitation {
  /** The invitation's id. */
  id: string;
  /** The link code, as the invitation mail's `taskInvitation` parameter carries it. */
  token: string;
}

/**
 * Writes one pending invitation per Email in `emails` as `role` to task
 * `taskId` straight into the database and returns their link codes in the same
 * order (task-members-settings design D19). Only for a journey where an
 * already signed-in invitee opens the link, or one that needs many rows in the
 * member list, so no mail is sent; every other invitation goes through the
 * real page and the mail stub. `sentDaysAgo` puts the time they were sent in
 * the past (invitation-expiry task 2.3).
 */
export function addInvitations(
  taskId: string,
  emails: readonly string[],
  role: Exclude<TaskRole, "project_leader">,
  sentDaysAgo = 0,
): WrittenInvitation[] {
  const args = ["add-invitation", "--task", taskId, "--role", role];
  for (const email of emails) args.push("--email", email);
  if (sentDaysAgo > 0) args.push("--sent-days-ago", String(sentDaysAgo));
  const answer = runHelper(args);
  if (
    !Array.isArray(answer) ||
    !answer.every(
      (item: unknown) =>
        typeof item === "object" &&
        item !== null &&
        "id" in item &&
        "token" in item &&
        typeof item.token === "string",
    )
  ) {
    throw new Error("task_db.py answered something other than invitations and their codes.");
  }
  return answer.map((item: { id: unknown; token: string }) => ({
    id: String(item.id),
    token: item.token,
  }));
}

/** Writes one pending invitation; see {@link addInvitations}. */
export function addInvitation(
  taskId: string,
  email: string,
  role: Exclude<TaskRole, "project_leader">,
  sentDaysAgo = 0,
): WrittenInvitation {
  const [written] = addInvitations(taskId, [email], role, sentDaysAgo);
  if (written === undefined) throw new Error("task_db.py wrote no invitation.");
  return written;
}

/**
 * Moves the last time the pending invitation of `email` as `role` was sent to
 * `sentDaysAgo` days ago (shared/task_db.py `age-invitation`), so the link of a
 * real mail can be past its 7 days.
 */
export function ageInvitation(
  taskId: string,
  email: string,
  role: Exclude<TaskRole, "project_leader">,
  sentDaysAgo: number,
): void {
  runHelper([
    "age-invitation",
    ...["--task", taskId, "--email", email, "--role", role],
    ...["--sent-days-ago", String(sentDaysAgo)],
  ]);
}

/**
 * A draft from before a task had a dataset, led by `leader` (shared/task_db.py
 * `add-old-draft`): its settings can be read, and it only declares a record
 * count. Every other task a journey saves or publishes carries a dataset.
 */
export function createOldDraft(leader: TestAccount, name: string): TestTask {
  const answer = runHelper(["add-old-draft", "--leader", leader.email, "--name", name]);
  if (typeof answer !== "object" || answer === null || !("id" in answer)) {
    throw new Error("task_db.py answered something other than the old draft.");
  }
  return { id: String(answer.id), name };
}
