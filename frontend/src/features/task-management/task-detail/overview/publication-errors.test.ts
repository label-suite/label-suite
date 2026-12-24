/**
 * What a publication that did not succeed does to the screen (ui-design
 * §發布被拒絕; api-contract §createTaskPublication 錯誤; spec task-publication
 * 「發布被擋下時說明原因並更新畫面」): sorted by status and code, never by the
 * backend's message.
 */
import { describe, expect, it } from "vitest";

import { ApiError } from "@/api/api-error";
import type { ErrorDetail, TaskOverviewData } from "@/api/generated/label-suite.schemas";

import {
  ERROR_TRACE_ID,
  draftOption,
  draftOverview,
  nextRoundOption,
  officialOption,
  refusal,
  roundData,
  runningOverview,
  waitingOverview,
  zhText,
} from "./overview-fixtures.test-helper";
import {
  classifyPublicationError,
  keepsRevisionNotes,
  noteErrorText,
  publicationNotice,
} from "./publication-errors";

const CHANGED = "任務剛剛有變動，這次沒有發布。畫面已更新，請確認後再試一次。";
const NO_RESULT = "沒有收到發布的結果。請再按一次，不會重複發布。";

function http(status: number, code: string, fieldErrors: ErrorDetail[] | null = null): ApiError {
  return new ApiError({
    kind: "http",
    message: "CANARY-message",
    status,
    code,
    traceId: ERROR_TRACE_ID,
    fieldErrors,
  });
}

function invalid(...errors: ErrorDetail[]): ApiError {
  return http(400, "TASK_PUBLICATION_INVALID", errors);
}

/** The notice after `error` on publishing `kind`, with the overview read again. */
function notice(error: unknown, kind: "dry_run" | "official_run", overview: TaskOverviewData) {
  return publicationNotice(classifyPublicationError(error), kind, overview, zhText);
}

describe("classifyPublicationError", () => {
  it("sorts a refusal's items into note fields and conditions, skipping unknown codes", () => {
    const failure = classifyPublicationError(
      invalid(
        refusal("note_required", "revisionNotes.priorRoundFindings"),
        refusal("too_long", "revisionNotes.guidelineChangeSummary"),
        refusal("invalid_characters", "revisionNotes.noChangeReason"),
        refusal("annotators_short"),
        refusal("from_the_future"),
        refusal("note_required", "revisionNotes.fromTheFuture"),
        refusal("toString", "revisionNotes.priorRoundFindings"),
      ),
    );

    expect(failure).toEqual({
      kind: "refused",
      notes: [
        { field: "priorRoundFindings", problem: "required" },
        { field: "guidelineChangeSummary", problem: "tooLong" },
        { field: "noChangeReason", problem: "invalidCharacters" },
      ],
      conditions: ["annotators_short"],
    });
  });

  it("groups the records without an answer by file, in the platform's order, and leaves the readiness out", () => {
    const failure = classifyPublicationError(
      invalid(
        refusal("dataset_not_ready"),
        refusal("missing_answer_total", "dataset.missingAnswerTotal.60"),
        refusal("missing_answer", "dataset.files.1.records.3"),
        refusal("missing_answer", "dataset.files.1.records.12"),
        refusal("missing_answer", "dataset.files.2.records.1"),
      ),
    );

    expect(failure).toEqual({
      kind: "refused",
      notes: [],
      conditions: [],
      missingAnswers: {
        total: 60,
        files: [
          { ordinal: 1, rows: [3, 12] },
          { ordinal: 2, rows: [1] },
        ],
      },
    });
    // The card says it, so there is no notice besides; another condition still has one.
    expect(publicationNotice(failure, "dry_run", draftOverview(), zhText)).toBeNull();
    const both = invalid(
      refusal("missing_answer_total", "dataset.missingAnswerTotal.1"),
      refusal("annotators_short"),
    );
    const short = draftOverview({
      publications: [draftOption({ annotators: { met: false, actual: 2 } })],
    });
    expect(notice(both, "dry_run", short)).toMatchObject({ variant: "error" });
  });

  it.each([
    ["an unknown code only", invalid(refusal("from_the_future"))],
    ["no item at all", http(400, "TASK_PUBLICATION_INVALID")],
    ["another 400", http(400, "FROM_THE_FUTURE")],
  ])("a 400 is always a refusal: %s", (_name, error) => {
    expect(classifyPublicationError(error)).toEqual({ kind: "refused", notes: [], conditions: [] });
  });

  it.each(["TASK_PUBLICATION_STATE_CHANGED", "TASK_PUBLICATION_CONFLICT"])(
    "409 %s says the task changed",
    (code) => {
      expect(classifyPublicationError(http(409, code))).toEqual({ kind: "changed" });
    },
  );

  it.each([
    [401, "AUTH_REQUIRED"],
    [403, "PERMISSION_DENIED"],
    [404, "NOT_FOUND"],
  ])("%i %s is lost access", (status, code) => {
    expect(classifyPublicationError(http(status, code))).toEqual({ kind: "accessLoss" });
  });

  it.each([
    [500, "INTERNAL_ERROR"],
    [403, "CSRF_FAILED"],
    [422, "VALIDATION_FAILED"],
    [413, "TASK_SETTINGS_REQUEST_TOO_LARGE"],
    [503, "FROM_THE_FUTURE"],
  ])("%i %s leaves the result unknown, with its trace id", (status, code) => {
    expect(classifyPublicationError(http(status, code))).toEqual({
      kind: "unknown",
      traceId: ERROR_TRACE_ID,
    });
  });

  it.each([
    ["a lost connection", new ApiError({ kind: "network", message: "x" })],
    ["a timeout", new ApiError({ kind: "timeout", message: "x" })],
    ["anything else", new Error("boom")],
  ])("%s leaves the result unknown, with no trace id", (_name, error) => {
    expect(classifyPublicationError(error)).toEqual({ kind: "unknown", traceId: null });
  });
});

