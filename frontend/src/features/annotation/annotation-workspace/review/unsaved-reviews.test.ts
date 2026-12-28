/**
 * What a reviewer has not saved, kept outside the page (spec review-draft; the
 * snapshot of api-contract §一個單位在畫面上是一份快照).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ReviewWorkspaceUnitContentData } from "@/api/generated/label-suite.schemas";

import { answerItem } from "../answering/answer-blocks";
import { FREE_TEXT, SINGLE } from "../answering/answering-fixtures.test-helper";
import { decided, explained, type Decision } from "./review-decisions";
import { decision, reviewed, unitData, unitIdOf } from "./review-unit-data.test-helper";
import { bodyOf } from "./review-snapshot";
import {
  changeCorrection,
  changeDecisions,
  discardReview,
  discardTabReviews,
  draftConflicts,
  draftFailed,
  draftRefused,
  draftSaved,
  getReview,
  hasLosableReviews,
  hasMarkedReviews,
  isOpenReview,
  leaveReview,
  losableReviews,
  openReview,
  placeReview,
  pruneUnsavedReviews,
  refreshReview,
  rememberDraft,
  reviewKey,
  subscribeUnsavedReviews,
  type ReviewPlace,
} from "./unsaved-reviews";

const OUTPUTS = [SINGLE, FREE_TEXT];
const PLACE: ReviewPlace = {
  tabId: "tab-a",
  taskId: "task-1",
  runType: "dry_run",
  unitId: unitIdOf(1),
};
const keyOf = (n: number, more: Partial<ReviewPlace> = {}) =>
  reviewKey({ ...PLACE, unitId: unitIdOf(n), ...more });
const KEY = keyOf(1);

const read = (n: number, more: Partial<ReviewWorkspaceUnitContentData> = {}) =>
  unitData({ unitId: unitIdOf(n), ...more });

function open(n = 1, unit = read(n), key = keyOf(n)) {
  return openReview(key, {
    unit,
    settings: "settings",
    outputTypes: OUTPUTS,
    item: answerItem(unit.fields, []),
    title: {
      sampleId: "s-1",
      annotator: { annotatorId: String(n), name: `標記員${String(n)}`, code: null },
    },
    position: n,
  });
}

const decide = (output: { key: string }, made: Decision, key = KEY) => {
  changeDecisions(key, (now) => decided(now, output.key, made));
};
const explain = (output: { key: string }, reason: string, key = KEY) => {
  changeDecisions(key, (now) => explained(now, output.key, reason));
};
/** Writes another text into the correction. */
const write = (text: string, key = KEY) =>
  changeCorrection(key, (outputs) =>
    outputs.map((each) =>
      each.key === FREE_TEXT.key ? { ...each, value: { kind: "text", text } } : each,
    ),
  );
const review = (key = KEY) => {
  const found = getReview(key);
  if (found === null) throw new Error("not open");
  return found;
};
const madeOf = (key = KEY) =>
  OUTPUTS.map((output) => review(key).decisions[output.key]?.decision ?? null);
const textOf = (key = KEY) =>
  review(key).content.find(({ outputType }) => outputType === FREE_TEXT.key)?.value;
/** Saves what the unit holds now, as the platform would. */
function save(revision: string, key = KEY): void {
  const sent = rememberDraft(key);
  if (sent === null) throw new Error("nothing to save");
  draftSaved(key, sent, revision);
}
/** The unit as it is after the annotator changed the text. */
const answeredAnew = (more: Partial<ReviewWorkspaceUnitContentData> = {}) =>
  read(1, {
    answer: {
      revision: "answer-2",
      outputs: [
        reviewed(SINGLE, { paths: [["negative"]] }),
        reviewed(FREE_TEXT, { text: "CANARY-新的回答" }),
      ],
    },
    ...more,
  });

