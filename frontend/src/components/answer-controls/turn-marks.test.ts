/**
 * The marks of a dialogue by turn (dialogue-answering design D5). The tests
 * count how often a mark is looked at, not seconds: a machine may be slow.
 */
import { describe, expect, it } from "vitest";

import type { SourceMark } from "./span-sources";
import { NO_TURN_MARKS, turnMarks } from "./turn-marks";

/** A mark in turn `segment`. */
function mark(segment: number | null, start = 0, given: Partial<SourceMark> = {}): SourceMark {
  return { segment, start, end: start + 2, color: "#6366F1", label: "PER", ...given };
}

describe("turnMarks", () => {
  it("gives each turn its own marks in the order of the list; one without a turn is in none", () => {
    const marks = [mark(2, 5), mark(0), mark(null), mark(2, 1)];
    const byTurn = turnMarks(marks, NO_TURN_MARKS);
    expect([...byTurn.keys()].sort()).toEqual([0, 2]);
    expect(byTurn.get(2)).toEqual([marks[0], marks[3]]);
    expect(byTurn.get(0)).toEqual([marks[1]]);
  });

  it("looks at each of 5,000 marks once, however long the dialogue is", () => {
    let looks = 0;
    const marks = Array.from({ length: 5_000 }, (_, index) => {
      const each = mark(index * 4);
      return Object.defineProperty(each, "segment", {
        get: () => {
          looks += 1;
          return index * 4;
        },
      });
    });
    expect(turnMarks(marks, NO_TURN_MARKS).size).toBe(5_000);
    expect(looks).toBe(5_000);
  });

  it("keeps the same array for every turn whose marks say the same", () => {
    const draw = () => [mark(0), mark(1), mark(1, 4), mark(2)];
    const before = turnMarks(draw(), NO_TURN_MARKS);
    const after = turnMarks([...draw(), mark(1, 8)], before);
    expect(after.get(0)).toBe(before.get(0));
    expect(after.get(2)).toBe(before.get(2));
    expect(after.get(1)).toHaveLength(3);
    expect(turnMarks(draw(), before)).toEqual(before);
  });

  it.each<[string, Partial<SourceMark>]>([
    ["the type", { label: "ORG" }],
    ["the colour", { color: "#10B981" }],
    ["the dashed outline", { outlined: true }],
    ["the end", { end: 9 }],
  ])("gives a new array when %s of a mark changes", (_, change) => {
    const before = turnMarks([mark(0), mark(1)], NO_TURN_MARKS);
    const after = turnMarks([mark(0), mark(1, 0, change)], before);
    expect(after.get(0)).toBe(before.get(0));
    expect(after.get(1)).not.toBe(before.get(1));
    expect(after.get(1)).toEqual([mark(1, 0, change)]);
  });

  it("has nothing left of a turn whose last mark is gone", () => {
    const before = turnMarks([mark(0), mark(1)], NO_TURN_MARKS);
    expect([...turnMarks([mark(1)], before).keys()]).toEqual([1]);
  });
});
