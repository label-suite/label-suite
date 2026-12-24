import { randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";

import type { APIRequestContext, APIResponse } from "@playwright/test";

import { expect, test } from "../shared/fixtures/index.ts";
import { madeUpDataset, type TaskPayload } from "../shared/task-settings.ts";

/**
 * The public entry point lets the guideline save carry the same uploads as
 * creating a task, and lets the new JSON writes reach the backend's own 2 MiB
 * limit (task-members-settings design D16; tasks 6.8): nginx allows 410 MiB on
 * the guideline path and 3 MiB on the sampling write and the invitation
 * acceptance. Signs in and creates a task the way task-create-upload.spec.ts
 * does, and sizes bodies the way task-settings-request-size.spec.ts does.
 */

const TASKS_PATH = "/api/v1/tasks";
const ACCEPT_PATH = "/api/v1/task-invitation-acceptances";
const MIB = 1024 * 1024;

// Traces of this authenticated HTTP journey would contain credentials and cookies.
test.use({ trace: "off" });

/** A valid create payload for the shipped creation options (api-contract §createTask). */
const PAYLOAD: TaskPayload = {
  name: "Public entry guideline",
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
  annotatorGuidelineText: "",
  reviewerGuidelineText: "",
  forceGuideline: false,
};

/** A file of exactly `size` bytes that starts like a PDF. */
function pdfOfSize(size: number): Buffer {
  const header = Buffer.from("%PDF-1.7\n");
  return Buffer.concat([header, Buffer.alloc(size - header.length, 0x20)]);
}

/** A JSON body of exactly `size` bytes: `fields` padded with one extra string field. */
function jsonOfSize(fields: Record<string, unknown>, size: number): Buffer {
  const shell = (pad: string) => JSON.stringify({ ...fields, pad });
  const body = Buffer.from(shell("x".repeat(size - Buffer.byteLength(shell("")))));
  expect(body.length).toBe(size);
  return body;
}

/** The server-level security headers are still on `headers`. */
function expectSecurityHeaders(headers: Record<string, string | string[] | undefined>): void {
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["x-frame-options"]).toBe("SAMEORIGIN");
  expect(String(headers["content-security-policy"])).toContain("default-src 'self'");
  expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
}

/** The names of the headers the entry sets on every response (spec security-headers). */
const SECURITY_HEADERS = [
  "content-security-policy",
  "x-frame-options",
  "x-content-type-options",
  "referrer-policy",
  "cross-origin-opener-policy",
  "permissions-policy",
  "server",
];

/** Every line of the security headers as it was sent, a repeated one twice. */
function securityHeaderLines(response: APIResponse): string[] {
  return response
    .headersArray()
    .map(({ name, value }) => `${name.toLowerCase()}: ${value}`)
    .filter((line) => SECURITY_HEADERS.some((name) => line.startsWith(`${name}: `)))
    .sort();
}

/**
 * `response` has each security header on exactly one line, with the value the
 * page shell has: scripts/check-security-headers.sh compares that one character
 * for character, and is the only place the values are written.
 */
async function expectSecurityHeadersOnce(
  request: APIRequestContext,
  response: APIResponse,
): Promise<void> {
  const shell = securityHeaderLines(await request.get("/"));
  expect(shell).toHaveLength(SECURITY_HEADERS.length);
  expect(securityHeaderLines(response)).toEqual(shell);
}

/** The backend's JSON 413 for a body past 2 MiB, with the security headers. */
async function expectJsonTooLarge(response: APIResponse): Promise<void> {
  expect(response.status()).toBe(413);
  expect(response.headers()["content-type"]).toContain("application/json");
  expect(((await response.json()) as { code: string }).code).toBe(
    "TASK_SETTINGS_REQUEST_TOO_LARGE",
  );
  expectSecurityHeaders(response.headers());
}

