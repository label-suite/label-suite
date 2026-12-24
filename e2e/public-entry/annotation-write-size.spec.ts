/**
 * The public entry point lets an answer reach the backend's own 5 MiB limit
 * (annotation-submission system-design §大小; spec container-runtime
 * 「儲存與送出作答的入口收得下上限內的內容」): nginx allows 6 MiB on the two writes only,
 * so a body over the backend's limit gets its JSON 413, and one over nginx's own
 * gets a page. The disposable member makes a task the way
 * task-settings-request-size.spec.ts does, annotates in it as well, and publishes it.
 */
import { randomUUID } from "node:crypto";

import type { APIRequestContext, APIResponse } from "@playwright/test";

import type {
  AnnotationWorkspaceData,
  AnnotationWorkspaceItemContentData,
  AnnotationWriteRequest,
  TaskMemberSearchData,
  TaskReviewRosterData,
} from "../../frontend/src/api/generated/label-suite.schemas.ts";

import { expect, test } from "../shared/fixtures/index.ts";
import { dataOf, madeUpDataset, SINGLE_OUTPUT } from "../shared/task-settings.ts";

const TASKS_PATH = "/api/v1/tasks";
const MIB = 1024 * 1024;
const MB = 1000 * 1000;

// Traces of this authenticated HTTP journey would contain credentials and cookies.
test.use({ trace: "off" });

function given(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`The answer size journey requires ${name}.`);
  return value;
}

/** The disposable member, signed in, and what every write of his needs. */
class Member {
  readonly request: APIRequestContext;
  private readonly csrf: string;

  constructor(request: APIRequestContext, csrf: string) {
    this.request = request;
    this.csrf = csrf;
  }

  static async signIn(request: APIRequestContext): Promise<Member> {
    const login = await request.post("/api/v1/sessions", {
      data: { email: given("E2E_AVATAR_EMAIL"), password: given("E2E_AVATAR_PASSWORD") },
    });
    expect(login.status()).toBe(201);
    const { cookies } = await request.storageState();
    const csrf = cookies.find(({ name }) => name === "__Host-ls_csrf")?.value;
    if (!csrf) throw new Error("The session did not issue a CSRF cookie.");
    return new Member(request, csrf);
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

  /** Makes a task with a real dataset and returns its path. */
  async createTask(): Promise<string> {
    const payload = { ...SINGLE_OUTPUT, name: "Public entry answer size", samplingValue: 1 };
    const { dataset, datasetFiles } = madeUpDataset(payload);
    const created = await this.request.post(TASKS_PATH, {
      headers: { "X-CSRF-Token": this.csrf, "Idempotency-Key": randomUUID() },
      multipart: { payload: JSON.stringify({ ...payload, dataset }), datasetFiles },
    });
    const { taskId } = (await dataOf(created, 201)) as { taskId: string };
    return `${TASKS_PATH}/${taskId}`;
  }

  /** Adds an account by its address; the member himself may have several roles. */
  async add(task: string, email: string, taskRole: "annotator" | "reviewer"): Promise<void> {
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

/** Publishes a round in which the member annotates, and returns the path of his item. */
async function publishedItem(member: Member): Promise<string> {
  const task = await member.createTask();
  const own = given("E2E_AVATAR_EMAIL");
  await member.add(task, own, "annotator");
  await member.add(task, given("E2E_ANNOTATOR_EMAIL"), "annotator");
  await member.add(task, own, "reviewer");
  const roster = (await member.read(`${task}/task-review-roster`)) as TaskReviewRosterData;
  const named = await member.send("PUT", `${task}/task-review-roster`, {
    revision: roster.revision,
    reviewers: roster.eligibleReviewers.map(({ membershipId }) => ({
      membershipId,
      arbiter: false,
    })),
  });
  expect(named.status(), await named.text()).toBe(200);
  const published = await member.send("POST", `${task}/task-publications`, {
    kind: "dry_run",
    cycleNo: null,
    latestRoundNo: null,
    revisionNotes: null,
  });
  expect(published.status(), await published.text()).toBe(201);
  const acting = `${task}/acting-roles/annotator`;
  const frame = (await member.read(
    `${acting}/annotation-workspace?runType=dry_run`,
  )) as AnnotationWorkspaceData;
  if (frame.currentItem === null) throw new Error("the member has no item");
  return `${acting}/annotation-workspace-items/${frame.currentItem.datasetItemId}`;
}

/** An answer whose label is `size` bytes of request in all, and is not one of the task's. */
function answerOfSize(revision: string, size: number): Buffer {
  const body = (label: string): string => {
    const request: AnnotationWriteRequest = {
      revision,
      startedAt: new Date().toISOString(),
      leadTimeMs: null,
      outputs: [
        {
          outputType: "single_label",
          value: { paths: [[label]] },
          bypassed: false,
          bypassReason: "",
        },
      ],
    };
    return JSON.stringify(request);
  };
  const content = Buffer.from(body("x".repeat(size - Buffer.byteLength(body("")))));
  expect(content.length).toBe(size);
  return content;
}

/** The answer is the platform's envelope with `code`, and has the entry's headers. */
async function expectEnvelope(response: APIResponse, status: number, code: string): Promise<void> {
  expect(response.status()).toBe(status);
  expect(response.headers()["content-type"]).toContain("application/json");
  expect(((await response.json()) as { code: string }).code).toBe(code);
  expect(response.headers()["x-content-type-options"]).toBe("nosniff");
}

/** The entry point refused the size itself, with its own page. */
function expectStoppedAtEntry(response: APIResponse): void {
  expect(response.status()).toBe(413);
  expect(response.headers()["content-type"]).toContain("text/html");
}

test("接近上限的作答通過入口; 讀題目與其他路徑沒有放寬", async ({ request }) => {
  test.slow();
  const member = await Member.signIn(request);
  const item = await publishedItem(member);
  const { answer } = (await member.read(
    `${item}?runType=dry_run`,
  )) as AnnotationWorkspaceItemContentData;

  for (const write of ["annotation-draft", "annotation-submission"]) {
    const path = `${item}/${write}?runType=dry_run`;
    const send = (size: number) => member.send("PUT", path, answerOfSize(answer.revision, size));

    await expectEnvelope(await send(Math.round(4.9 * MIB)), 400, "ANNOTATION_INVALID");
    await expectEnvelope(await send(5.5 * MB), 413, "ANNOTATION_REQUEST_TOO_LARGE");
    expectStoppedAtEntry(await send(7 * MB));
  }

  const twice = Buffer.alloc(2 * MIB, " ");
  expectStoppedAtEntry(await member.send("PUT", `${item}?runType=dry_run`, twice));
  expectStoppedAtEntry(await member.send("PUT", "/api/v1/current-profile", twice));
});
