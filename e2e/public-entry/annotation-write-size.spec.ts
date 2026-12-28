/**
 * The public entry point lets an answer reach the backend's own 5 MiB limit
 * (annotation-submission system-design §大小; spec container-runtime
 * 「儲存與送出作答的入口收得下上限內的內容」): nginx allows 6 MiB on the two writes only,
 * so a body over the backend's limit gets its JSON 413, and one over nginx's own
 * gets a page. The disposable member makes a task the way
 * task-settings-request-size.spec.ts does, annotates in it as well, and publishes it.
 */
import type { APIResponse } from "@playwright/test";

import type {
  AnnotationWorkspaceItemContentData,
  AnnotationWriteRequest,
} from "../../frontend/src/api/generated/label-suite.schemas.ts";

import { EntryMember } from "../shared/entry-member.ts";
import { expect, test } from "../shared/fixtures/index.ts";
import { SINGLE_OUTPUT } from "../shared/task-settings.ts";

const MIB = 1024 * 1024;
const MB = 1000 * 1000;

// Traces of this authenticated HTTP journey would contain credentials and cookies.
test.use({ trace: "off" });

/** Publishes a round in which the member annotates, and returns the path of his item. */
async function publishedItem(member: EntryMember): Promise<string> {
  const payload = { ...SINGLE_OUTPUT, name: "Public entry answer size", samplingValue: 1 };
  const { taskId, itemId } = await member.publish(payload);
  return `/api/v1/tasks/${taskId}/acting-roles/annotator/annotation-workspace-items/${itemId}`;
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
  const member = await EntryMember.signIn(request);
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
