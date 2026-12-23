/**
 * Positions counted in characters (Unicode code points), as the dataset files
 * and Python count them. Every expected number below was printed by Python
 * (`len(text)`, `text[start:end]`), not by this code.
 */
import { describe, expect, it } from "vitest";

import { indexesOf, indexToPosition, positionToIndex, textLength } from "./text-positions";

/** One text: its length, a range in characters, the same range in string indexes, the marked part. */
const TEXTS: [string, string, number, [number, number], [number, number], string][] = [
  ["an emoji with a skin tone", "\u{1F44D}\u{1F3FD}今天天氣很好", 8, [4, 6], [6, 8], "天氣"],
  ["a surrogate pair", "\u{1F600}好", 2, [0, 1], [0, 2], "\u{1F600}"],
  ["the character after a pair", "\u{1F600}好", 2, [1, 2], [2, 3], "好"],
  ["a family of joined emoji", "\u{1F468}‍\u{1F469}‍\u{1F467}家", 6, [5, 6], [8, 9], "家"],
  ["a flag", "\u{1F1F9}\u{1F1FC}台灣", 4, [2, 4], [4, 6], "台灣"],
  ["a variation selector", "❤️愛", 3, [2, 3], [2, 3], "愛"],
  ["a combining accent", "éa", 3, [2, 3], [2, 3], "a"],
  ["a lone surrogate", "a\uD83Db", 3, [2, 3], [2, 3], "b"],
];

describe("text positions", () => {
  it.each(TEXTS)(
    "counts and marks %s like Python, there and back",
    (_name, text, length, [start, end], [from, to], marked) => {
      expect(textLength(text)).toBe(length);
      expect([positionToIndex(text, start), positionToIndex(text, end)]).toEqual([from, to]);
      expect(text.slice(from, to)).toBe(marked);
      expect([indexToPosition(text, from), indexToPosition(text, to)]).toEqual([start, end]);
    },
  );

  it("reads a position below 0 as the start and one past the end as the end", () => {
    expect(positionToIndex("\u{1F600}好", -1)).toBe(0);
    expect(positionToIndex("\u{1F600}好", 2)).toBe(3);
    expect(positionToIndex("\u{1F600}好", 9)).toBe(3);
    expect(indexToPosition("\u{1F600}好", -1)).toBe(0);
    expect(indexToPosition("\u{1F600}好", 9)).toBe(2);
  });

  it("counts an index inside a character as after that character", () => {
    expect(indexToPosition("好\u{1F600}好", 2)).toBe(2);
  });

  it("is 0 everywhere in an empty text", () => {
    expect([textLength(""), positionToIndex("", 3), indexToPosition("", 3)]).toEqual([0, 0, 0]);
  });
});

describe("indexesOf", () => {
  it("gives what positionToIndex gives for any places, in one pass", () => {
    // A fixed linear congruential sequence, so that a failure can be repeated.
    let seed = 778;
    const random = (limit: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % limit;
    };
    const parts = ["a", "字", "\u{1F600}", "\u{1F44D}\u{1F3FD}", "\uD83D", "\uDE00", "\n"];
    for (let round = 0; round < 200; round += 1) {
      const text = Array.from({ length: random(30) }, () => parts[random(parts.length)]).join("");
      const places = Array.from({ length: random(20) }, () => random(50) - 8);

      const at = indexesOf(text, places);

      expect(places.map((place) => at(place))).toEqual(
        places.map((place) => positionToIndex(text, place)),
      );
    }
  });
});
