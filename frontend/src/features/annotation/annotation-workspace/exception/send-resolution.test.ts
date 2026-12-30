/**
 * Sending a decision on an exception, from the request to what came of it
 * (final-exceptions api-contract §updateExceptionResolution, §錯誤): what is sent
 * is the snapshot, and each row of the table of errors.
 */
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

import { ApiError } from "@/api/api-error";
import { getExceptionItem, updateExceptionResolution } from "@/api/generated/label-suite";
import type { ExceptionItemContentData } from "@/api/generated/label-suite.schemas";
import { createQueryClient } from "@/app/query-client";
import { server } from "@/test/msw-server";

import type { WorkspaceScope } from "../annotation-workspace-cache";
import { answerItem } from "../answering/answer-blocks";
import { SINGLE } from "../answering/answering-fixtures.test-helper";
import { ABSENT, dispute, sideWith } from "../review/arbitration/arbitration-fixtures.test-helper";
import { reviewed } from "../review/review-unit-data.test-helper";
import {
  TASK_ID,
  exceptionBackend,
  exceptionIdOf,
  exceptionUnit,
} from "./exception-fixtures.test-helper";
import { sendResolution } from "./send-resolution";
import {
  changeCustom,
  chooseAction,
  getException,
  openException,
  pruneUnsavedExceptions,
  writeReason,
} from "./unsaved-exceptions";

vi.mock("@/api/generated/label-suite", async (original) => ({
  ...(await original<object>()),
  updateExceptionResolution: vi.fn(),
  getExceptionItem: vi.fn(),
}));

const SCOPE: WorkspaceScope = { taskId: TASK_ID, role: "project_leader", runType: "official_run" };
const META = { traceId: "t-1", timestamp: "2026-12-30T00:00:00.000Z" };
const STANDS = { pendingCount: 0, nextId: null, hasBlocked: false };
const KEY = "tab\u0000task\u0000official_run\u0000e";
let logged: MockInstance[] = [];
let content: ExceptionItemContentData;

const put = vi.mocked(updateExceptionResolution);
const read = vi.mocked(getExceptionItem);
const refused = (
  status: number,
  code: string,
  fieldErrors: { field: string; code: string }[] = [],
) =>
  new ApiError({
    ...{ kind: "http", status, code, message: "CANARY-平台的字", traceId: "9c1d7e2a" },
    fieldErrors: fieldErrors.map((each) => ({ location: "body", message: "", ...each })),
  });
const now = (more: Partial<ExceptionItemContentData> = {}) =>
  read.mockResolvedValue({ data: { ...content, ...more }, meta: META });
function send() {
  const exception = getException(KEY);
  if (exception === null) throw new Error("not open");
  return sendResolution(createQueryClient(), SCOPE, exception);
}

beforeEach(async () => {
  const backend = exceptionBackend([
    exceptionUnit({
      n: 1,
      answer: [reviewed(SINGLE, { paths: [["negative"]] }, { answerMark: null })],
      disputes: [
        { ...dispute(SINGLE, sideWith({ paths: [["negative"]] }), ABSENT), isWhole: true },
      ],
    }),
  ]);
  backend.outputTypes = [SINGLE];
  server.use(...backend.handlers);
  const actual = await vi.importActual<{ getExceptionItem: typeof getExceptionItem }>(
    "@/api/generated/label-suite",
  );
  const params = { runType: "official_run" } as const;
  ({ data: content } = await actual.getExceptionItem(
    ...([TASK_ID, "project_leader", exceptionIdOf(1)] as const),
    params,
  ));
  openException(KEY, {
    ...{ content, settings: "", outputTypes: [SINGLE], item: answerItem(content.item, []) },
    readAt: { timestamp: META.timestamp, receivedAt: performance.now() },
  });
  chooseAction(KEY, "annotator");
  writeReason(KEY, "CANARY-處置理由");
  put.mockReset().mockResolvedValue({ data: STANDS, meta: META });
  read.mockReset();
  logged = (["log", "info", "warn", "error", "debug"] as const).map((name) =>
    vi.spyOn(console, name).mockImplementation(() => undefined),
  );
});
afterEach(() => {
  // Whatever came back, nothing of it is written into the console.
  expect(logged.flatMap((each) => each.mock.calls)).toEqual([]);
  vi.restoreAllMocks();
  pruneUnsavedExceptions([]);
});

