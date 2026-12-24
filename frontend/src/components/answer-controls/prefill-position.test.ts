/**
 * Whether one pre-annotated position is legal among the texts it may be in
 * (spec annotation-prefill 「對不準就不帶入」; pair-segment-positions design D1,
 * D2). Positions and lengths count characters.
 */
import { describe, expect, it } from "vitest";

import { positionProblem } from "./prefill-position";
import { textLength } from "./text-positions";

const at = (start: number, end: number, segment: number | null | "invalid" = null) => ({
  segment,
  start,
  end,
});

describe("positionProblem", () => {
  it.each([
    ["an emoji", "\u{1F600}好", 2],
    ["an emoji with a skin tone", "\u{1F44D}\u{1F3FD}今天", 4],
    ["a lone surrogate", "a\uD83Db", 3],
  ])("compares the end with the characters of a text with %s", (_name, text, length) => {
    expect(positionProblem(at(0, length), [textLength(text)])).toBeNull();
    expect(positionProblem(at(0, length + 1), [textLength(text)])).toBe("pastEnd");
  });

  it.each([
    ["a start at the end", 2, 2],
    ["a start after the end", 3, 2],
    ["a negative start", -1, 2],
    ["a fraction", 0.5, 2],
  ])("tells %s apart from one past the text", (_name, start, end) => {
    expect(positionProblem(at(start, end), [10])).toBe("invalidRange");
    expect(positionProblem(at(start, end), [null])).toBe("invalidRange");
  });

  it("does not ask for the end of a text whose length is not known", () => {
    expect(positionProblem(at(0, 500), [null])).toBeNull();
  });

  it("ignores the segment while there is one text", () => {
    expect(positionProblem(at(0, 2, 7), [10])).toBeNull();
    expect(positionProblem(at(0, 2, "invalid"), [10])).toBeNull();
  });

  it("needs a position to name one of several texts, and measures that one", () => {
    const lengths = [2, 10];

    expect(positionProblem(at(0, 5), lengths)).toBe("missingSegment");
    for (const segment of [2, -1, 0.5, "invalid"] as const)
      expect(positionProblem(at(0, 1, segment), lengths)).toBe("unknownSegment");
    expect(positionProblem(at(0, 5, 0), lengths)).toBe("pastEnd");
    expect(positionProblem(at(0, 5, 1), lengths)).toBeNull();
  });
});
