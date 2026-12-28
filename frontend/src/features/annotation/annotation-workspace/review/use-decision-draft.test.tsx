/**
 * When a reviewer's decisions are saved and what each answer does
 * (annotation-review-unit ui-design §決策草稿; api-contract §自動再試; spec
 * review-draft). The platform is a small one of its own here, so the clock can
 * be a made-up one.
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/api/api-error";
import { updateReviewDraft } from "@/api/generated/label-suite";
import type {
  ReviewDecisionRequest,
  ReviewDraftRequest,
} from "@/api/generated/label-suite.schemas";
import { createQueryClient } from "@/app/query-client";
import { sameValue } from "@/lib/same-value";

import { answerItem } from "../answering/answer-blocks";
import { FREE_TEXT, SINGLE } from "../answering/answering-fixtures.test-helper";
import { decided, explained, type Decision } from "./review-decisions";
import { unitData, unitIdOf } from "./review-unit-data.test-helper";
import {
  changeCorrection,
  changeDecisions,
  getReview,
  hasLosableReviews,
  leaveReview,
  openReview,
  pruneUnsavedReviews,
  refreshReview,
  reviewKey,
} from "./unsaved-reviews";
import { useDecisionDraft } from "./use-decision-draft";

vi.mock("@/api/generated/label-suite", async (original) => ({
  ...(await original<object>()),
  updateReviewDraft: vi.fn(),
}));

const TASK = "task-1";
const SCOPE = { taskId: TASK, role: "reviewer", runType: "dry_run" } as const;
const keyOf = (n: number) =>
  reviewKey({ tabId: "tab-a", taskId: TASK, runType: "dry_run", unitId: unitIdOf(n) });
const KEY = keyOf(1);

/** What the platform has of each unit, and what it does with the next save. */
let stored: Map<string, { version: number; decisions: ReviewDecisionRequest[] }>;
let failing: ((unitId: string) => ApiError | null) | null;
/** Stored, but the answer is lost on the way. */
let isLosing: boolean;
/** How long an answer takes. */
let delay: number;
let sent: { unitId: string; body: ReviewDraftRequest; at: number }[];

const outcomes = { owed: vi.fn(), denied: vi.fn(), gone: vi.fn(), taken: vi.fn() };
const refused = (status: number, code: string) =>
  new ApiError({ kind: "http", status, code, message: code });
const OFFLINE = new ApiError({ kind: "network", message: "offline" });
const META = { traceId: "t", timestamp: "2026-12-28T00:00:00.000Z" };

const revisionOf = (unitId: string) => {
  const now = stored.get(unitId);
  return now === undefined ? "none" : `r:${String(now.version)}`;
};

beforeEach(() => {
  vi.useFakeTimers();
  pruneUnsavedReviews([]);
  for (const each of Object.values(outcomes)) each.mockReset();
  stored = new Map();
  failing = null;
  isLosing = false;
  delay = 0;
  sent = [];
  vi.mocked(updateReviewDraft).mockImplementation(async (_task, _role, unitId, body) => {
    sent.push({ unitId, body, at: Date.now() });
    const { revision, decisions } = body;
    const error = failing?.(unitId) ?? null;
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
    if (error !== null) throw error;
    const now = stored.get(unitId);
    if (!sameValue(now?.decisions, decisions)) {
      if (revision !== revisionOf(unitId)) throw refused(409, "REVIEW_DRAFT_CONFLICT");
      stored.set(unitId, { version: (now?.version ?? 0) + 1, decisions });
    }
    if (isLosing) throw OFFLINE;
    return { data: { revision: revisionOf(unitId) }, meta: META };
  });
});
afterEach(async () => {
  // A request that is under way has to end: a unit has one at a time, whatever the page.
  await vi.advanceTimersByTimeAsync(1_000);
  vi.useRealTimers();
});

