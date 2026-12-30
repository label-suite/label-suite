/**
 * Sending a review, from the request to what came of it
 * (annotation-review-submission api-contract §updateReviewSubmission, §錯誤):
 * what is sent is the snapshot, and each row of the table of errors.
 */
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

import { ApiError } from "@/api/api-error";
import { getReviewWorkspaceUnit, updateReviewSubmission } from "@/api/generated/label-suite";
import type {
  ReviewSubmissionData,
  ReviewWorkspaceUnitContentData,
} from "@/api/generated/label-suite.schemas";
import { createQueryClient } from "@/app/query-client";

import type { WorkspaceScope } from "../annotation-workspace-cache";
import { answerItem } from "../answering/answer-blocks";
import { FREE_TEXT, SINGLE } from "../answering/answering-fixtures.test-helper";
import { decided, explained } from "./review-decisions";
import { decision, unitData, unitIdOf } from "./review-unit-data.test-helper";
import { sendReview } from "./send-review";
import {
  changeCorrection,
  changeDecisions,
  getReview,
  openReview,
  pruneUnsavedReviews,
  refreshReview,
  reviewKey,
} from "./unsaved-reviews";

vi.mock("@/api/generated/label-suite", async (original) => ({
  ...(await original<object>()),
  updateReviewSubmission: vi.fn(),
  getReviewWorkspaceUnit: vi.fn(),
}));

const SCOPE: WorkspaceScope = { taskId: "task-1", role: "reviewer", runType: "dry_run" };
const KEY = reviewKey({
  tabId: "tab-a",
  taskId: "task-1",
  runType: "dry_run",
  unitId: unitIdOf(1),
});
const META = { traceId: "t-1", timestamp: "2026-12-29T00:00:00.000Z" };
const STANDS: ReviewSubmissionData = {
  state: "disputed",
  actionable: { count: 0, hasBlocked: false, next: null },
};
type Branch = ReviewWorkspaceUnitContentData["branch"];
let logged: MockInstance[] = [];
const LOGS = ["log", "info", "warn", "error", "debug"] as const;

const put = vi.mocked(updateReviewSubmission);
const read = vi.mocked(getReviewWorkspaceUnit);
const bodies = () => put.mock.calls.map(([, , , body]) => body);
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

function open(more: Partial<ReviewWorkspaceUnitContentData> = {}): void {
  const unit = unitData({ reviewRevision: "0", ...more });
  openReview(KEY, {
    unit,
    settings: "settings",
    outputTypes: [SINGLE, FREE_TEXT],
    item: answerItem(unit.fields, []),
    title: { sampleId: "s-1", annotator: null },
    position: 1,
  });
}
/** Decides on both; the text is corrected. */
function decideAll(): void {
  changeCorrection(KEY, (outputs) =>
    outputs.map((each) =>
      each.key === FREE_TEXT.key ? { ...each, value: { kind: "text", text: "CANARY-改過" } } : each,
    ),
  );
  changeDecisions(KEY, (now) => decided(now, SINGLE.key, "accept"));
  changeDecisions(KEY, (now) => explained(now, SINGLE.key, "CANARY-不該送的理由"));
  changeDecisions(KEY, (now) => decided(now, FREE_TEXT.key, "modify"));
  changeDecisions(KEY, (now) => explained(now, FREE_TEXT.key, "CANARY-理由"));
}
function send() {
  const review = getReview(KEY);
  if (review === null) throw new Error("not open");
  return sendReview(createQueryClient(), SCOPE, review);
}

