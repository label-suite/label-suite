/**
 * The review settings' values and payload (task-members-settings design D6).
 */
import { describe, expect, it } from "vitest";

import {
  eligibleOrder,
  reviewErrorFromServer,
  reviewPayload,
  reviewValuesOf,
  reviewerLabel,
} from "./review-form";

const ROSTER = {
  revision: "r1",
  eligibleReviewers: [
    { membershipId: "a", name: "A", deletedCode: null, selected: true, arbiter: true },
    { membershipId: "b", name: "B", deletedCode: null, selected: true, arbiter: false },
    { membershipId: "c", name: null, deletedCode: "U3", selected: false, arbiter: false },
  ],
};

describe("review form", () => {
  it("reads the ticked reviewers and arbiters in the roster's order", () => {
    expect(reviewValuesOf(ROSTER)).toEqual({ reviewers: ["a", "b"], arbiters: ["a"] });
    expect(eligibleOrder(ROSTER)).toEqual(["a", "b", "c"]);
  });

  it("sends each ticked reviewer with its arbiter flag", () => {
    expect(reviewPayload({ reviewers: ["a", "b"], arbiters: ["b"] }, "r2")).toEqual({
      revision: "r2",
      reviewers: [
        { membershipId: "a", arbiter: false },
        { membershipId: "b", arbiter: true },
      ],
    });
  });

  it("words only the reviewers-level codes", () => {
    expect(reviewErrorFromServer([{ field: "reviewers", code: "required" }])).toBe("required");
    expect(reviewErrorFromServer([{ field: "reviewers", code: "no_plain_reviewer" }])).toBe(
      "noPlainReviewer",
    );
    expect(
      reviewErrorFromServer([{ field: "reviewers.1.membershipId", code: "not_assignable" }]),
    ).toBeNull();
  });

  it("names a deleted reviewer by code", () => {
    const entry = ROSTER.eligibleReviewers[2];
    if (entry === undefined) throw new Error("no entry");
    expect(reviewerLabel(entry, (code) => `#${code}`)).toBe("#U3");
  });
});
