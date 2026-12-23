/**
 * What the answer to a return to draft, a completion or a retry does to the
 * screen (ui-design §沒有成功時; spec task-lifecycle 「三個動作沒有成功時說明
 * 原因」): every row of that table, and codes this version does not know.
 */
import { describe, expect, it } from "vitest";

import type { ErrorDetail, TaskOverviewData } from "@/api/generated/label-suite.schemas";

import type { ActionFailure } from "./action-failure";
import {
  checkReason,
  lifecycleOutcome,
  reasonErrorText,
  type LifecycleAttempt,
} from "./lifecycle-errors";
import {
  ERROR_TRACE_ID,
  computedRound,
  cycleData,
  draftOverview,
  officialOverview,
  officialProgress,
  outputData,
  refusal,
  roundData,
  runningOverview,
  sentBackCycle,
  waitingOverview,
  zhText,
} from "./overview-fixtures.test-helper";
import type { LifecycleAction } from "./publish-store";

const REASON = "測試用的退回原因";
const ATTEMPTS: Record<LifecycleAction, LifecycleAttempt> = {
  returned_to_draft: { action: "returned_to_draft", cycleNo: 1, roundNo: 1, reason: REASON },
  completed: { action: "completed", cycleNo: 1, roundNo: 1, reason: "" },
  iaa_retry: { action: "iaa_retry", cycleNo: 1, roundNo: 1, reason: "" },
};
const ACTIONS = Object.values(ATTEMPTS).map(({ action }) => action);

const FAILED = waitingOverview({ rounds: [roundData({ iaaStatus: "failed" })] });

/** The overview each action was pressed on. */
const UNCHANGED: Record<LifecycleAction, TaskOverviewData> = {
  returned_to_draft: waitingOverview(),
  completed: officialOverview(),
  iaa_retry: FAILED,
};

/** The overview once each action has been done. */
const DONE: Record<LifecycleAction, TaskOverviewData> = {
  returned_to_draft: draftOverview({ cycles: [sentBackCycle(REASON)], rounds: [roundData()] }),
  completed: officialOverview({
    status: "completed",
    progress: null,
    cycles: [cycleData({ closeReason: "completed" })],
  }),
  iaa_retry: waitingOverview({ rounds: [roundData({ iaaStatus: "pending" })] }),
};

const SUCCEEDED: Record<LifecycleAction, string | null> = {
  returned_to_draft: "任務已退回草稿",
  completed: "任務已標記完成",
  iaa_retry: null,
};
const CHANGED: Record<LifecycleAction, string> = {
  returned_to_draft: "任務剛剛有變動，這次沒有退回草稿。畫面已更新，請確認後再試一次。",
  completed: "任務剛剛有變動，這次沒有標記完成。畫面已更新，請確認後再試一次。",
  iaa_retry: "任務剛剛有變動，這次沒有重試計算。畫面已更新，請確認後再試一次。",
};
const NO_RESULT: Record<LifecycleAction, string> = {
  returned_to_draft: "沒有收到退回草稿的結果。請再按一次，不會重複退回。",
  completed: "沒有收到標記完成的結果。請再按一次，不會重複處理。",
  iaa_retry: "沒有收到重試計算的結果。請再按一次，不會同時算兩次。",
};

const UNKNOWN: ActionFailure = { kind: "unknown", traceId: ERROR_TRACE_ID };
const refused = (...errors: ErrorDetail[]): ActionFailure => ({ kind: "refused", errors });

function failed(
  action: LifecycleAction,
  failure: ActionFailure,
  overview: TaskOverviewData | null = UNCHANGED[action],
) {
  return lifecycleOutcome(ATTEMPTS[action], { ok: false, failure, overview }, zhText);
}

describe("a success", () => {
  it.each(ACTIONS)("%s", (action) => {
    const outcome = lifecycleOutcome(ATTEMPTS[action], { ok: true, queued: true }, zhText);

    expect(outcome).toMatchObject({ done: true, closes: true, reasonProblem: null });
    expect(outcome.notice?.message ?? null).toBe(SUCCEEDED[action]);
    if (outcome.notice !== null) expect(outcome.notice.variant).toBe("success");
  });

  it("計算服務無法使用: says nothing was started, and the retry is still to be done", () => {
    const outcome = lifecycleOutcome(ATTEMPTS.iaa_retry, { ok: true, queued: false }, zhText);

    expect(outcome).toMatchObject({
      done: false,
      notice: {
        variant: "error",
        message: "計算服務目前無法使用，這次沒有開始計算。請稍後再重試。",
        placement: "bottom-end",
      },
    });
  });
});

describe("the wanted result is there already", () => {
  it.each(
    ACTIONS.flatMap((action) => [
      [action, "a 409", { kind: "changed" }] as const,
      [action, "no answer", UNKNOWN] as const,
    ]),
  )("%s after %s is a success", (action, _name, failure) => {
    expect(failed(action, failure, DONE[action])).toEqual(
      lifecycleOutcome(ATTEMPTS[action], { ok: true, queued: true }, zhText),
    );
  });

  it.each([
    ["a 409", { kind: "changed" }],
    ["no answer", UNKNOWN],
  ] as const)(
    "sent back for another reason is someone else's doing, after %s",
    (_name, failure) => {
      const others = draftOverview({
        cycles: [sentBackCycle("別人的原因")],
        rounds: [roundData()],
      });

      expect(failed("returned_to_draft", failure, others)).toMatchObject({
        done: false,
        closes: true,
        notice: { variant: "warning", message: CHANGED.returned_to_draft },
      });
    },
  );

  it("compares the kept reason with the one sent, an empty one too", () => {
    const overview = draftOverview({ cycles: [sentBackCycle("")], rounds: [roundData()] });
    const attempt = { ...ATTEMPTS.returned_to_draft, reason: "" };

    const outcome = lifecycleOutcome(
      attempt,
      { ok: false, failure: { kind: "changed" }, overview },
      zhText,
    );

    expect(outcome.done).toBe(true);
  });

  it("looks at the round that was sent, not at R1 of the next cycle", () => {
    const next = waitingOverview({
      currentCycleNo: 2,
      cycles: [sentBackCycle("別人的原因"), cycleData({ cycleNo: 2 })],
      rounds: [roundData({ iaaStatus: "failed" }), computedRound([outputData()], { cycleNo: 2 })],
    });

    expect(failed("iaa_retry", { kind: "changed" }, next).done).toBe(false);
  });
});