beforeEach(() => {
  pruneUnsavedReviews([]);
  put.mockReset().mockResolvedValue({ data: STANDS, meta: META });
  read.mockReset();
  open();
  decideAll();
  logged = LOGS.map((name) => vi.spyOn(console, name).mockImplementation(() => undefined));
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("送的是畫面上的那一份", () => {
  it("sends every output type with the answer on the screen, the decision and the marks of the snapshot", async () => {
    await expect(send()).resolves.toEqual({ kind: "stands", ...STANDS });

    expect(put.mock.calls[0]?.slice(0, 3)).toEqual(["task-1", "reviewer", unitIdOf(1)]);
    expect(put.mock.calls[0]?.[4]).toEqual({ runType: "dry_run" });
    expect(bodies()).toEqual([
      {
        answerRevision: "answer-1",
        reviewRevision: "0",
        startedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/) as string,
        leadTimeMs: null,
        outputs: [
          {
            outputType: SINGLE.key,
            decision: "accept",
            // What he wrote before he approved is not to be seen, so it is not sent.
            reason: "",
            value: { paths: [["negative"]] },
            bypassed: false,
            bypassReason: "",
          },
          {
            outputType: FREE_TEXT.key,
            decision: "modify",
            reason: "CANARY-理由",
            value: { text: "CANARY-改過" },
            bypassed: false,
            bypassReason: "",
          },
        ],
      },
    ]);
  });

  it("the marks are of what he saw, not of a later reading", async () => {
    const later = unitData({ reviewRevision: "7" });
    refreshReview(KEY, { ...later, answer: { ...later.answer, revision: "answer-2" } });
    await send();

    expect(bodies()[0]).toMatchObject({ answerRevision: "answer-1", reviewRevision: "0" });
  });

  it("nothing of the answer is written into the console, whatever comes back", async () => {
    await send();
    put.mockRejectedValue(refused(500, "INTERNAL_ERROR"));
    await send();
    put.mockRejectedValue(refused(400, "REVIEW_INVALID"));
    await send();

    expect(logged.flatMap((each) => each.mock.calls)).toEqual([]);
  });
});

describe("錯誤表", () => {
  it.each([
    [413, "ANNOTATION_REQUEST_TOO_LARGE", "tooLarge"],
    [409, "REVIEW_OWN_ITEM_PENDING", "owed"],
    [409, "REVIEW_ANSWER_CHANGED", "answerChanged"],
    [409, "REVIEW_UNIT_NOT_REVIEWABLE", "taken"],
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
  ])("%i %s: it is not known whether it stands", async (status, code) => {
    put.mockRejectedValue(refused(status, code));

    await expect(send()).resolves.toEqual({ kind: "unsure", traceId: "9c1d7e2a" });
  });

  it("neither is it without an answer", async () => {
    put.mockRejectedValue(new ApiError({ kind: "network", message: "offline" }));

    await expect(send()).resolves.toEqual({ kind: "unsure", traceId: null });
  });

  it("400 REVIEW_INVALID gives the places and the codes, and nothing that was sent", async () => {
    put.mockRejectedValue(
      refused(400, "REVIEW_INVALID", [{ field: "outputs.1", code: "answer_unchanged" }]),
    );

    await expect(send()).resolves.toEqual({
      kind: "invalid",
      problems: [{ field: "outputs.1", code: "answer_unchanged" }],
    });
  });

  it("a session that is over tells nothing", async () => {
    put.mockRejectedValue(new ApiError({ kind: "aborted", message: "ended" }));

    await expect(send()).resolves.toEqual({ kind: "ended" });
  });
});

describe("衝突", () => {
  const conflict = () => refused(409, "REVIEW_SUBMISSION_CONFLICT");
  const now = (more: Partial<ReviewWorkspaceUnitContentData>) => {
    read.mockResolvedValue({ data: unitData(more), meta: META });
  };

  it("單位沒有變時自動再送一次, the very same", async () => {
    put.mockRejectedValueOnce(conflict());
    now({ reviewRevision: "0" });

    await expect(send()).resolves.toMatchObject({ kind: "stands" });
    expect(bodies()).toHaveLength(2);
    expect(bodies()[1]).toEqual(bodies()[0]);
  });

  it("only once: a second one is like no answer", async () => {
    put.mockRejectedValue(conflict());
    now({ reviewRevision: "0" });

    await expect(send()).resolves.toEqual({ kind: "unsure", traceId: "9c1d7e2a" });
    expect(put).toHaveBeenCalledTimes(2);
  });

  it.each([
    [
      "own_dispute",
      { reviewRevision: "1", review: { outputs: [] }, draft: null, state: "disputed" },
    ],
    ["finalized", { reviewRevision: null, draft: null, state: "finalized" }],
  ] satisfies [Branch, Partial<ReviewWorkspaceUnitContentData>][])(
    "he has sent another one elsewhere: it is %s now",
    async (branch, more) => {
      put.mockRejectedValue(conflict());
      now({ branch, ...more });

      const result = await send();
      expect(result).toMatchObject({ kind: "elsewhere", reading: { unit: { branch } } });
      expect(put).toHaveBeenCalledOnce();
    },
  );

  it("the unit is not his any more: nobody says that he sent it elsewhere", async () => {
    put.mockRejectedValue(conflict());
    now({ branch: "not_assigned", reviewRevision: null, draft: null });

    await expect(send()).resolves.toEqual({ kind: "taken" });
  });

  it("when it cannot be read either, it is not known", async () => {
    put.mockRejectedValue(conflict());
    read.mockRejectedValue(refused(500, "INTERNAL_ERROR"));

    await expect(send()).resolves.toEqual({ kind: "unsure", traceId: "9c1d7e2a" });
    expect(put).toHaveBeenCalledOnce();
  });

  it("a saved draft of the unit does not get in the way", async () => {
    open({ draft: { revision: "d", outdatedCount: 0, decisions: [decision(SINGLE, "accept")] } });

    await expect(send()).resolves.toMatchObject({ kind: "stands" });
  });
});