/** Opens the n-th unit with what the platform has of it. */
function open(n = 1): void {
  const unitId = unitIdOf(n);
  const unit = unitData({
    unitId,
    draft: {
      revision: revisionOf(unitId),
      outdatedCount: 0,
      decisions: (stored.get(unitId)?.decisions ?? []).map(
        ({ outputType, decision, reason, edited }) => ({ outputType, decision, reason, edited }),
      ),
    },
  });
  openReview(keyOf(n), {
    unit,
    settings: "settings",
    outputTypes: [SINGLE, FREE_TEXT],
    item: answerItem(unit.fields, []),
    title: { sampleId: "s-1", annotator: null },
    position: n,
  });
}

function run(first = KEY) {
  const client = createQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(
    ({ key }) => useDecisionDraft({ scope: SCOPE, tabId: "tab-a", key, outcomes }),
    {
      wrapper,
      initialProps: { key: first },
    },
  );
}

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const decide = (made: Decision, n = 1, output = SINGLE) => {
  act(() => {
    changeDecisions(keyOf(n), (now) => decided(now, output.key, made));
  });
};
const explain = (reason: string, n = 1) => {
  act(() => {
    changeDecisions(keyOf(n), (now) => explained(now, SINGLE.key, reason));
  });
};
const review = (n = 1) => getReview(keyOf(n));
const madeOf = ({ body }: (typeof sent)[number]) =>
  body.decisions.map(({ decision, reason }) => [decision, reason]);

describe("什麼時候存", () => {
  it("a decision and its taking back are saved at once, whole, with the mark and the revision", async () => {
    open();
    run();
    decide("accept");
    await pass(0);
    expect(sent[0]?.body).toEqual({
      revision: "none",
      decisions: [
        {
          outputType: SINGLE.key,
          decision: "accept",
          reason: "",
          edited: false,
          answerMark: review()?.unit.answer.outputs[0]?.answerMark,
        },
      ],
    });
    decide("accept");
    await pass(0);

    expect(sent[1]?.body).toEqual({ revision: "r:1", decisions: [] });
    expect(review()).toMatchObject({ revision: "r:2", trouble: null });
    expect(hasLosableReviews()).toBe(false);
  });

  it("打字停下才存: half a second after the last key, once", async () => {
    open();
    run();
    decide("bypass");
    await pass(0);
    for (const reason of ["語", "語氣", "語氣不明"]) {
      explain(reason);
      await pass(400);
    }
    expect(sent).toHaveLength(1);
    await pass(100);

    expect(sent.slice(1).map(madeOf)).toEqual([[["bypass", "語氣不明"]]]);
  });

  it("離開欄位 and 換單位 save a reason at once", async () => {
    open();
    const { result, rerender } = run();
    decide("bypass");
    await pass(0);
    explain("一");
    act(() => {
      result.current.flush();
    });
    await pass(0);
    expect(sent.at(-1)?.body.decisions[0]?.reason).toBe("一");
    explain("二");
    act(() => {
      leaveReview(KEY);
      open(2);
    });
    rerender({ key: keyOf(2) });
    await pass(0);

    expect(sent.at(-1)).toMatchObject({ unitId: unitIdOf(1) });
    expect(sent.at(-1)?.body.decisions[0]?.reason).toBe("二");
  });

  it("leaving the page saves it, too, and what comes back is still taken", async () => {
    open();
    const { unmount } = run();
    decide("bypass");
    await pass(0);
    explain("離開前");
    delay = 50;
    unmount();
    await pass(60);

    expect(sent.at(-1)?.body.decisions[0]?.reason).toBe("離開前");
    expect(review()?.revision).toBe("r:2");
  });

  it("a hidden reason is not saved, and a correction after 「修正」 says that it is edited", async () => {
    open();
    run();
    decide("modify");
    await pass(0);
    explain("少一個");
    await pass(500);
    act(() => {
      changeCorrection(KEY, (outputs) =>
        outputs.map((each) =>
          each.key === SINGLE.key
            ? { ...each, value: { kind: "choice", label: "positive" } }
            : each,
        ),
      );
    });
    await pass(0);
    expect(sent.at(-1)?.body.decisions[0]).toMatchObject({ edited: true, reason: "少一個" });
    decide("accept");
    await pass(0);

    expect(sent.at(-1)?.body.decisions[0]).toMatchObject({ decision: "accept", reason: "" });
    expect(JSON.stringify(sent.map(({ body }) => body))).not.toContain("positive");
  });

  it("nothing is sent for a unit that was only opened", async () => {
    open();
    run();
    await pass(60_000);

    expect(sent).toEqual([]);
  });
});

