/**
 * What an arbiter chose and has not sent (spec 04-02 §仲裁版面 第 20 條;
 * annotation-arbitration 7.4): one for each unit of a tab, in memory only, with
 * the review it was chosen for, and gone when that is.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { ReviewWorkspaceUnitContentData } from "@/api/generated/label-suite.schemas";

import { answerItem } from "../../answering/answer-blocks";
import { SINGLE } from "../../answering/answering-fixtures.test-helper";
import { decided } from "../review-decisions";
import type { ReviewStart } from "../review-snapshot";
import { reviewed, unitData, unitIdOf } from "../review-unit-data.test-helper";
import {
  beginReview,
  changeDecisions,
  changeOwnReview,
  changeRulings,
  discardReview,
  discardTabReviews,
  endReview,
  getReview,
  hasLosableReviews,
  hasMarkedReviews,
  hasOpenRuling,
  leaveReview,
  losableReviews,
  openReview,
  pruneUnsavedReviews,
  refreshReview,
  reviewKey,
  unsavedDraftKeys,
} from "../unsaved-reviews";
import { dispute, settled, sideWith } from "./arbitration-fixtures.test-helper";
import { NO_RULINGS, chosen, hasRulings, misfitting, reasoned, rulingOf } from "./unsaved-rulings";

const ITEM = dispute(
  SINGLE,
  sideWith({ paths: [["negative"]] }),
  sideWith({ paths: [["positive"]] }),
  { isWhole: true, itemKey: "whole" },
);
const ARBITRATION = { items: [ITEM], agreedRelations: [] };
const RULING = { pendingCount: 1, items: [settled(SINGLE, { isWhole: true, outcome: "pending" })] };
const PLACE = { tabId: "tab-a", taskId: "task-1", runType: "official_run" as const };
const keyOf = (n: number, place: Partial<typeof PLACE> = {}) =>
  reviewKey({ ...PLACE, ...place, unitId: unitIdOf(n) });
const ONE = keyOf(1);

function start(n: number, more: Partial<ReviewWorkspaceUnitContentData> = {}): ReviewStart {
  const unit = unitData({
    unitId: unitIdOf(n),
    answer: { revision: "answer-1", outputs: [reviewed(SINGLE, { paths: [["negative"]] })] },
    branch: "arbitration",
    state: "disputed",
    draft: null,
    reviewRevision: "1",
    arbitration: ARBITRATION,
    ...more,
  });
  return {
    unit,
    settings: "settings",
    outputTypes: [SINGLE],
    item: answerItem(unit.fields, []),
    title: {
      sampleId: `s-${String(n)}`,
      annotator: { annotatorId: "m", name: "王小明", code: null },
    },
    position: n,
  };
}
const open = (n: number, more: Partial<ReviewWorkspaceUnitContentData> = {}) =>
  openReview(keyOf(n), start(n, more));
const choose = (key: string) => {
  changeRulings(key, (now) => reasoned(chosen(now, 0, "reviewer"), 0, "CANARY-理由"));
};
const kept = (key: string) => {
  const review = getReview(key);
  return review === null ? null : rulingOf(review.rulings, 0);
};
const MADE = { choice: "reviewer", reason: "CANARY-理由" };
const NONE = { choice: null, reason: "" };

beforeEach(() => {
  pruneUnsavedReviews([]);
});
afterEach(() => {
  // Nothing of it is ever written where the next person at this computer could find it.
  expect([window.localStorage, window.sessionStorage].map((each) => each.length)).toEqual([0, 0]);
});

describe("choices", () => {
  it("nothing is lost with none, nor with a reason of spaces alone", () => {
    expect(hasRulings(NO_RULINGS)).toBe(false);
    expect(hasRulings(reasoned(NO_RULINGS, 2, "  "))).toBe(false);
    expect(hasRulings(reasoned(NO_RULINGS, 2, "字"))).toBe(true);
    expect(hasRulings(chosen(NO_RULINGS, 1, "neither"))).toBe(true);
  });

  it("another choice takes back what was said of them, the same one again changes nothing", () => {
    const said = misfitting(chosen(NO_RULINGS, 0, "annotator"), [{ item: 0, code: "overlap" }]);

    expect(reasoned(said, 0, "字").misfits).toHaveLength(1);
    expect(chosen(said, 0, "annotator")).toBe(said);
    expect(chosen(said, 0, "reviewer").misfits).toEqual([]);
  });
});

describe("留在頁籤裡", () => {
  it("one for each unit: another one is opened, and back again all is there with its clock", () => {
    open(1);
    choose(ONE);
    const clock = getReview(ONE)?.clock;
    leaveReview(ONE);
    open(2);
    expect(kept(keyOf(2))).toEqual(NONE);
    open(1);

    expect(kept(ONE)).toEqual(MADE);
    expect(getReview(ONE)?.clock).toBe(clock);
  });

  it("a unit where nothing was chosen is forgotten with the page", () => {
    open(1);
    leaveReview(ONE);
    open(2);

    expect(getReview(ONE)).toBeNull();
    expect(hasMarkedReviews()).toBe(false);
  });

  it("it is asked about, by the rule of the reviews, and is no draft to be saved", () => {
    open(2, { branch: "reviewable", state: "pending", arbitration: null });
    changeDecisions(keyOf(2), (now) => decided(now, SINGLE.key, "accept"));
    leaveReview(keyOf(2));
    open(1);
    choose(ONE);

    expect(losableReviews("tab-a").map(({ title }) => title.sampleId)).toEqual(["s-1", "s-2"]);
    expect(hasLosableReviews("tab-a")).toBe(true);
    expect(unsavedDraftKeys(PLACE)).toEqual([keyOf(2)]);
  });

  it("while it is on its way nothing of it changes, and it is not sent twice", () => {
    open(1);
    choose(ONE);
    expect(beginReview(ONE)?.rulings.made).toHaveLength(1);
    expect(beginReview(ONE)).toBeNull();
    changeRulings(ONE, (now) => chosen(now, 0, "neither"));
    expect(kept(ONE)).toEqual(MADE);
    endReview(ONE);
    changeRulings(ONE, (now) => chosen(now, 0, "neither"));

    expect(kept(ONE)?.choice).toBe("neither");
  });

  it("only what can be ruled on takes a choice", () => {
    open(1, { branch: "ruled", arbitration: null, ruling: RULING });
    choose(ONE);

    expect(kept(ONE)).toEqual(NONE);
    expect(beginReview(ONE)).toBeNull();
  });
});

describe("丟掉", () => {
  it.each([
    [
      "another task or stage of the tab goes",
      () => {
        discardTabReviews("tab-a");
      },
    ],
    [
      "登出或換了帳號: every tab goes",
      () => {
        pruneUnsavedReviews([]);
      },
    ],
    [
      "the ruling stands",
      () => {
        discardReview(ONE);
      },
    ],
  ])("%s", (_what, by) => {
    open(1);
    choose(ONE);
    by();

    expect(getReview(ONE)).toBeNull();
    expect(hasMarkedReviews()).toBe(false);
  });

  it("another task is another one, though the unit had the same number", () => {
    open(1);
    choose(ONE);

    expect(getReview(keyOf(1, { taskId: "task-2" }))).toBeNull();
  });

  it("看過新的審核之後從頭選: opened again, the items are others", () => {
    open(1);
    choose(ONE);
    leaveReview(ONE);
    open(1, { reviewRevision: "2" });

    expect(kept(ONE)).toEqual(NONE);
    expect(getReview(ONE)?.unit.reviewRevision).toBe("2");
  });

  it.each([
    ["有人裁定", { branch: "ruled", arbitration: null, ruling: RULING }],
    ["審核員改成全部通過", { branch: "finalized", state: "finalized", arbitration: null }],
  ] satisfies [string, Partial<ReviewWorkspaceUnitContentData>][])(
    "%s, opened again: nothing is left to choose",
    (_what, more) => {
      open(1);
      choose(ONE);
      leaveReview(ONE);
      open(1, more);

      expect(kept(ONE)).toEqual(NONE);
      expect(hasLosableReviews()).toBe(false);
    },
  );
});

describe("a later reading of the open unit", () => {
  it("another review does not take what he chose away, nor change what he chose it for", () => {
    open(1);
    choose(ONE);

    expect(refreshReview(ONE, start(1, { reviewRevision: "2" }).unit)).toBe(false);
    expect(getReview(ONE)?.unit.reviewRevision).toBe("1");
    expect(kept(ONE)).toEqual(MADE);
  });

  it("without a choice it is the newest", () => {
    open(1);

    expect(refreshReview(ONE, start(1, { reviewRevision: "2" }).unit)).toBe(true);
    expect(getReview(ONE)?.unit.reviewRevision).toBe("2");
  });

  it("another branch takes all of it", () => {
    open(1);
    choose(ONE);
    refreshReview(ONE, start(1, { branch: "ruled", arbitration: null, ruling: RULING }).unit);

    expect(kept(ONE)).toEqual(NONE);
    expect(hasLosableReviews()).toBe(false);
  });
});

describe("somebody ruled while the reviewer changes his own review", () => {
  const OWN: Partial<ReviewWorkspaceUnitContentData> = {
    branch: "own_dispute",
    arbitration: null,
    review: {
      outputs: [
        {
          ...{ outputType: SINGLE.key, decision: "modify", reason: "", bypassed: false },
          ...{ bypassReason: "", value: { paths: [["positive"]] } },
        },
      ],
    },
  };
  const change = () => {
    changeOwnReview(ONE);
    changeDecisions(ONE, (now) => decided(now, SINGLE.key, "bypass"));
  };

  it("what he changed can never be sent, so it goes at the next reading", () => {
    open(1, OWN);
    change();
    expect(getReview(ONE)?.changing).not.toBeNull();
    refreshReview(ONE, start(1, { ...OWN, reviewRevision: null, ruling: RULING }).unit);

    expect(getReview(ONE)?.changing).toBeNull();
    changeOwnReview(ONE);
    expect(getReview(ONE)?.changing).toBeNull();
  });

  it("and when the unit is opened again", () => {
    open(1, OWN);
    change();
    leaveReview(ONE);
    open(1, { ...OWN, reviewRevision: null, ruling: RULING });

    expect(getReview(ONE)?.changing).toBeNull();
  });
});

describe("hasOpenRuling", () => {
  it("is of the unit on the page of the tab", () => {
    open(1);
    expect(hasOpenRuling("tab-a")).toBe(true);
    expect(hasOpenRuling("tab-b")).toBe(false);
    choose(ONE);
    leaveReview(ONE);
    open(2, { branch: "finalized", state: "finalized", arbitration: null });

    expect(hasOpenRuling("tab-a")).toBe(false);
  });
});