beforeEach(() => {
  pruneUnsavedReviews([]);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("打開一個單位", () => {
  it("starts with the answer under review and the decisions that were saved", () => {
    const notes = open(
      1,
      read(1, {
        draft: {
          revision: "r:1",
          outdatedCount: 0,
          decisions: [decision(SINGLE, "bypass", { reason: "語氣不明" })],
        },
      }),
    );

    expect(notes).toEqual({ outdated: 0, isLost: false });
    expect(madeOf()).toEqual(["bypass", null]);
    expect(review().decisions[SINGLE.key]?.reason).toBe("語氣不明");
    expect(textOf()).toEqual({ text: "CANARY-原來的回答" });
    expect(hasLosableReviews("tab-a")).toBe(false);
    expect(hasMarkedReviews("tab-a")).toBe(true);
  });

  it("重新整理後修正過的那幾種要重來: a decision on a correction that is gone is not restored", () => {
    const notes = open(
      1,
      read(1, {
        draft: {
          revision: "r:1",
          outdatedCount: 1,
          decisions: [decision(FREE_TEXT, "modify", { edited: true }), decision(SINGLE, "accept")],
        },
      }),
    );

    expect(notes).toEqual({ outdated: 1, isLost: true });
    expect(madeOf()).toEqual(["accept", null]);
    // It was saved once and is not his last word: nothing waits to be saved.
    expect(hasLosableReviews("tab-a")).toBe(false);
  });

  it("one that cannot be decided has the answer to look at, and nothing to keep", () => {
    open(1, read(1, { branch: "finalized", state: "finalized", draft: null }));
    decide(SINGLE, "accept");
    write("改");

    expect(madeOf()).toEqual([null, null]);
    expect(textOf()).toEqual({ text: "CANARY-原來的回答" });
    expect(hasMarkedReviews()).toBe(false);
  });
});

describe("快照整份換或整份不換", () => {
  it("a later reading of the open unit changes nothing but the branch", () => {
    open();
    decide(SINGLE, "accept");
    save("r:1");
    const before = review();

    const changed = refreshReview(
      KEY,
      answeredAnew({ draft: { revision: "r:9", outdatedCount: 1, decisions: [] } }),
    );

    expect(changed).toBe(false);
    expect(review()).toBe(before);
    expect(bodyOf(review()).map(({ answerMark }) => answerMark)).toEqual([
      before.unit.answer.outputs[0]?.answerMark,
    ]);
  });

  it("another branch takes everything of it away, and the whole unit is the new one", () => {
    open();
    decide(SINGLE, "accept");
    write("改過");
    const now = answeredAnew({ branch: "not_assigned", draft: null });

    expect(refreshReview(KEY, now)).toBe(true);
    expect(review().unit).toBe(now);
    expect(madeOf()).toEqual([null, null]);
    expect(textOf()).toEqual({ text: "CANARY-新的回答" });
    expect(hasLosableReviews()).toBe(false);
  });

  it("no other unit is touched by it", () => {
    open();
    leaveReview(KEY);
    expect(refreshReview(KEY, answeredAnew())).toBe(false);
    expect(isOpenReview(KEY)).toBe(false);
  });
});

describe("一個單位一份，任務與階段分開", () => {
  it("修正內容換單位還在", () => {
    open(1);
    decide(FREE_TEXT, "modify");
    write("改過的回答");
    save("r:1");
    leaveReview(KEY);
    open(2);
    expect(textOf(keyOf(2))).toEqual({ text: "CANARY-原來的回答" });
    leaveReview(keyOf(2));

    const notes = open(
      1,
      read(1, {
        draft: {
          revision: "r:1",
          outdatedCount: 0,
          decisions: [decision(FREE_TEXT, "modify", { edited: true })],
        },
      }),
    );

    expect(notes).toEqual({ outdated: 0, isLost: false });
    expect(textOf()).toEqual({ text: "改過的回答" });
    expect(madeOf()).toEqual([null, "modify"]);
  });

  it("another tab, task or stage has its own", () => {
    open();
    write("改過");
    for (const more of [{ tabId: "tab-b" }, { taskId: "task-2" }, { runType: "official_run" }]) {
      const other = keyOf(1, more as Partial<ReviewPlace>);
      open(1, read(1), other);
      expect(textOf(other)).toEqual({ text: "CANARY-原來的回答" });
    }
  });

  it("a unit he only looked at is forgotten once he opens another one", () => {
    open(1);
    leaveReview(KEY);
    open(2);

    expect(getReview(KEY)).toBeNull();
  });
});

describe("換回來時答案已經改過", () => {
  it("keeps the decision and the correction of the answer that is the same, and counts the other", () => {
    open();
    decide(SINGLE, "modify");
    changeCorrection(KEY, (outputs) =>
      outputs.map((each) =>
        each.key === SINGLE.key ? { ...each, value: { kind: "choice", label: "positive" } } : each,
      ),
    );
    decide(FREE_TEXT, "modify");
    write("改過的回答");
    save("r:1");
    leaveReview(KEY);

    const fresh = answeredAnew({
      draft: {
        revision: "r:1",
        outdatedCount: 1,
        decisions: [decision(SINGLE, "modify", { edited: true })],
      },
    });
    expect(open(1, fresh)).toEqual({ outdated: 1, isLost: false });

    expect(madeOf()).toEqual(["modify", null]);
    expect(review().content[0]?.value).toEqual({ paths: [["positive"]] });
    expect(textOf()).toEqual({ text: "CANARY-新的回答" });
    expect(review().unit).toBe(fresh);
    // What the platform still has of the other one is outdated by itself.
    expect(hasLosableReviews()).toBe(true);
    expect(bodyOf(review())).toHaveLength(1);
  });

  it("newer decisions of another window take the place of saved ones, whole", () => {
    open();
    decide(SINGLE, "accept");
    save("r:1");
    leaveReview(KEY);
    open(
      1,
      read(1, {
        draft: { revision: "r:2", outdatedCount: 0, decisions: [decision(SINGLE, "bypass")] },
      }),
    );

    expect(madeOf()).toEqual(["bypass", null]);
    expect(review().revision).toBe("r:2");
  });

  it("but never of what is not saved: he is told, and the old revision goes with the next save", () => {
    open();
    decide(SINGLE, "accept");
    const sent = rememberDraft(KEY);
    if (sent === null) throw new Error("something to save");
    draftFailed(KEY, sent);
    leaveReview(KEY);
    const old = review().unit;
    open(
      1,
      answeredAnew({
        draft: { revision: "r:2", outdatedCount: 0, decisions: [decision(SINGLE, "bypass")] },
      }),
    );

    expect(madeOf()).toEqual(["accept", null]);
    expect(review()).toMatchObject({ trouble: "newer", revision: "none" });
    expect(review().unit).toBe(old);
  });

  it("a save nobody answered turns out to have arrived: it is his own and no other window's", () => {
    open();
    decide(SINGLE, "accept");
    const sent = rememberDraft(KEY);
    if (sent === null) throw new Error("something to save");
    draftFailed(KEY, sent);
    decide(FREE_TEXT, "accept");
    leaveReview(KEY);
    open(
      1,
      read(1, {
        draft: { revision: "r:1", outdatedCount: 0, decisions: [decision(SINGLE, "accept")] },
      }),
    );

    expect(madeOf()).toEqual(["accept", "accept"]);
    expect(review()).toMatchObject({ trouble: null, revision: "r:1", sent: null });
    expect(hasLosableReviews()).toBe(true);
  });
});

describe("改了答案之後決策怎麼辦", () => {
  it("takes back accept and tells which one; modify stays; the same value again is no change", () => {
    open();
    decide(FREE_TEXT, "accept");
    decide(SINGLE, "accept");
    expect(write("CANARY-原來的回答")).toEqual([]);
    expect(write("改")).toEqual([FREE_TEXT.key]);
    expect(madeOf()).toEqual(["accept", null]);
    decide(FREE_TEXT, "modify");
    expect(write("再改")).toEqual([]);
    expect(madeOf()).toEqual(["accept", "modify"]);
    expect(bodyOf(review()).map(({ edited }) => edited)).toEqual([false, true]);

    // Written back, it is not edited any more, and nothing is decided for him.
    write("CANARY-原來的回答");
    expect(bodyOf(review()).map(({ edited }) => edited)).toEqual([false, false]);
  });
});

describe("存草稿的進度", () => {
  it("what is changed after it was sent stays unsaved", () => {
    open();
    decide(SINGLE, "bypass");
    const sent = rememberDraft(KEY);
    explain(SINGLE, "後來寫的");
    if (sent !== null) draftSaved(KEY, sent, "r:1");

    expect(sent?.revision).toBe("none");
    expect(review()).toMatchObject({ revision: "r:1", trouble: null, sent: null });
    expect(hasLosableReviews()).toBe(true);
    save("r:2");
    expect(hasLosableReviews()).toBe(false);
  });

  it("one that failed is remembered whole, a refused one is not, and a newer window is told", () => {
    open();
    decide(SINGLE, "accept");
    const sent = rememberDraft(KEY);
    if (sent === null) throw new Error("something to save");
    draftFailed(KEY, sent);
    expect(review()).toMatchObject({ trouble: "failed", sent });
    expect(rememberDraft(KEY)).toBe(sent);
    draftConflicts(KEY, sent);
    expect(review()).toMatchObject({ trouble: "newer", sent: null });
    expect(rememberDraft(KEY)).toBeNull();
    expect(hasLosableReviews()).toBe(true);

    open(2);
    decide(SINGLE, "accept", keyOf(2));
    const other = rememberDraft(keyOf(2));
    if (other === null) throw new Error("something to save");
    draftRefused(keyOf(2), other);
    expect(review(keyOf(2))).toMatchObject({ trouble: "refused", sent: null });
    expect(rememberDraft(keyOf(2))).toBeNull();
    decide(FREE_TEXT, "accept", keyOf(2));
    expect(rememberDraft(keyOf(2))).not.toBeNull();
  });
});

describe("關頁籤要列哪幾個單位", () => {
  it("in the order of the left column, only those that would lose something", () => {
    for (const n of [3, 1, 2, 4]) {
      open(n);
      leaveReview(keyOf(n));
      if (n !== 4) write("改過", keyOf(n));
    }
    decide(SINGLE, "accept", keyOf(4));

    expect(losableReviews("tab-a").map(({ unitId }) => unitId)).toEqual([1, 2, 3, 4].map(unitIdOf));
    expect(losableReviews("tab-a")[0]?.title.annotator?.name).toBe("標記員1");
    placeReview(keyOf(1), 9);
    expect(losableReviews("tab-a").map(({ unitId }) => unitId)).toEqual([2, 3, 4, 1].map(unitIdOf));
    expect(losableReviews("tab-b")).toEqual([]);
  });

  it("只有存好的決策時不必問, though the tab is marked", () => {
    open();
    decide(SINGLE, "accept");
    save("r:1");

    expect(hasLosableReviews("tab-a")).toBe(false);
    expect(hasMarkedReviews("tab-a")).toBe(true);
  });
});

describe("清掉", () => {
  it("one unit, one tab, and every tab that is gone; each change is told", () => {
    const told = vi.fn();
    const stop = subscribeUnsavedReviews(told);
    open(1);
    write("改");
    open(1, read(1), keyOf(1, { tabId: "tab-b" }));
    write("改", keyOf(1, { tabId: "tab-b" }));
    expect(told).toHaveBeenCalled();

    discardReview(KEY);
    expect(getReview(KEY)).toBeNull();
    expect(hasLosableReviews()).toBe(true);
    pruneUnsavedReviews(["tab-a"]);
    expect(hasLosableReviews()).toBe(false);

    open(1);
    write("改");
    discardTabReviews("tab-a");
    expect(getReview(KEY)).toBeNull();
    expect(isOpenReview(KEY)).toBe(false);
    stop();
    told.mockClear();
    open(1);
    expect(told).not.toHaveBeenCalled();
  });

  it("the content never goes to the console or to the browser's storage", () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((name) =>
      vi.spyOn(console, name),
    );
    open();
    decide(SINGLE, "bypass");
    explain(SINGLE, "CANARY-理由");
    write("CANARY-改過");
    save("r:1");
    refreshReview(KEY, answeredAnew({ branch: "off_roster", draft: null }));
    discardReview(KEY);

    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    expect(
      JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]),
    ).not.toContain("CANARY");
  });
});