describe("publicationNotice", () => {
  const EMPTY_POOL = { officialPool: { met: false, actual: 0 } };
  const ONE_SHORT = { annotators: { met: false, actual: 2 } };

  it("資料池與人數都不足: the pool, 「；」, then the people, as an error that stays", () => {
    const overview = waitingOverview({
      publications: [officialOption({ ...EMPTY_POOL, ...ONE_SHORT })],
    });

    expect(
      notice(
        invalid(refusal("annotators_short"), refusal("official_pool_short")),
        "official_run",
        overview,
      ),
    ).toEqual({
      variant: "error",
      message:
        "正式標記池剩餘 0 筆，無法開始正式標記；啟用中成員人數不足，無法發布：標記員還差 1 位",
      placement: "bottom-end",
    });
  });

  it("drops the full stop before 「；」 and puts the IAA between the pool and the people", () => {
    const overview = waitingOverview({
      rounds: [roundData({ iaaStatus: "failed" })],
      publications: [
        nextRoundOption({
          ...ONE_SHORT,
          reviewers: { met: false, actual: 0 },
          nonArbiterReviewers: { met: false, actual: 0 },
          officialPoolAfterSampling: { met: false, required: 1, actual: 0 },
          iaaComputed: { met: false },
        }),
      ],
    });

    const message = notice(
      invalid(
        refusal("annotators_short"),
        refusal("reviewers_short"),
        refusal("non_arbiter_reviewers_short"),
        refusal("official_pool_short"),
        refusal("iaa_not_computed"),
      ),
      "dry_run",
      overview,
    )?.message;

    expect(message).toBe(
      "每回合抽樣 1 筆，超過目前可用的 0 筆，至少要留 1 筆給正式標記。要再試標，請先退回草稿；" +
        "IAA 計算失敗，請重試計算；" +
        "啟用中成員人數不足，無法發布：標記員還差 1 位、審核員還差 1 位",
    );
  });

  it.each([
    ["dry_run", draftOption, draftOverview],
    ["official_run", officialOption, waitingOverview],
  ] as const)("發布被擋下的通知不寫沒有勾選: %s", (kind, option, overview) => {
    const nobody = {
      reviewers: { met: false, actual: 0 },
      nonArbiterReviewers: { met: false, actual: 0 },
    };

    expect(
      notice(
        invalid(refusal("reviewers_short"), refusal("non_arbiter_reviewers_short")),
        kind,
        overview({ publications: [option(nobody, { unselectedReviewerCount: 1 })] }),
      )?.message,
    ).toBe("啟用中成員人數不足，無法發布：審核員還差 1 位");
  });

  it("keeps the last reason's own full stop", () => {
    const overview = waitingOverview({
      publications: [
        nextRoundOption({ officialPoolAfterSampling: { met: false, required: 1, actual: 0 } }),
      ],
    });

    expect(notice(invalid(refusal("official_pool_short")), "dry_run", overview)?.message).toMatch(
      /請先退回草稿。$/,
    );
  });

  it.each<[string, string, TaskOverviewData, string]>([
    [
      "a pending IAA",
      "iaa_not_computed",
      waitingOverview({
        rounds: [roundData({ iaaStatus: "pending" })],
        publications: [nextRoundOption({ iaaComputed: { met: false } })],
      }),
      "IAA 計算中，完成後才能繼續",
    ],
    [
      "only arbiters",
      "non_arbiter_reviewers_short",
      draftOverview({
        publications: [draftOption({ nonArbiterReviewers: { met: false, actual: 0 } })],
      }),
      "啟用中成員人數不足，無法發布：至少需 1 位未被指定為仲裁者的啟用中審核員",
    ],
    [
      "no dataset",
      "dataset_missing",
      draftOverview({
        publications: [draftOption({ officialPoolAfterSampling: { met: false, actual: null } })],
      }),
      "這個任務還沒有資料集",
    ],
    [
      "a dataset that is not ready",
      "dataset_not_ready",
      waitingOverview({ publications: [nextRoundOption({ datasetReady: { met: false } })] }),
      "資料集還沒有準備好，暫時不能發布",
    ],
    [
      "a draft's pool",
      "official_pool_short",
      draftOverview({
        publications: [
          draftOption({ officialPoolAfterSampling: { met: false, required: 5, actual: 4 } }),
        ],
      }),
      "依目前抽樣數，發布後正式標記池將剩 0 筆，請調降抽樣數",
    ],
  ])("words %s", (_name, code, overview, message) => {
    expect(notice(invalid(refusal(code)), "dry_run", overview)?.message).toBe(message);
  });

  it("被拒絕的原因有不認得的代碼: words the known one, and says the task changed without any", () => {
    const overview = draftOverview({ publications: [draftOption(ONE_SHORT)] });

    expect(
      notice(invalid(refusal("from_the_future"), refusal("annotators_short")), "dry_run", overview)
        ?.message,
    ).toBe("啟用中成員人數不足，無法發布：標記員還差 1 位");
    expect(notice(invalid(refusal("from_the_future")), "dry_run", overview)).toEqual({
      variant: "warning",
      message: CHANGED,
      placement: "bottom-end",
    });
  });

  it.each<[string, TaskOverviewData]>([
    ["every condition holds", draftOverview()],
    ["the publication is no longer offered", runningOverview()],
  ])("says the task changed when, once read again, %s", (_name, overview) => {
    expect(notice(invalid(refusal("annotators_short")), "dry_run", overview)?.message).toBe(
      CHANGED,
    );
  });

  it("任務剛有變動: a 409 is a warning", () => {
    expect(
      notice(http(409, "TASK_PUBLICATION_STATE_CHANGED"), "dry_run", waitingOverview()),
    ).toEqual({ variant: "warning", message: CHANGED, placement: "bottom-end" });
  });

  it("沒有收到發布的結果: an error with the trace id when there is one", () => {
    expect(notice(http(500, "INTERNAL_ERROR"), "dry_run", waitingOverview())).toEqual({
      variant: "error",
      message: NO_RESULT,
      traceId: ERROR_TRACE_ID,
      placement: "bottom-end",
    });
  });

  it.each([
    ["a conflict", http(409, "TASK_PUBLICATION_CONFLICT")],
    ["a refused condition", invalid(refusal("annotators_short"))],
  ])("claims no update after %s when the task could not be read again", (_name, error) => {
    expect(publicationNotice(classifyPublicationError(error), "dry_run", null, zhText)).toEqual({
      variant: "error",
      message: "任務剛剛有變動，這次沒有發布。",
      description: "這個分頁載入失敗",
      placement: "bottom-end",
    });
  });

  it("says the reading failed when the fields say the rest", () => {
    const fields = invalid(refusal("too_long", "revisionNotes.priorRoundFindings"));

    expect(publicationNotice(classifyPublicationError(fields), "dry_run", null, zhText)).toEqual({
      variant: "error",
      message: "這個分頁載入失敗",
      description: "其他分頁仍然可以使用。重試會重新載入整個頁面。",
      placement: "bottom-end",
    });
  });

  it("raises nothing for errors shown at the fields, or for lost access", () => {
    const fields = invalid(refusal("note_required", "revisionNotes.priorRoundFindings"));

    expect(notice(fields, "dry_run", waitingOverview())).toBeNull();
    expect(notice(http(403, "PERMISSION_DENIED"), "dry_run", waitingOverview())).toBeNull();
  });
});