describe("一個單位一次一個請求", () => {
  it("what is changed meanwhile waits, and only the last of it is sent, with the new revision", async () => {
    open();
    run();
    delay = 100;
    decide("accept");
    await pass(10);
    decide("bypass");
    decide("modify");
    await pass(10);
    expect(sent).toHaveLength(1);
    await pass(100);

    expect(sent).toHaveLength(2);
    expect(sent[1]?.body.revision).toBe("r:1");
    expect(sent.slice(1).map(madeOf)).toEqual([[["modify", ""]]]);
  });

  it("two units do not wait for each other", async () => {
    open(1);
    const { rerender } = run();
    delay = 100;
    decide("accept", 1);
    act(() => {
      leaveReview(KEY);
      open(2);
    });
    rerender({ key: keyOf(2) });
    decide("accept", 2);
    await pass(10);

    expect(sent.map(({ unitId }) => unitId)).toEqual([unitIdOf(1), unitIdOf(2)]);
  });
});

describe("沒有存進去時再試", () => {
  it("after 5, 15 and 30 seconds, then every 60, with the very same body, until it is saved", async () => {
    open();
    run();
    failing = () => OFFLINE;
    decide("accept");
    await pass(0);
    expect(review()?.trouble).toBe("failed");
    const start = sent[0]?.at ?? 0;
    await pass(175_000);
    expect(sent.map(({ at }) => (at - start) / 1000)).toEqual([0, 5, 20, 50, 110, 170]);
    expect(new Set(sent.map(({ body }) => JSON.stringify(body))).size).toBe(1);
    failing = null;
    await pass(60_000);

    expect(review()).toMatchObject({ trouble: null, revision: "r:1" });
    expect(hasLosableReviews()).toBe(false);
    const count = sent.length;
    await pass(120_000);
    expect(sent).toHaveLength(count);
  });

  it.each([
    ["500", refused(500, "INTERNAL_ERROR")],
    ["403 CSRF", refused(403, "CSRF_FAILED")],
    ["a time-out", new ApiError({ kind: "timeout", message: "late" })],
  ])("%s is tried again", async (_what, error) => {
    open();
    run();
    failing = () => error;
    decide("accept");
    await pass(5_000);

    expect(sent).toHaveLength(2);
    expect(outcomes.denied).not.toHaveBeenCalled();
  });

  it("網路恢復馬上試", async () => {
    open();
    run();
    failing = () => OFFLINE;
    decide("accept");
    await pass(1_000);
    failing = null;
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    await pass(0);

    expect(sent).toHaveLength(2);
    expect(review()?.trouble).toBeNull();
    await pass(60_000);
    expect(sent).toHaveLength(2);
  });

  it("不確定有沒有存入時不會誤判: the lost one goes first, the same, and then the new one", async () => {
    open();
    run();
    isLosing = true;
    decide("accept");
    await pass(0);
    isLosing = false;
    decide("bypass");
    await pass(5_000);

    expect(sent.map(({ body }) => body.revision)).toEqual(["none", "none", "r:1"]);
    expect(sent.map(madeOf)).toEqual([[["accept", ""]], [["accept", ""]], [["bypass", ""]]]);
    expect(review()).toMatchObject({ trouble: null, revision: "r:2" });
    expect(stored.get(unitIdOf(1))?.decisions[0]?.decision).toBe("bypass");
  });

  it("goes on for a unit he has left, and after the page was away", async () => {
    open(1);
    const { rerender, unmount } = run();
    failing = () => OFFLINE;
    decide("accept", 1);
    await pass(0);
    act(() => {
      leaveReview(KEY);
      open(2);
    });
    rerender({ key: keyOf(2) });
    await pass(5_000);
    expect(sent).toHaveLength(2);
    unmount();
    await pass(60_000);
    expect(sent).toHaveLength(2);
    failing = null;
    run(keyOf(2));
    await pass(0);

    expect(sent).toHaveLength(3);
    expect(review(1)?.trouble).toBeNull();
  });
});

