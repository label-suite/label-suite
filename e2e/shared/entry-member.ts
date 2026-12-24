/**
 * The disposable member of the public-entry journeys, who leads a task and
 * annotates in it (annotation-submission; annotation-workspace-instructions
 * 7.4). The running tier has him and one more annotator, given through the
 * environment (ci.yml, compose). He writes through the entry like a browser.
 */
import { randomUUID } from "node:crypto";

import type { APIRequestContext, APIResponse } from "@playwright/test";

import type {
  AnnotationWorkspaceData,
  TaskMemberSearchData,
  TaskReviewRosterData,
} from "../../frontend/src/api/generated/label-suite.schemas.ts";

import { expect } from "./fixtures/index.ts";
import {
  createForm,
  dataOf,
  madeUpDataset,
  type FilePart,
  type TaskPayload,
} from "./task-settings.ts";

const TASKS_PATH = "/api/v1/tasks";

/** A value the running tier's journeys are given. */
export function given(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`The public entry journey requires ${name}.`);
  return value;
}

/** The disposable member, signed in, and what every write of his needs. */
export class EntryMember {
  readonly request: APIRequestContext;
  private readonly csrf: string;

  constructor(request: APIRequestContext, csrf: string) {
    this.request = request;
    this.csrf = csrf;
  }

  static async signIn(request: APIRequestContext): Promise<EntryMember> {
    const login = await request.post("/api/v1/sessions", {
      data: { email: given("E2E_AVATAR_EMAIL"), password: given("E2E_AVATAR_PASSWORD") },
    });
    expect(login.status()).toBe(201);
    const { cookies } = await request.storageState();
    const csrf = cookies.find(({ name }) => name === "__Host-ls_csrf")?.value;
    if (!csrf) throw new Error("The session did not issue a CSRF cookie.");
    return new EntryMember(request, csrf);
  }

  async read(path: string): Promise<unknown> {
    return dataOf(await this.request.get(path));
  }

  send(method: "POST" | "PUT", path: string, data: unknown): Promise<APIResponse> {
    return this.request.fetch(path, {
      method,
      headers: {
        "X-CSRF-Token": this.csrf,
        "Content-Type": "application/json",
        "Idempotency-Key": randomUUID(),
      },
      data,
    });
  }

  /**
   * Makes a task with a real dataset and publishes a round in which he annotates.
   *
   * @param payload The task.
   * @param files The annotators' guideline attachments, in order.
   * @returns The task's id and the id of his item.
   */
  async publish(
    payload: TaskPayload,
    files: readonly FilePart[] = [],
  ): Promise<{ taskId: string; itemId: string }> {
    const { dataset, datasetFiles } = madeUpDataset(payload);
    const form = createForm({ ...payload, dataset }, datasetFiles, files);
    const created = await this.request.post(TASKS_PATH, {
      headers: { "X-CSRF-Token": this.csrf, "Idempotency-Key": randomUUID() },
      multipart: form,
    });
    const { taskId } = (await dataOf(created, 201)) as { taskId: string };
    const task = `${TASKS_PATH}/${taskId}`;
    const own = given("E2E_AVATAR_EMAIL");
    await this.add(task, own, "annotator");
    await this.add(task, given("E2E_ANNOTATOR_EMAIL"), "annotator");
    await this.add(task, own, "reviewer");
    const roster = (await this.read(`${task}/task-review-roster`)) as TaskReviewRosterData;
    const reviewers = roster.eligibleReviewers.map(({ membershipId }) => ({
      membershipId,
      arbiter: false,
    }));
    const named = await this.send("PUT", `${task}/task-review-roster`, {
      revision: roster.revision,
      reviewers,
    });
    expect(named.status(), await named.text()).toBe(200);
    const published = await this.send("POST", `${task}/task-publications`, {
      kind: "dry_run",
      cycleNo: null,
      latestRoundNo: null,
      revisionNotes: null,
    });
    expect(published.status(), await published.text()).toBe(201);
    const frame = await this.workspace(taskId);
    if (frame.currentItem === null) throw new Error("the member has no item");
    return { taskId, itemId: frame.currentItem.datasetItemId };
  }

  /** The workspace as he has it. */
  async workspace(taskId: string): Promise<AnnotationWorkspaceData> {
    return (await this.read(
      `${TASKS_PATH}/${taskId}/acting-roles/annotator/annotation-workspace?runType=dry_run`,
    )) as AnnotationWorkspaceData;
  }

  /** Adds an account by its address; the member himself may have several roles. */
  private async add(
    task: string,
    email: string,
    taskRole: "annotator" | "reviewer",
  ): Promise<void> {
    const query = `keyword=${encodeURIComponent(email)}&taskRole=${taskRole}`;
    const found = (await this.read(`${task}/task-member-search?${query}`)) as TaskMemberSearchData;
    const account = found.items.find((each) => each.email === email);
    if (!account) throw new Error(`the member search does not find the ${taskRole}`);
    const added = await this.send("POST", `${task}/task-memberships`, {
      userId: account.userId,
      taskRole,
    });
    expect(added.status(), await added.text()).toBe(201);
  }
}
