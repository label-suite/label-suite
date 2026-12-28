/** The entities a relation alone is given: the placed ends of its prefilled triples (spec 04-02 §關係識別). */
import { describe, expect, it } from "vitest";

import type { AnswerPart, AnswerTriple } from "./answer-values";
import { entitiesOf } from "./prefilled-entities";

const part = (text: string, start?: number, segment: number | null = null): AnswerPart => ({
  text,
  position: start === undefined ? null : { segment, start, end: start + 1 },
});
const triple = (e1: AnswerPart, e2: AnswerPart): AnswerTriple => ({
  e1,
  rel: part("r", 90),
  e2,
  type: null,
});
/** As many triples as one record of 1 MiB can hold. */
const MANY = 38_834;

describe("entitiesOf", () => {
  it("takes each place once, with its first text, in the order of the triples", () => {
    expect(
      entitiesOf([
        triple(part("甲", 4), part("乙", 0)),
        triple(part("乙 again", 0), part("沒有位置")),
        triple(part("丙", 4, 1), part("甲 again", 4)),
      ]),
    ).toEqual([
      { segment: null, start: 4, end: 5, text: "甲" },
      { segment: null, start: 0, end: 1, text: "乙" },
      { segment: 1, start: 4, end: 5, text: "丙" },
    ]);
  });

  it.each([
    ["different places", (index: number) => index, MANY * 2],
    ["the same places", (index: number) => index % 2, 2],
  ] as const)("reads a whole record of triples at %s at once", (_name, startOf, expected) => {
    const triples = Array.from({ length: MANY }, (_, index) =>
      triple(part("a", startOf(index * 2)), part("b", startOf(index * 2 + 1))),
    );

    const began = performance.now();
    const found = entitiesOf(triples);
    const took = performance.now() - began;

    expect(found).toHaveLength(expected);
    // Looking through all that was found for every end took many seconds here.
    expect(took).toBeLessThan(1000);
  });
});
