/** What a press and a change of the answer do to the decisions (spec review-decisions). */
import { describe, expect, it } from "vitest";

import {
  NO_DECISION,
  afterEdit,
  allAre,
  decided,
  decisionsToSave,
  explained,
  pressAll,
  type Decisions,
} from "./review-decisions";

const KEYS = ["a", "b", "c"];
const NONE: Decisions = {};

const made = (decisions: Decisions) => KEYS.map((key) => (decisions[key] ?? NO_DECISION).decision);

describe("一次一種", () => {
  it("a second press takes the decision back, and another one takes its place", () => {
    const accepted = decided(NONE, "a", "accept");
    expect(made(accepted)).toEqual(["accept", null, null]);
    expect(made(decided(accepted, "a", "accept"))).toEqual([null, null, null]);
    expect(made(decided(accepted, "a", "bypass"))).toEqual(["bypass", null, null]);
  });

  it("the reason stays while its field is away, and only a visible one is saved", () => {
    const explainedOne = explained(decided(NONE, "a", "modify"), "a", "語氣不明");
    const accepted = decided(explainedOne, "a", "accept");
    const marks = { a: "mark-a" };

    expect(decisionsToSave(accepted, KEYS, marks, {})).toEqual([
      { outputType: "a", decision: "accept", reason: "", edited: false, answerMark: "mark-a" },
    ]);
    expect(decisionsToSave(decided(accepted, "a", "bypass"), KEYS, marks, { a: true })).toEqual([
      {
        outputType: "a",
        decision: "bypass",
        reason: "語氣不明",
        edited: true,
        answerMark: "mark-a",
      },
    ]);
  });

  it("saves in the settings' order and leaves out what is not decided or has no mark", () => {
    const some = decided(decided(NONE, "c", "accept"), "a", "accept");
    const saved = decisionsToSave(some, KEYS, { a: "x", c: null }, {});

    expect(saved.map(({ outputType }) => outputType)).toEqual(["a"]);
  });
});

describe("快捷鍵一次決定全部", () => {
  it("one accepted already: A accepts all, A takes all back, B bypasses all", () => {
    const first = decided(NONE, "a", "accept");
    const second = pressAll(first, KEYS, "accept");
    expect(made(second)).toEqual(["accept", "accept", "accept"]);
    expect(allAre(second, KEYS, "accept")).toBe(true);
    const third = pressAll(second, KEYS, "accept");
    expect(made(third)).toEqual([null, null, null]);
    expect(made(pressAll(third, KEYS, "bypass"))).toEqual(["bypass", "bypass", "bypass"]);
  });
});

describe("三種決策各改一次答案", () => {
  it("accept and bypass are taken back and told, modify stays with its reason, none stays none", () => {
    const start = explained(
      decided(decided(decided(NONE, "a", "accept"), "b", "bypass"), "c", "modify"),
      "c",
      "少一個",
    );
    const { decisions, reset } = afterEdit(start, [...KEYS, "d"]);

    expect(made(decisions)).toEqual([null, null, "modify"]);
    expect(decisions.c?.reason).toBe("少一個");
    expect(decisions.d).toBeUndefined();
    expect(reset).toEqual(["a", "b"]);
  });

  it("an answer that did not change touches nothing", () => {
    const start = decided(NONE, "a", "accept");

    expect(afterEdit(start, ["b"])).toEqual({ decisions: start, reset: [] });
  });
});
