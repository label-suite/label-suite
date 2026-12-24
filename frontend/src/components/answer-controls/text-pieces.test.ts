/** A text cut into pieces, the last mark given on top, whatever overlaps. */
import { expect, it } from "vitest";

import { piecesOf, type PlacedMark } from "./text-pieces";

/** The rule itself, one piece at a time: every border cuts, the last mark over a piece is on top. */
function plainly(length: number, marks: readonly PlacedMark<number>[], edges: readonly number[]) {
  const borders = [0, length, ...edges, ...marks.flatMap(({ at }) => [at.start, at.end])];
  const points = [...new Set(borders)].sort((a, b) => a - b);
  return points.slice(0, -1).map((start, index) => ({
    start,
    end: points[index + 1],
    mark: marks.findLast(({ at }) => at.start <= start && start < at.end)?.mark ?? null,
  }));
}

it("gives the pieces the rule gives, for any marks", () => {
  // A fixed linear congruential sequence, so that a failure can be repeated.
  let seed = 25000;
  const random = (limit: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % limit;
  };
  for (let round = 0; round < 500; round += 1) {
    const length = random(25);
    const place = () => random(length + 1);
    const marks = Array.from({ length: random(9) }, (_, mark) => ({
      mark,
      // Some are empty or the wrong way round, as a prefill may be.
      at: { start: place(), end: place() },
    }));
    const edges = Array.from({ length: random(3) }, place);

    expect(piecesOf(length, marks, edges)).toEqual(plainly(length, marks, edges));
  }
});

it("takes 25,000 marks inside each other in 100,000 characters in well under a second", () => {
  const length = 100_000;
  const marks = Array.from({ length: 25_000 }, (_, mark) => ({
    mark,
    at: { start: mark, end: length - mark },
  }));
  const began = performance.now();
  const pieces = piecesOf(length, marks, []);

  expect(performance.now() - began).toBeLessThan(1000);
  expect(pieces).toHaveLength(49_999);
  expect(pieces[24_999]?.mark).toBe(24_999);
  expect(pieces.at(-1)?.mark).toBe(0);
});