describe("noteErrorText", () => {
  it.each([
    ["priorRoundFindings", "required", "請填寫前一輪發現摘要。"],
    [
      "guidelineChangeSummary",
      "required",
      "請填寫指引異動摘要，或勾選「本輪未變更指引」並說明理由。",
    ],
    ["noChangeReason", "required", "勾選「本輪未變更指引」時，請填寫未變更理由。"],
    ["priorRoundFindings", "tooLong", "最多 10,000 字，目前 10,001 字，請刪減後再建立。"],
    ["noChangeReason", "invalidCharacters", "內容有無法儲存的字元，請重新輸入這一欄。"],
  ] as const)("words %s %s", (field, problem, text) => {
    expect(noteErrorText({ field, problem }, 10_001, zhText)).toBe(text);
  });
});

describe("keepsRevisionNotes", () => {
  const R1_SEEN = { cycleNo: 1, latestRoundNo: 1 };
  const kept = (error: unknown, overview: TaskOverviewData) =>
    keepsRevisionNotes(classifyPublicationError(error), R1_SEEN, overview);
  const CONFLICT = http(409, "TASK_PUBLICATION_CONFLICT");

  it("keeps the dialog after a refusal and after no result", () => {
    expect(kept(invalid(refusal("annotators_short")), waitingOverview())).toBe(true);
    expect(kept(http(500, "INTERNAL_ERROR"), waitingOverview())).toBe(true);
  });

  it("任務剛有變動: keeps it only while the same round still waits", () => {
    expect(kept(CONFLICT, waitingOverview())).toBe(true);
    expect(kept(CONFLICT, runningOverview())).toBe(false);
    expect(kept(CONFLICT, waitingOverview({ currentRoundNo: 2 }))).toBe(false);
  });

  it("停在前一輪的畫面不能發布: the notes for R1 of cycle 1 are not for R1 of cycle 2", () => {
    const next = roundData({ cycleNo: 2 });
    const overview = waitingOverview({ currentCycleNo: 2, rounds: [roundData(), next] });
    expect(kept(CONFLICT, overview)).toBe(false);
  });

  it("keeps it when nobody could read whether the task moved on", () => {
    expect(keepsRevisionNotes(classifyPublicationError(CONFLICT), R1_SEEN, null)).toBe(true);
  });

  it("closes it when access is lost", () => {
    expect(kept(http(404, "NOT_FOUND"), waitingOverview())).toBe(false);
  });
});
