/**
 * Sending a ruling, from the request to what came of it (annotation-arbitration
 * api-contract §updateReviewArbitration, §錯誤): what is sent is the snapshot,
 * and each row of the table of errors.
 */
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

import { ApiError } from "@/api/api-error";
import { getReviewWorkspaceUnit, updateReviewArbitration } from "@/api/generated/label-suite";
import type {
  ReviewSubmissionData,
  ReviewWorkspaceUnitContentData,
} from "@/api/generated/label-suite.schemas";
import { createQueryClient } from "@/app/query-client";

import type { WorkspaceScope } from "../../annotation-workspace-cache";
import { REVIEW_KEY, openUnit } from "../review-harness.test-helper";
import { unitData, unitIdOf } from "../review-unit-data.test-helper";
import { changeRulings, getReview, pruneUnsavedReviews } from "../unsaved-reviews";
import { FIELDS, RELATED, REMOVED_ONE, settled } from "./arbitration-fixtures.test-helper";
import { sendArbitration } from "./send-arbitration";
import { chosen, reasoned } from "./unsaved-rulings";

vi.mock("@/api/generated/label-suite", async (original) => ({
  ...(await original<object>()),
  updateReviewArbitration: vi.fn(),
  getReviewWorkspaceUnit: vi.fn(),
}));

const SCOPE: WorkspaceScope = { taskId: "task-1", role: "reviewer", runType: "official_run" };
const META = { traceId: "t-1", timestamp: "2026-12-30T00:00:00.000Z" };
const STANDS: ReviewSubmissionData = {
  state: "finalized",
  actionable: { count: 0, hasBlocked: false, next: null },
};
const RULING = {
  pendingCount: 1,
  items: [settled(RELATED.outputTypes[0], { outcome: "pending" })],
};
let logged: MockInstance[] = [];

const put = vi.mocked(updateReviewArbitration);
const read = vi.mocked(getReviewWorkspaceUnit);
const refused = (
  status: number,
  code: string,
  fieldErrors: { field: string; code: string }[] = [],
) =>
  new ApiError({
    kind: "http",
    status,
    code,
    message: code,
    traceId: "9c1d7e2a",
    fieldErrors: fieldErrors.map((each) => ({ location: "body", message: "", ...each })),
  });
const now = (more: Partial<ReviewWorkspaceUnitContentData>) => {
  read.mockResolvedValue({
    data: unitData({ branch: "arbitration", state: "disputed", draft: null, ...more }),
    meta: META,
  });
};
function send() {
  const review = getReview(REVIEW_KEY);
  if (review === null) throw new Error("not open");
  return sendArbitration(createQueryClient(), SCOPE, review);
}

beforeEach(() => {
  pruneUnsavedReviews([]);
  put.mockReset().mockResolvedValue({ data: STANDS, meta: META });
  read.mockReset();
  openUnit(RELATED.outputTypes, [...RELATED.answers], {
    fields: FIELDS,
    branch: "arbitration",
    state: "disputed",
    draft: null,
    reviewRevision: "1",
    arbitration: REMOVED_ONE,
  });
  changeRulings(REVIEW_KEY, (rulings) =>
    reasoned(chosen(chosen(rulings, 0, "reviewer"), 1, "neither"), 0, "CANARY-裁定理由"),
  );
  logged = (["log", "info", "warn", "error", "debug"] as const).map((name) =>
    vi.spyOn(console, name).mockImplementation(() => undefined),
  );
});
afterEach(() => {
  // Whatever came back, nothing of it is written into the console.
  expect(logged.flatMap((each) => each.mock.calls)).toEqual([]);
  vi.restoreAllMocks();
});

describe("送的是畫面上的那一份", () => {
  it("sends every item once as it was read, with the choice, the reason and the mark of the review", async () => {
    await expect(send()).resolves.toEqual({ kind: "stands", ...STANDS });

    const [taskId, role, unitId, body, params] = put.mock.calls[0] ?? [];
    expect([taskId, role, unitId, params]).toEqual([
      ...["task-1", "reviewer", unitIdOf(1)],
      { runType: "official_run" },
    ]);
    expect(body).toEqual({
      reviewRevision: "1",
      startedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/) as string,
      leadTimeMs: null,
      items: REMOVED_ONE.items.map(({ outputType, itemKey }, index) => ({
        ...{ outputType, itemKey },
        choice: index === 0 ? "reviewer" : "neither",
        reason: index === 0 ? "CANARY-裁定理由" : "",
      })),
    });
  });
});

describe("錯誤表", () => {
  it.each([
    [413, "ANNOTATION_REQUEST_TOO_LARGE", "tooLarge"],
    [409, "REVIEW_OWN_ITEM_PENDING", "owed"],
    [409, "ARBITRATION_NOT_ALLOWED", "taken"],
    [404, "NOT_FOUND", "gone"],
    [403, "PERMISSION_DENIED", "denied"],
  ])("%i %s is %s", async (status, code, kind) => {
    put.mockRejectedValue(refused(status, code));

    await expect(send()).resolves.toEqual({ kind });
    expect(put).toHaveBeenCalledOnce();
  });

  it.each([
    [422, "VALIDATION_FAILED"],
    [500, "INTERNAL_ERROR"],
    [403, "CSRF_FAILED"],
    [401, "AUTH_REQUIRED"],
    [400, "ARBITRATION_INVALID"],
  ])("%i %s without more: it is not known whether it stands", async (status, code) => {
    put.mockRejectedValue(refused(status, code));

    await expect(send()).resolves.toEqual({ kind: "unsure", traceId: "9c1d7e2a" });
  });

  it("neither is it without an answer", async () => {
    put.mockRejectedValue(new ApiError({ kind: "network", message: "offline" }));

    await expect(send()).resolves.toEqual({ kind: "unsure", traceId: null });
  });

  it("400 ARBITRATION_INVALID names the items by their numbers", async () => {
    put.mockRejectedValue(
      refused(400, "ARBITRATION_INVALID", [
        { field: "items.1", code: "ruling_required" },
        { field: "items.0", code: "overlap" },
        { field: "items.1", code: "CANARY-別的" },
        { field: "CANARY-別處", code: "overlap" },
      ]),
    );

    await expect(send()).resolves.toEqual({
      kind: "invalid",
      problems: [
        { item: 1, code: "ruling_required" },
        { item: 0, code: "overlap" },
      ],
    });
  });

  it("a session that is over tells nothing", async () => {
    put.mockRejectedValue(new ApiError({ kind: "aborted", message: "ended" }));

    await expect(send()).resolves.toEqual({ kind: "ended" });
  });
});

