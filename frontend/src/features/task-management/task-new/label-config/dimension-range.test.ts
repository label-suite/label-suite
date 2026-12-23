/**
 * The numbers of a dimension (system-design 規則定義; ui-design 預覽滑桿的停點).
 * What the checker refuses is in the shared case list; this is what the page
 * shows of a range, and where its slider stops.
 */
import { describe, expect, it } from "vitest";

import { nearestStop, neighbourStop, rangeText } from "./dimension-range";

describe("rangeText", () => {
  it.each([
    [1, 6, "5"],
    [0.1, 0.3, "0.2"],
    [0.1, 0.4, "0.3"],
    [-1.5, 1, "2.5"],
    [0, 10, "10"],
    [1e-7, 3e-7, "0.0000002"],
    [0, 1e21, "1000000000000000000000"],
  ])("writes %d to %d as %s, without the noise of a fraction", (min, max, text) => {
    expect(rangeText(min, max)).toBe(text);
  });

  it("rounds to 15 digits past 20 decimals", () => {
    expect(3e-22 - 1e-22).not.toBe(2e-22);
    expect(rangeText(1e-22, 3e-22)).toBe("2e-22");
  });
});

/** Every stop of a range, walked from its minimum. */
function stops(min: number, max: number, step: number): number[] {
  const found = [min];
  for (let at = min; at < max && found.length < 50;) {
    at = neighbourStop(at, 1, { min, max, step });
    found.push(at);
  }
  return found;
}

describe("the slider's stops", () => {
  it.each([
    ["the step does not divide the range", 1, 6, 2, [1, 3, 5, 6]],
    ["the step is the range", 1, 6, 5, [1, 6]],
    ["the step divides the range", 1, 7, 2, [1, 3, 5, 7]],
    ["the step is a fraction", 0, 1, 0.1, [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1]],
    ["the minimum has more decimals than the step", 0.25, 1.3, 0.5, [0.25, 0.75, 1.25, 1.3]],
  ])("are the minimum, each step and the maximum: %s", (_name, min, max, step, expected) => {
    expect(stops(min, max, step)).toEqual(expected);
  });

  it("walks back over the same stops, and stays at an end", () => {
    const range = { min: 1, max: 6, step: 2 };
    expect([6, 5, 3, 1].map((at) => neighbourStop(at, -1, range))).toEqual([5, 3, 1, 1]);
    expect(neighbourStop(6, 1, range)).toBe(6);
  });

  it("goes from a value between two stops to the one next to it", () => {
    const range = { min: 1, max: 6, step: 2 };
    expect([neighbourStop(2.5, -1, range), neighbourStop(2.5, 1, range)]).toEqual([1, 3]);
    expect([neighbourStop(5.5, -1, range), neighbourStop(5.5, 1, range)]).toEqual([5, 6]);
  });

  it("lands on the nearest stop, the maximum too", () => {
    const range = { min: 1, max: 6, step: 2 };
    expect([1.4, 2.2, 3.9, 5.4, 5.6, 6].map((at) => nearestStop(at, range))).toEqual([
      1, 3, 3, 5, 6, 6,
    ]);
  });
});
