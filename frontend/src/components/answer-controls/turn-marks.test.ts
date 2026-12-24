/**
 * The marks of a dialogue by turn (dialogue-answering design D5). The tests
 * count how often a mark is looked at, not seconds: a machine may be slow.
 */
import { describe, expect, it } from "vitest";

import type { SourceHighlight, SourceMark } from "./span-sources";
import {
  NO_TURN_DRAWINGS,
  NO_TURN_MARKS,
  type TurnDrawings,
  turnDrawings,
  turnMarks,
  type TurnStop,
} from "./turn-marks";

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

describe("turnDrawings", () => {
  const drawings = (
    marks: readonly SourceMark[],
    highlight: SourceHighlight | null,
    before = NO_TURN_DRAWINGS,
  ) => turnDrawings({ marks, highlight, stop: null }, before);
  const lit = (segment: number, end = 2): SourceHighlight => ({
    segment,
    start: 0,
    end,
    tone: "pending",
  });

  it("puts the marks and the selection of a turn together, and leaves out the plain turns", () => {
    const now = drawings([mark(0), mark(3)], lit(3));
    expect([...now.keys()]).toEqual([0, 3]);
    expect(now.get(0)).toEqual({ marks: [mark(0)], highlight: null });
    expect(now.get(3)).toEqual({ marks: [mark(3)], highlight: lit(3) });
    expect(drawings([], lit(7)).get(7)).toEqual({ marks: [], highlight: lit(7) });
  });

  it("is the very same when nothing changed, so that nothing is drawn again", () => {
    const before = drawings([mark(0), mark(1)], lit(5));
    expect(drawings([mark(0), mark(1)], lit(5), before)).toBe(before);
  });

  it("changes the turns the selection left and came to, and no other", () => {
    const before = drawings([mark(0), mark(1), mark(2)], lit(1));
    const after = drawings([mark(0), mark(1), mark(2)], lit(2), before);
    expect(after.get(0)).toBe(before.get(0));
    expect(after.get(1)).toEqual({ marks: [mark(1)], highlight: null });
    expect(after.get(2)?.highlight).toEqual(lit(2));
    expect(drawings([mark(0), mark(1), mark(2)], lit(2, 9), after).get(2)).not.toBe(after.get(2));
  });

  it("draws two turns again when Tab stops at another one, and one when the cursor comes in", () => {
    const at = (turn: number, entry: TurnStop["entry"], before: TurnDrawings) =>
      turnDrawings({ marks: [mark(0), mark(1)], highlight: null, stop: { turn, entry } }, before);
    const first = at(0, null, NO_TURN_DRAWINGS);
    expect(at(0, null, first)).toBe(first);
    const entry = { key: "ArrowDown", x: 0 } as const;
    const second = at(2, entry, first);
    expect(second.get(0)).toEqual({ marks: [mark(0)], highlight: null });
    expect(second.get(1)).toBe(first.get(1));
    expect(second.get(2)?.stop?.entry).toBe(entry);
    expect(at(2, null, second).get(2)).not.toBe(second.get(2));
  });
});
