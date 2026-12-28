import { randomUUID } from "node:crypto";

import { expect, test } from "../shared/fixtures/index.ts";
import { madeUpDataset, type TaskPayload } from "../shared/task-settings.ts";

const TASKS_PATH = "/api/v1/tasks";
const MIB = 1024 * 1024;

// Traces of this authenticated HTTP journey would contain credentials and cookies.
test.use({ trace: "off" });

/** A valid create payload for the shipped creation options (api-contract §createTask). */
const PAYLOAD: TaskPayload = {
  name: "Public entry upload",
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

/** A file of exactly `size` bytes that starts like a PDF. */
function pdfOfSize(size: number): Buffer {
  const header = Buffer.from("%PDF-1.7\n");
  return Buffer.concat([header, Buffer.alloc(size - header.length, 0x20)]);
}

test("the public entry accepts a task with a 2 MiB guideline attachment", async ({ request }) => {
  const email = process.env.E2E_AVATAR_EMAIL;
  const password = process.env.E2E_AVATAR_PASSWORD;
  if (!email || !password)
    throw new Error("The upload journey requires the disposable member credentials.");
  const login = await request.post("/api/v1/sessions", { data: { email, password } });
  expect(login.status()).toBe(201);
  const csrf = (await request.storageState()).cookies.find(
    (cookie) => cookie.name === "__Host-ls_csrf",
  )?.value;
  if (!csrf) throw new Error("The session did not issue a CSRF cookie.");

  const { dataset, datasetFiles } = madeUpDataset(PAYLOAD);
  const created = await request.post(TASKS_PATH, {
    headers: { "X-CSRF-Token": csrf, "Idempotency-Key": randomUUID() },
    multipart: {
      payload: JSON.stringify({ ...PAYLOAD, dataset }),
      datasetFiles,
      annotatorAttachments: {
        name: "guide.pdf",
        mimeType: "application/pdf",
        buffer: pdfOfSize(2 * MIB),
      },
    },
  });

  expect(created.status(), await created.text()).toBe(201);
  const body: unknown = await created.json();
  if (
    !body ||
    typeof body !== "object" ||
    !("data" in body) ||
    !body.data ||
    typeof body.data !== "object" ||
    !("taskId" in body.data) ||
    typeof body.data.taskId !== "string"
  ) {
    throw new Error("The create response is missing its task ID.");
  }
  expect(body.data).toEqual({ taskId: body.data.taskId, datasetRecordCount: 100 });
  expect(created.headers()["location"]).toBe(`${TASKS_PATH}/${body.data.taskId}`);
  const headers = created.headers();
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["x-frame-options"]).toBe("SAMEORIGIN");
  expect(headers["content-security-policy"]).toContain("default-src 'self'");
  expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");

  const listed = await request.get(TASKS_PATH);
  expect(listed.status()).toBe(200);
  expect(JSON.stringify(await listed.json())).toContain(body.data.taskId);
});
