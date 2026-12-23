import { randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";

import type { APIRequestContext, APIResponse } from "@playwright/test";

import { expect, test } from "../shared/fixtures/index.ts";
import { SINGLE_OUTPUT, partsOf } from "../shared/task-settings.ts";

/**
 * The public entry takes a draft's source files on their own path
 * (dataset-classify tasks 4.7, 11.6): 5 MB is over the 3 MB of the other
 * settings writes and under this path's 610 MB, so a refusal would mean that the
 * path fell back to a general limit. Over 610 MB nginx itself answers 413.
 */

const TASKS_PATH = "/api/v1/tasks";
const MIB = 1024 * 1024;

// Traces of this authenticated HTTP journey would contain credentials and cookies.
test.use({ trace: "off" });
test.describe.configure({ timeout: 120_000 });

/** 100 made-up records whose file is a little over `size` bytes. */
function recordsOfSize(size: number): Record<string, unknown>[] {
  const pad = "x".repeat(Math.ceil(size / 100));
  return Array.from({ length: 100 }, (_, index) => ({
    message: `${String(index)} ${pad}`,
    channel: "chat",
  }));
}

/** Signs the disposable member in and returns its CSRF token. */
async function signInMember(request: APIRequestContext): Promise<string> {
  const email = process.env.E2E_AVATAR_EMAIL;
  const password = process.env.E2E_AVATAR_PASSWORD;
  if (!email || !password)
    throw new Error("The dataset upload journey requires the disposable member credentials.");
  const login = await request.post("/api/v1/sessions", { data: { email, password } });
  expect(login.status()).toBe(201);
  const csrf = (await request.storageState()).cookies.find(
    (cookie) => cookie.name === "__Host-ls_csrf",
  )?.value;
  if (!csrf) throw new Error("The session did not issue a CSRF cookie.");
  return csrf;
}

const FIELDS = {
  name: "Public entry dataset",
  categories: SINGLE_OUTPUT.categories,
  inputType: SINGLE_OUTPUT.inputType,
  outputTypes: SINGLE_OUTPUT.outputTypes,
  fieldRoles: { message: "input", channel: "evidence" },
  listTitle: null,
  threadFields: null,
  rowSource: [],
} as const;

interface Settings {
  revision: string;
  totalItemCount: number;
}

async function settingsOf(response: APIResponse, status = 200): Promise<Settings> {
  expect(response.status(), await response.text()).toBe(status);
  return ((await response.json()) as { data: Settings }).data;
}

/** The status nginx answers a PUT that only announces `length` bytes. */
function announce(url: URL, length: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const sent = httpRequest(
      url,
      {
        method: "PUT",
        headers: { "Content-Length": length, "Content-Type": "multipart/form-data" },
      },
      (response) => {
        resolve(response.statusCode ?? 0);
        response.resume();
        sent.destroy();
      },
    );
    // Closing the connection after the answer is this function's own doing.
    sent.on("error", reject);
    sent.flushHeaders();
  });
}

test("the public entry takes a small and a 5 MB dataset change, and answers 413 over its own limit", async ({
  request,
  baseURL,
}) => {
  const csrf = await signInMember(request);
  const headers = { "X-CSRF-Token": csrf };
  const first = partsOf(recordsOfSize(1), []);
  const created = await request.post(TASKS_PATH, {
    headers: { ...headers, "Idempotency-Key": randomUUID() },
    multipart: {
      payload: JSON.stringify({
        ...SINGLE_OUTPUT,
        ...FIELDS,
        dataset: first.dataset,
      }),
      datasetFiles: first.datasetFiles,
    },
  });
  expect(created.status(), await created.text()).toBe(201);
  const { data } = (await created.json()) as { data: { taskId: string } };
  const task = `${TASKS_PATH}/${data.taskId}`;
  let stored = await settingsOf(await request.get(`${task}/task-settings-detail`));

  let kept = [1];
  for (const size of [1, 5 * MIB]) {
    const { dataset, datasetFiles } = partsOf(recordsOfSize(size), [], {}, `${String(size)}.json`);
    expect(datasetFiles.buffer.length).toBeGreaterThan(size);
    const before = stored.totalItemCount;
    stored = await settingsOf(
      await request.put(`${task}/task-dataset`, {
        headers: { ...headers, "X-Expected-Revision": stored.revision },
        multipart: {
          payload: JSON.stringify({
            ...FIELDS,
            dataset: { keptSources: kept, files: dataset.files },
            acknowledgeResets: true,
          }),
          datasetFiles,
        },
        timeout: 90_000,
      }),
    );
    expect(stored.totalItemCount).toBe(before + 100);
    kept = [...kept, kept.length + 1];
  }

  const url = new URL(`${task}/task-dataset`, baseURL);
  expect(await announce(url, 611 * MIB)).toBe(413);
});