describe("背景重讀不會蓋掉別的視窗", () => {
  it("the save goes with the snapshot's revision, is refused, and nothing is tried again", async () => {
    open();
    run();
    decide("accept");
    await pass(0);
    stored.set(unitIdOf(1), {
      version: 7,
      decisions: [
        { outputType: SINGLE.key, decision: "bypass", reason: "", edited: false, answerMark: "x" },
      ],
    });
    const before = review();
    if (before === null) throw new Error("not open");
    act(() => {
      refreshReview(KEY, {
        ...before.unit,
        draft: { revision: "r:7", outdatedCount: 0, decisions: [] },
      });
    });
    decide("modify");
    await pass(0);

    expect(sent.at(-1)?.body.revision).toBe("r:1");
    expect(review()).toMatchObject({ trouble: "newer" });
    expect(review()?.decisions[SINGLE.key]?.decision).toBe("modify");
    expect(stored.get(unitIdOf(1))).toMatchObject({ version: 7 });
    const count = sent.length;
    decide("accept");
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    await pass(120_000);
    expect(sent).toHaveLength(count);
    expect(hasLosableReviews()).toBe(true);
  });
});

describe("被拒絕時", () => {
  it.each([
    ["REVIEW_UNIT_NOT_REVIEWABLE", 409, "taken"],
    ["REVIEW_OWN_ITEM_PENDING", 409, "owed"],
    ["PERMISSION_DENIED", 403, "denied"],
    ["NOT_FOUND", 404, "gone"],
  ] as const)("%s: %s %s, once, and it is not tried again", async (code, status, outcome) => {
    open();
    run();
    failing = () => refused(status, code);
    decide("accept");
    await pass(120_000);

    expect(sent).toHaveLength(1);
    expect(outcomes[outcome]).toHaveBeenCalledOnce();
    if (outcome === "taken") expect(outcomes.taken).toHaveBeenCalledWith(KEY);
    // The page says itself what has become of the unit.
    expect(review()?.trouble).toBeNull();
  });

  it("a unit he has left is only dropped, whatever became of it", async () => {
    open(1);
    const { rerender } = run();
    delay = 50;
    failing = (unitId) => (unitId === unitIdOf(1) ? refused(404, "NOT_FOUND") : null);
    decide("accept", 1);
    act(() => {
      leaveReview(KEY);
      open(2);
    });
    rerender({ key: keyOf(2) });
    await pass(60);

    expect(outcomes.gone).not.toHaveBeenCalled();
    expect(outcomes.taken).toHaveBeenCalledExactlyOnceWith(KEY);
  });

  it.each([
    ["ANNOTATION_REQUEST_TOO_LARGE", 413],
    ["VALIDATION_FAILED", 422],
  ])("%s: said, not tried again by itself, but with the next change", async (code, status) => {
    open();
    run();
    failing = () => refused(status, code);
    decide("accept");
    await pass(120_000);
    expect(sent).toHaveLength(1);
    expect(review()?.trouble).toBe("refused");
    failing = null;
    decide("bypass");
    await pass(0);

    expect(sent).toHaveLength(2);
    expect(review()?.trouble).toBeNull();
  });

  it("nothing is told when the page has gone meanwhile", async () => {
    open();
    const { unmount } = run();
    delay = 50;
    failing = () => refused(403, "PERMISSION_DENIED");
    decide("accept");
    unmount();
    await pass(60);

    expect(outcomes.denied).not.toHaveBeenCalled();
  });
});