/** Signs the disposable member in and returns its CSRF token. */
async function signInMember(request: APIRequestContext): Promise<string> {
  const email = process.env.E2E_AVATAR_EMAIL;
  const password = process.env.E2E_AVATAR_PASSWORD;
  if (!email || !password)
    throw new Error("The guideline upload journey requires the disposable member credentials.");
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

/** The Cookie header of `request`'s session for `url`. */
async function cookieHeader(request: APIRequestContext, url: URL): Promise<string> {
  const cookies = (await request.storageState()).cookies.filter(
    (cookie) => cookie.domain.replace(/^\./, "") === url.hostname,
  );
  return cookies.map((cookie) => `${cookie.name}=${cookie.value}`).join("; ");
}

/**
 * Announces a body of `declared` bytes to `url` with `PUT` and sends only its
 * first bytes: nginx judges the size from Content-Length and answers before
 * reading the rest, so no huge buffer is built here.
 */
function announceOversized(
  url: URL,
  declared: number,
  headers: Record<string, string>,
): Promise<{
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}> {
  return new Promise((resolve, reject) => {
    const sent = httpRequest(
      url,
      {
        method: "PUT",
        headers: {
          ...headers,
          "Content-Type": "multipart/form-data; boundary=oversized",
          "Content-Length": String(declared),
        },
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("end", () => {
          resolve({
            status: response.statusCode ?? 0,
            headers: response.headers,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
        response.on("error", reject);
      },
    );
    sent.on("error", reject);
    sent.write("--oversized\r\n");
  });
}

test("the public entry accepts a 1.5 MiB guideline attachment, which downloads back unchanged", async ({
  request,
}) => {
  const csrf = await signInMember(request);
  const { taskId, revision } = await draftTask(request, csrf);
  const file = pdfOfSize(Math.round(1.5 * MIB));

  const saved = await request.put(`${TASKS_PATH}/${taskId}/task-guideline`, {
    headers: { "X-CSRF-Token": csrf },
    multipart: {
      payload: JSON.stringify({
        revision,
        annotatorGuidelineText: "Read the whole sentence first.",
        reviewerGuidelineText: "",
        keptAnnotatorAttachments: [],
        keptReviewerAttachments: [],
        forceGuideline: false,
      }),
      annotatorAttachments: { name: "guide.pdf", mimeType: "application/pdf", buffer: file },
    },
  });

  expect(saved.status(), await saved.text()).toBe(200);
  const { data } = (await saved.json()) as { data: { guideline: { versionNo: number } } };
  const downloaded = await request.get(
    `${TASKS_PATH}/${taskId}/task-guideline-attachments/${String(data.guideline.versionNo)}/annotator/0`,
  );
  expect(downloaded.status()).toBe(200);
  expect((await downloaded.body()).equals(file)).toBe(true);
  // The backend sets nosniff on the file itself as well; only the entry's own line may arrive.
  await expectSecurityHeadersOnce(request, downloaded);
  expect(downloaded.headers()["content-disposition"]).toContain("attachment");
});

test("the public entry stops a guideline upload past 410 MiB itself", async ({
  request,
  baseURL,
}) => {
  const csrf = await signInMember(request);
  const { taskId } = await draftTask(request, csrf);
  const url = new URL(`${TASKS_PATH}/${taskId}/task-guideline`, baseURL);

  const answer = await announceOversized(url, 411 * MIB, {
    Cookie: await cookieHeader(request, url),
    "X-CSRF-Token": csrf,
  });

  expect(answer.status).toBe(413);
  expect(String(answer.headers["content-type"])).toContain("text/html");
  expect(answer.body).not.toContain("TASK_SETTINGS_REQUEST_TOO_LARGE");
  expectSecurityHeaders(answer.headers);
});

test("the public entry lets a sampling save and an invitation acceptance past 2 MiB reach the backend's JSON 413", async ({
  request,
}) => {
  const csrf = await signInMember(request);
  const { taskId, revision } = await draftTask(request, csrf);
  const headers = { "X-CSRF-Token": csrf, "Content-Type": "application/json" };

  await expectJsonTooLarge(
    await request.put(`${TASKS_PATH}/${taskId}/task-sampling`, {
      headers,
      data: jsonOfSize(
        {
          revision,
          samplingValue: 12,
          minAnnotators: 2,
          isolationEnabled: true,
          agreementThresholds: [],
        },
        2 * MIB + 1,
      ),
    }),
  );
  await expectJsonTooLarge(
    await request.post(ACCEPT_PATH, {
      headers,
      data: jsonOfSize({ token: "not-a-real-code" }, 2 * MIB + 1),
    }),
  );
});
