/**
 * Every answer of the platform to a ruling (leader-rulings api-contract §錯誤),
 * and that nothing of what was sent reaches the console.
 */
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

import { ApiError } from "@/api/api-error";

import { findUnit, sendLeaderRuling, type RulingPlatform } from "./send-leader-ruling";

const refusal = (status: number, code: string, field?: { field: string; code: string }) =>
  new ApiError({
    ...{ kind: "http", message: code, status, code },
    ...(field === undefined ? {} : { fieldErrors: [{ location: "body", message: "", ...field }] }),
  });
const BODY = {
  ...{ reviewRevision: "1", startedAt: "", leadTimeMs: 1 },
  items: [
    {
      outputType: "t",
      itemKey: "CANARY-鍵",
      choice: "annotator" as const,
      reason: "CANARY-理由",
    },
  ],
};
const EARLIER = { ...BODY, items: BODY.items.map((item) => ({ ...item, reason: "CANARY-之前" })) };

/** A platform that refuses the rulings with these in turn, and then takes them. */
function platform(refusals: readonly unknown[], more: Partial<RulingPlatform> = {}) {
  const left = [...refusals];
  const send = vi.fn(() =>
    left.length === 0 ? Promise.resolve() : Promise.reject(left.shift() as Error),
  );
  const read = vi.fn(() => Promise.resolve({ revision: "1" }));
  const list = vi.fn(() => Promise.resolve());
  return { send, read, list, ...more };
}
const gone = () => Promise.reject(refusal(404, "NOT_FOUND"));

let spies: MockInstance[] = [];
beforeEach(() => {
  spies = (["log", "info", "warn", "error", "debug"] as const).map((level) =>
    vi.spyOn(console, level),
  );
});
afterEach(() => {
  for (const { mock } of spies) expect(JSON.stringify(mock.calls)).not.toContain("CANARY");
  vi.restoreAllMocks();
});

describe("sendLeaderRuling", () => {
  it.each([
    ["LEADER_RULING_NOT_OPEN", 409, { kind: "notOpen" }],
    ["ARBITRATION_ALREADY_RULED", 409, { kind: "alreadyRuled" }],
    ["ARBITRATION_REVIEW_CHANGED", 409, { kind: "reviewChanged", isHis: true }],
    ["REVIEW_OWN_ITEM_PENDING", 409, { kind: "owed" }],
    ["ANNOTATION_REQUEST_TOO_LARGE", 413, { kind: "tooLarge" }],
    ["VALIDATION_FAILED", 422, { kind: "unsure", traceId: null, mayStand: false }],
    ["INTERNAL_ERROR", 500, { kind: "unsure", traceId: null, mayStand: true }],
    ["PERMISSION_DENIED", 403, { kind: "lost" }],
  ] as const)("%s", async (code, status, result) => {
    expect(await sendLeaderRuling(platform([refusal(status, code)]), BODY)).toEqual(result);
  });

  it("ARBITRATION_INVALID names the item", async () => {
    const error = refusal(400, "ARBITRATION_INVALID", { field: "items.0.choice", code: "overlap" });

    expect(await sendLeaderRuling(platform([error]), BODY)).toEqual({
      kind: "invalid",
      problems: [{ item: 0, code: "overlap" }],
    });
  });

  it("the review was changed and that settled the unit", async () => {
    const error = refusal(409, "ARBITRATION_REVIEW_CHANGED");

    expect(await sendLeaderRuling(platform([error], { read: gone }), BODY)).toEqual({
      ...{ kind: "reviewChanged", isHis: false },
    });
  });

  it("a conflict that was nothing is sent once more, and only once", async () => {
    const conflict = refusal(409, "ARBITRATION_CONFLICT");
    const once = platform([conflict]);
    expect(await sendLeaderRuling(once, BODY)).toEqual({ kind: "stands", ruling: BODY });
    expect(once.send).toHaveBeenCalledTimes(2);
    const twice = platform([conflict, conflict]);
    expect((await sendLeaderRuling(twice, BODY)).kind).toBe("unsure");
    expect(twice.send).toHaveBeenCalledTimes(2);
  });

  it("not found: the unit, or everything", async () => {
    const error = refusal(404, "NOT_FOUND");

    expect(await sendLeaderRuling(platform([error], { read: gone }), BODY)).toEqual({
      kind: "noLonger",
    });
    expect(await sendLeaderRuling(platform([error], { read: gone, list: gone }), BODY)).toEqual({
      kind: "lost",
    });
  });

  it("somebody has ruled on it, and it was he, with what he had sent before", async () => {
    const taken = platform([refusal(409, "ARBITRATION_ALREADY_RULED")]);

    expect(await sendLeaderRuling(taken, BODY, [EARLIER])).toEqual({
      ...{ kind: "stands", ruling: EARLIER },
    });
    expect(taken.send).toHaveBeenLastCalledWith(EARLIER);
  });

  it("whether it was he could not be asked: that is said, and never that it was somebody else", async () => {
    const taken = refusal(409, "ARBITRATION_ALREADY_RULED");
    const silent = new ApiError({ kind: "network", message: "" });

    expect(await sendLeaderRuling(platform([taken, silent]), BODY, [EARLIER])).toEqual({
      ...{ kind: "unchecked", traceId: null, mayStand: [EARLIER] },
    });
  });

  it("not found, and something was sent before: that is not known, and it is not sent again", async () => {
    const error = refusal(404, "NOT_FOUND");
    const away = platform([error], { read: gone });

    expect(await sendLeaderRuling(away, BODY, [EARLIER])).toEqual({
      ...{ kind: "notKnown", mayStand: [EARLIER] },
    });
    expect(away.send).toHaveBeenCalledOnce();
  });

  it("refused, and the one before is not found: only what was not refused may stand", async () => {
    const taken = refusal(409, "ARBITRATION_ALREADY_RULED");
    const other = { ...BODY, items: BODY.items.map((item) => ({ ...item, reason: "第三次" })) };
    const away = platform([taken, taken, refusal(404, "NOT_FOUND")]);

    expect(await sendLeaderRuling(away, BODY, [other, BODY, EARLIER])).toEqual({
      ...{ kind: "notKnown", mayStand: [EARLIER] },
    });
  });

  it("not found, and that could not be looked into: it was refused all the same", async () => {
    const read = () => Promise.reject(new ApiError({ kind: "network", message: "" }));
    const away = platform([refusal(404, "NOT_FOUND")], { read });

    expect(await sendLeaderRuling(away, BODY)).toMatchObject({ kind: "unsure", mayStand: false });
  });
});