describe("別人剛改過任務", () => {
  it.each(ACTIONS)("%s: a warning that the page is up to date", (action) => {
    expect(failed(action, { kind: "changed" })).toEqual({
      done: false,
      closes: false,
      reasonProblem: null,
      notice: { variant: "warning", message: CHANGED[action], placement: "bottom-end" },
    });
  });

  it.each([
    ["in the same round", waitingOverview(), false],
    ["in the next round", runningOverview({ currentRoundNo: 2 }), true],
    ["in R1 of the next cycle", waitingOverview({ currentCycleNo: 2 }), true],
    ["in the official run", officialOverview(), true],
  ])("the dialog stays only while the task still waits %s", (_name, overview, closes) => {
    expect(failed("returned_to_draft", { kind: "changed" }, overview).closes).toBe(closes);
  });

  it.each(ACTIONS)("%s: claims nothing when the page could not be read again", (action) => {
    expect(failed(action, { kind: "changed" }, null)).toMatchObject({
      done: false,
      closes: false,
      notice: { variant: "error", message: "這個分頁載入失敗" },
    });
  });
});

describe("沒有收到結果", () => {
  it.each(ACTIONS.flatMap((action) => [[action, true] as const, [action, false] as const]))(
    "%s: press again, with the trace id and the dialog kept (read again: %s)",
    (action, read) => {
      expect(failed(action, UNKNOWN, read ? UNCHANGED[action] : null)).toEqual({
        done: false,
        closes: false,
        reasonProblem: null,
        notice: {
          variant: "error",
          message: NO_RESULT[action],
          traceId: ERROR_TRACE_ID,
          placement: "bottom-end",
        },
      });
    },
  );
});

describe("動作途中失去權限", () => {
  it.each(ACTIONS)("%s: the dialog closes and the page says it", (action) => {
    expect(failed(action, { kind: "accessLoss" }, null)).toEqual({
      done: false,
      closes: true,
      reasonProblem: null,
      notice: null,
    });
  });
});

describe("標記完成被擋下", () => {
  const blocked = officialOverview({
    progress: officialProgress({ disputesResolved: 2, exceptionsResolved: 1 }),
  });

  it("標記完成被擋下時列出全部原因, in the list's order and with the new counts", () => {
    const outcome = failed(
      "completed",
      refused(refusal("exceptions_open"), refusal("disputes_open"), refusal("from_the_future")),
      blocked,
    );

    expect(outcome).toMatchObject({
      done: false,
      notice: {
        variant: "error",
        message:
          "結案前置條件尚未滿足，無法標記完成：尚有 2 個審核單位處於爭議中、最終例外池尚有 1 項待處置",
        placement: "bottom-end",
      },
    });
    expect(JSON.stringify(outcome)).not.toContain("CANARY");
  });

  it.each([
    ["everything holds by now", refused(refusal("disputes_open")), officialOverview()],
    ["no code is known", refused(refusal("from_the_future")), blocked],
    ["there is no code at all", refused(), blocked],
  ])("says the task changed when %s", (_name, failure, overview) => {
    expect(failed("completed", failure, overview).notice?.message).toBe(CHANGED.completed);
  });
});

describe("a refused reason", () => {
  it.each([
    ["too_long", "tooLong"],
    ["invalid_characters", "invalidCharacters"],
  ])("%s goes to the field, and the dialog stays", (code, reasonProblem) => {
    expect(failed("returned_to_draft", refused(refusal(code, "reason")))).toEqual({
      done: false,
      closes: false,
      reasonProblem,
      notice: null,
    });
  });

  it("an unknown code says the task changed", () => {
    const outcome = failed("returned_to_draft", refused(refusal("toString", "reason")));

    expect(outcome.reasonProblem).toBeNull();
    expect(outcome.notice?.message).toBe(CHANGED.returned_to_draft);
  });
});

describe("checkReason", () => {
  it.each([
    ["nothing", "", null],
    ["spaces alone", "  \n ", null],
    ["500 characters", "字".repeat(500), null],
    ["500 between spaces", `  ${"字".repeat(500)}\n`, null],
    ["501", "字".repeat(501), "tooLong"],
    ["500 outside the basic plane", "𠮷".repeat(500), null],
    ["one that cannot be kept", "a\u0000b", "invalidCharacters"],
  ])("%s", (_name, text, problem) => {
    expect(checkReason(text)).toBe(problem);
  });

  it("words the problem with the count that is checked", () => {
    expect(reasonErrorText("tooLong", ` ${"𠮷".repeat(1200)} `, zhText)).toBe(
      "最多 500 字，目前 1,200 字，請刪減後再退回。",
    );
    expect(reasonErrorText("invalidCharacters", "a\u0000", zhText)).toBe(
      "內容有無法儲存的字元，請重新輸入這一欄。",
    );
  });
});
