import { randomUUID } from "node:crypto";

import type { APIRequestContext, APIResponse } from "@playwright/test";

import { expect, test } from "../shared/fixtures/index.ts";
import { madeUpDataset, type TaskPayload } from "../shared/task-settings.ts";

/**
 * The public entry point lets the three settings writes reach the backend's own
 * 2 MiB limit (task-settings-edit design D9; tasks 6.5): nginx allows 3 MiB on
 * those paths only, so 2 MiB plus one byte gets the backend's JSON 413 and
 * 1.5 MiB is not stopped at nginx. Signs in and creates a task the way
 * task-create-upload.spec.ts does.
 */

const TASKS_PATH = "/api/v1/tasks";
const MIB = 1024 * 1024;

// Traces of this authenticated HTTP journey would contain credentials and cookies.
test.use({ trace: "off" });

/** A valid create payload for the shipped creation options (api-contract §createTask). */
const PAYLOAD: TaskPayload = {
  name: "Public entry settings size",
  categories: ["classification"],
  inputType: "single_item",
  outputTypes: ["single_label"],
  config: {
    input_type: "single_item",
    outputs: [
      {
        type: "single_label",
        config: {
          label_options: [
            { name: "positive", color: "#10B981" },
            { name: "negative", color: "#EF4444" },
          ],
          allow_bypass: true,
        },
      },
    ],
  },
  fieldRoles: { text: "input", label: "output" },
  listTitle: null,
  threadFields: null,
  rowSource: [],
  datasetRecordCount: 100,
  samplingValue: 12,
  isolationEnabled: true,
  annotatorGuidelineText: "Read the whole sentence first.",
  reviewerGuidelineText: "",
  forceGuideline: false,
};

/** A JSON label configuration save of exactly `size` bytes, padded inside the config. */
function labelConfigOfSize(revision: string, size: number): Buffer {
  const shell = (pad: string) =>
    JSON.stringify({ revision, config: { ...PAYLOAD.config, pad }, configFileName: null });
  const padding = size - Buffer.byteLength(shell(""));
  const body = Buffer.from(shell("x".repeat(padding)));
  expect(body.length).toBe(size);
  return body;
}

/** The server-level security headers are still on `response`. */
function expectSecurityHeaders(response: APIResponse): void {
  const headers = response.headers();
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["x-frame-options"]).toBe("SAMEORIGIN");
  expect(headers["content-security-policy"]).toContain("default-src 'self'");
  expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
}

/** Signs the disposable member in and returns its CSRF token. */
async function signInMember(request: APIRequestContext): Promise<string> {
  const email = process.env.E2E_AVATAR_EMAIL;
  const password = process.env.E2E_AVATAR_PASSWORD;
  if (!email || !password)
    throw new Error("The settings size journey requires the disposable member credentials.");
  const login = await request.post("/api/v1/sessions", { data: { email, password } });
  expect(login.status()).toBe(201);
  const csrf = (await request.storageState()).cookies.find(
    (cookie) => cookie.name === "__Host-ls_csrf",
  )?.value;
  if (!csrf) throw new Error("The session did not issue a CSRF cookie.");
  return csrf;
}

/** Creates a draft task and returns its id and settings revision. */
async function draftTask(
  request: APIRequestContext,
  csrf: string,
): Promise<{ taskId: string; revision: string }> {
  const { dataset, datasetFiles } = madeUpDataset(PAYLOAD);
  const created = await request.post(TASKS_PATH, {
    headers: { "X-CSRF-Token": csrf, "Idempotency-Key": randomUUID() },
    multipart: { payload: JSON.stringify({ ...PAYLOAD, dataset }), datasetFiles },
  });
  expect(created.status(), await created.text()).toBe(201);
  const { data } = (await created.json()) as { data: { taskId: string } };
  const read = await request.get(`${TASKS_PATH}/${data.taskId}/task-settings-detail`);
  expect(read.status()).toBe(200);
  const detail = (await read.json()) as { data: { revision: string } };
  return { taskId: data.taskId, revision: detail.data.revision };
}

test("the public entry lets a settings save past 2 MiB reach the backend's JSON 413, and 1.5 MiB through", async ({
  request,
}) => {
  const csrf = await signInMember(request);
  const { taskId, revision } = await draftTask(request, csrf);
  const path = `${TASKS_PATH}/${taskId}/task-label-config`;
  const headers = { "X-CSRF-Token": csrf, "Content-Type": "application/json" };

  const tooLarge = await request.put(path, {
    headers,
    data: labelConfigOfSize(revision, 2 * MIB + 1),
  });

  expect(tooLarge.status()).toBe(413);
  expect(tooLarge.headers()["content-type"]).toContain("application/json");
  expect(((await tooLarge.json()) as { code: string }).code).toBe(
    "TASK_SETTINGS_REQUEST_TOO_LARGE",
  );
  expectSecurityHeaders(tooLarge);

  const allowed = await request.put(path, {
    headers,
    data: labelConfigOfSize(revision, Math.round(1.5 * MIB)),
  });

  expect(allowed.status()).not.toBe(413);
  expect(allowed.headers()["content-type"]).toContain("application/json");
  const answer = (await allowed.json()) as { success: boolean; code: string };
  expect(answer.success).toBe(false);
  expect(answer.code).toBe("TASK_SETTINGS_INVALID");
  expectSecurityHeaders(allowed);
});