describe("findUnit", () => {
  const ruled = refusal(409, "ARBITRATION_ALREADY_RULED");
  const silent = new ApiError({ kind: "network", message: "" });
  const nothing = { unanswered: [], isRuled: false, confirmAgain: () => null };
  const changed = { ...nothing, unanswered: [EARLIER] };
  const same = { ...changed, confirmAgain: () => EARLIER };

  it("is his as long as it can be read, and unknown when nobody answers", async () => {
    expect(await findUnit(platform([]), nothing)).toEqual({ kind: "his" });
    const read = () => Promise.reject(silent);
    expect(await findUnit(platform([], { read }), nothing)).toEqual({ kind: "unknown" });
  });

  it("nothing was sent: it is not his any more", async () => {
    expect(await findUnit(platform([], { read: gone }), nothing)).toEqual({ kind: "noLonger" });
  });

  it("he has chosen something else since: nothing is sent, and nobody knows", async () => {
    const away = platform([], { read: gone });

    expect(await findUnit(away, changed)).toEqual({ kind: "notKnown", mayStand: [EARLIER] });
    expect(away.send).not.toHaveBeenCalled();
  });

  it.each([
    ["it stands", [], { kind: "stands", ruling: EARLIER }],
    ["somebody else has ruled", [ruled], { kind: "noLonger" }],
    ["an arbiter can rule on it", [refusal(409, "LEADER_RULING_NOT_OPEN")], { kind: "noLonger" }],
    [
      "it is not found either",
      [refusal(404, "NOT_FOUND")],
      { kind: "notKnown", mayStand: [EARLIER] },
    ],
    ["nobody answers", [silent], { kind: "unknown" }],
  ] as const)("what he confirmed is still what he chose: %s", async (_name, refusals, where) => {
    expect(await findUnit(platform(refusals, { read: gone }), same)).toEqual(where);
  });

  it("the platform had said that it is ruled on: what he sent is asked about at once", async () => {
    const away = platform([]);

    expect(await findUnit(away, { ...changed, isRuled: true })).toEqual({
      ...{ kind: "stands", ruling: EARLIER },
    });
    expect(away.read).not.toHaveBeenCalled();
    expect(await findUnit(platform([silent]), { ...changed, isRuled: true })).toEqual({
      ...{ kind: "unknown", mayStand: [EARLIER] },
    });
  });
});