describe("已經有人裁定", () => {
  it.each([
    ["ruled", { branch: "ruled", ruling: RULING }],
    ["finalized", { branch: "finalized", state: "finalized", route: "arbitration" }],
  ] satisfies [string, Partial<ReviewWorkspaceUnitContentData>][])(
    "what stands now is read: it is %s",
    async (branch, more) => {
      put.mockRejectedValue(refused(409, "ARBITRATION_ALREADY_RULED"));
      now(more);

      await expect(send()).resolves.toMatchObject({
        ...{ kind: "alreadyRuled", reading: { unit: { branch } } },
      });
      expect(put).toHaveBeenCalledOnce();
    },
  );

  it("it stays true when the unit cannot be read", async () => {
    put.mockRejectedValue(refused(409, "ARBITRATION_ALREADY_RULED"));
    read.mockRejectedValue(refused(500, "INTERNAL_ERROR"));

    await expect(send()).resolves.toEqual({ kind: "alreadyRuled", reading: null });
  });
});

describe("審核剛改過", () => {
  it("still in dispute: there is nothing to put in its place", async () => {
    put.mockRejectedValue(refused(409, "ARBITRATION_REVIEW_CHANGED"));
    now({ reviewRevision: "2", arbitration: REMOVED_ONE });

    await expect(send()).resolves.toEqual({ kind: "reviewChanged", reading: null });
  });

  it("settled by it: the final card is", async () => {
    put.mockRejectedValue(refused(409, "ARBITRATION_REVIEW_CHANGED"));
    now({ branch: "finalized", state: "finalized", route: "revised" });

    await expect(send()).resolves.toMatchObject({
      ...{ kind: "reviewChanged", reading: { unit: { branch: "finalized" } } },
    });
  });

  it("he may not see the unit any more: that comes first", async () => {
    put.mockRejectedValue(refused(409, "ARBITRATION_REVIEW_CHANGED"));
    read.mockRejectedValue(refused(404, "NOT_FOUND"));

    await expect(send()).resolves.toEqual({ kind: "gone" });
  });
});

describe("衝突", () => {
  const conflict = () => refused(409, "ARBITRATION_CONFLICT");

  it("衝突而沒有變時自動再送一次, the very same", async () => {
    put.mockRejectedValueOnce(conflict());
    now({ reviewRevision: "1", arbitration: REMOVED_ONE });

    await expect(send()).resolves.toMatchObject({ kind: "stands" });
    const [first, second] = put.mock.calls.map(([, , , body]) => body);
    expect(second).toEqual(first);
  });

  it("only once: a second one is like no answer", async () => {
    put.mockRejectedValue(conflict());
    now({ reviewRevision: "1", arbitration: REMOVED_ONE });

    await expect(send()).resolves.toEqual({ kind: "unsure", traceId: "9c1d7e2a" });
    expect(put).toHaveBeenCalledTimes(2);
  });

  it("what the second one says counts as the first's would", async () => {
    put.mockRejectedValueOnce(conflict());
    put.mockRejectedValueOnce(refused(409, "ARBITRATION_ALREADY_RULED"));
    read.mockResolvedValueOnce({
      data: unitData({ branch: "arbitration", reviewRevision: "1", arbitration: REMOVED_ONE }),
      meta: META,
    });
    read.mockResolvedValueOnce({ data: unitData({ branch: "ruled", ruling: RULING }), meta: META });

    await expect(send()).resolves.toMatchObject({ kind: "alreadyRuled" });
  });

  it.each([
    ["another review", { reviewRevision: "2", arbitration: REMOVED_ONE }, "reviewChanged"],
    ["somebody's ruling", { branch: "ruled", ruling: RULING }, "alreadyRuled"],
    [
      "settled by a ruling",
      { branch: "finalized", state: "finalized", route: "arbitration" },
      "alreadyRuled",
    ],
    [
      "settled by the reviewer",
      { branch: "finalized", state: "finalized", route: "revised" },
      "reviewChanged",
    ],
    ["not his any more", { branch: "not_assigned" }, "taken"],
  ] satisfies [string, Partial<ReviewWorkspaceUnitContentData>, string][])(
    "the unit has changed: %s",
    async (_what, more, kind) => {
      put.mockRejectedValue(conflict());
      now(more);

      await expect(send()).resolves.toMatchObject({ kind });
      expect(put).toHaveBeenCalledOnce();
    },
  );

  it("when it cannot be read either, it is not known", async () => {
    put.mockRejectedValue(conflict());
    read.mockRejectedValue(refused(500, "INTERNAL_ERROR"));

    await expect(send()).resolves.toEqual({ kind: "unsure", traceId: "9c1d7e2a" });
  });
});