describe("送的是畫面上的那一份", () => {
  it("sends how often the unit was settled as he read it, the decision and the reason", async () => {
    await expect(send()).resolves.toEqual({ kind: "stands", ...STANDS });

    const [taskId, role, id, body, params] = put.mock.calls[0] ?? [];
    expect([taskId, role, id, params]).toEqual([
      ...[TASK_ID, "project_leader", exceptionIdOf(1)],
      { runType: "official_run" },
    ]);
    expect(body).toEqual({
      ...{ resolutionRevision: 0, action: "annotator", reason: "CANARY-處置理由" },
      customAnswer: null,
      startedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/) as string,
      leadTimeMs: null,
    });
  });

  it("an answer of his own goes with it, and one he left for another decision does not", async () => {
    chooseAction(KEY, "custom");
    changeCustom(KEY, (outputs) =>
      outputs.map((each) => ({ ...each, value: { kind: "choice", label: "positive" } })),
    );
    await send();
    expect(put.mock.calls[0]?.[3]).toMatchObject({
      action: "custom",
      customAnswer: { value: { paths: [["positive"]] }, bypassed: false },
    });
    chooseAction(KEY, "exclude");
    await send();

    expect(put.mock.calls[1]?.[3]).toMatchObject({ action: "exclude", customAnswer: null });
  });
});

describe("每一種拒絕", () => {
  it.each([
    [refused(409, "REVIEW_OWN_ITEM_PENDING"), { kind: "owed" }],
    [refused(409, "EXCEPTION_ALREADY_RESOLVED"), { kind: "changed" }],
    [refused(404, "NOT_FOUND"), { kind: "gone" }],
    [refused(403, "PERMISSION_DENIED"), { kind: "denied" }],
    [refused(413, "ANNOTATION_REQUEST_TOO_LARGE"), { kind: "tooLarge" }],
    [refused(422, "VALIDATION_FAILED"), { kind: "unsure", traceId: "9c1d7e2a" }],
    [refused(500, "INTERNAL_ERROR"), { kind: "unsure", traceId: "9c1d7e2a" }],
    [refused(409, "SOMETHING_NEW"), { kind: "unsure", traceId: "9c1d7e2a" }],
    [new ApiError({ kind: "network", message: "" }), { kind: "unsure", traceId: null }],
    [new ApiError({ kind: "aborted", message: "" }), { kind: "ended" }],
    [
      refused(400, "EXCEPTION_INVALID", [{ field: "action", code: "overlap" }]),
      { kind: "misfit", code: "overlap" },
    ],
    [
      refused(400, "EXCEPTION_INVALID", [{ field: "action", code: "custom_not_offered" }]),
      { kind: "changed" },
    ],
    [
      refused(400, "EXCEPTION_INVALID", [{ field: "customAnswer", code: "required" }]),
      { kind: "invalid", errors: [{ field: "customAnswer", code: "required" }] },
    ],
    [
      refused(400, "EXCEPTION_INVALID", [{ field: "customAnswer", code: "a code of tomorrow" }]),
      { kind: "unsure", traceId: "9c1d7e2a" },
    ],
  ] as const)("%o", async (error, result) => {
    put.mockRejectedValue(error);

    await expect(send()).resolves.toEqual(result);
    expect(put).toHaveBeenCalledTimes(1);
    expect(read).not.toHaveBeenCalled();
  });

  it("the entities changed: the exception is read again, and comes with it", async () => {
    put.mockRejectedValue(refused(409, "EXCEPTION_ENTITIES_CHANGED"));
    now({ resolutionRevision: 1 });

    await expect(send()).resolves.toMatchObject({
      kind: "entitiesChanged",
      reading: { content: { resolutionRevision: 1 } },
    });
  });

  it("the entities changed, and it cannot be read: he has to read it again himself", async () => {
    put.mockRejectedValue(refused(409, "EXCEPTION_ENTITIES_CHANGED"));
    read.mockRejectedValue(new ApiError({ kind: "network", message: "" }));

    await expect(send()).resolves.toEqual({ kind: "changed" });
  });
});

describe("衝突", () => {
  beforeEach(() => {
    put.mockRejectedValueOnce(refused(409, "EXCEPTION_CONFLICT"));
  });

  it("nothing has changed: the very same is sent once more", async () => {
    now();

    await expect(send()).resolves.toEqual({ kind: "stands", ...STANDS });
    expect(put).toHaveBeenCalledTimes(2);
    expect(put.mock.calls[1]?.[3]).toEqual(put.mock.calls[0]?.[3]);
  });

  it("again a conflict: once is enough", async () => {
    now();
    put.mockRejectedValue(refused(409, "EXCEPTION_CONFLICT"));

    await expect(send()).resolves.toEqual({ kind: "unsure", traceId: "9c1d7e2a" });
    expect(put).toHaveBeenCalledTimes(2);
  });

  it.each([
    [refused(409, "EXCEPTION_ALREADY_RESOLVED"), { kind: "changed" }],
    [refused(409, "REVIEW_OWN_ITEM_PENDING"), { kind: "owed" }],
    [refused(404, "NOT_FOUND"), { kind: "gone" }],
  ] as const)("it is not there to settle any more: %o", async (error, result) => {
    read.mockRejectedValue(error);

    await expect(send()).resolves.toEqual(result);
    expect(put).toHaveBeenCalledTimes(1);
  });
});
