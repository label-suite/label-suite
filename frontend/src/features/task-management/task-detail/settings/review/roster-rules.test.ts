/**
 * The roster rules (spec task-settings 「審核設定的編輯」「審核設定的編輯在畫面上
 * 擋下並說明空狀態與失效的人選」): unticking a reviewer unticks the arbiter, the
 * arbiter choices are the ticked reviewers, and the check is a set difference.
 */
import { describe, expect, it } from "vitest";

import {
  arbiterChoices,
  checkRoster,
  keepEligible,
  toggleArbiter,
  toggleReviewer,
} from "./roster-rules";

const ORDER = ["r1", "r2", "r3"];

describe("toggleReviewer", () => {
  it("adds a reviewer in the eligible order", () => {
    const { values, droppedArbiter } = toggleReviewer(
      { reviewers: ["r3"], arbiters: [] },
      "r1",
      true,
      ORDER,
    );
    expect(values).toEqual({ reviewers: ["r1", "r3"], arbiters: [] });
    expect(droppedArbiter).toBe(false);
  });

  it("unticks the arbiter with the reviewer and says so", () => {
    const { values, droppedArbiter } = toggleReviewer(
      { reviewers: ["r1", "r2"], arbiters: ["r1"] },
      "r1",
      false,
      ORDER,
    );
    expect(values).toEqual({ reviewers: ["r2"], arbiters: [] });
    expect(droppedArbiter).toBe(true);
  });

  it("does not report a drop for a plain reviewer", () => {
    expect(
      toggleReviewer({ reviewers: ["r1", "r2"], arbiters: ["r2"] }, "r1", false, ORDER)
        .droppedArbiter,
    ).toBe(false);
  });
});

describe("toggleArbiter", () => {
  it("ticks only a ticked reviewer, in order", () => {
    const values = { reviewers: ["r1", "r3"], arbiters: ["r3"] };
    expect(toggleArbiter(values, "r1", true, ORDER)).toEqual({
      reviewers: ["r1", "r3"],
      arbiters: ["r1", "r3"],
    });
    expect(toggleArbiter(values, "r2", true, ORDER)).toBe(values);
    expect(toggleArbiter(values, "r3", false, ORDER).arbiters).toEqual([]);
  });
});

describe("arbiterChoices", () => {
  it("lists only the ticked reviewers", () => {
    const eligible = ORDER.map((membershipId) => ({ membershipId }));
    expect(arbiterChoices(eligible, { reviewers: ["r1", "r2"], arbiters: [] })).toEqual([
      { membershipId: "r1" },
      { membershipId: "r2" },
    ]);
  });
});

describe("checkRoster", () => {
  it.each([
    [{ reviewers: [], arbiters: [] }, "required"],
    [{ reviewers: ["r1", "r2"], arbiters: ["r1", "r2"] }, "noPlainReviewer"],
    [{ reviewers: ["r1"], arbiters: ["r1"] }, "noPlainReviewer"],
    [{ reviewers: ["r1", "r2"], arbiters: ["r2"] }, null],
    [{ reviewers: ["r1"], arbiters: [] }, null],
  ] as const)("judges %j as %j", (values, expected) => {
    expect(checkRoster(values)).toBe(expected);
  });
});

describe("keepEligible", () => {
  it("drops whoever is no longer eligible from both lists", () => {
    expect(keepEligible({ reviewers: ["r1", "r2"], arbiters: ["r2"] }, ["r1"])).toEqual({
      reviewers: ["r1"],
      arbiters: [],
    });
  });
});
