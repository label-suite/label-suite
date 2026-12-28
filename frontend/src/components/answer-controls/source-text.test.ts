/** What the marks of a text say, read together or one by one. */
import { expect, it } from "vitest";

import { nameOf, type SourceItem, textAt, textOf, textsAt } from "./source-text";

const ITEMS: SourceItem[] = [
  { segment: 0, name: "前提", source: { kind: "text", text: "\u{1F600}台積電" } },
  { segment: 1, name: "假設", source: { kind: "omitted" } },
];

it("reads many ranges as it reads one, each in its own text", () => {
  const ranges = [
    { segment: 0, start: 1, end: 4 },
    { segment: 1, start: 0, end: 2 },
    { segment: 0, start: 0, end: 1 },
    { segment: 0, start: 2, end: 99 },
  ];

  expect(textsAt(ITEMS, ranges)).toEqual(["台積電", "", "\u{1F600}", "積電"]);
  expect(textsAt(ITEMS, ranges)).toEqual(ranges.map((range) => textAt(ITEMS, range)));
});

/** Items that count how often their place is read, as a dialogue of `length` turns. */
function counted(length: number) {
  const seen = { items: 0, marks: 0 };
  const items = Array.from({ length }, (_, index): SourceItem => ({
    get segment() {
      seen.items += 1;
      return index;
    },
    name: `第 ${String(index + 1)} 則`,
    source: { kind: "text", text: `第${String(index + 1)}則的內容` },
  }));
  const marks = Array.from({ length: 5_000 }, (_, index) => ({
    get segment() {
      seen.marks += 1;
      return index * 4;
    },
    start: 0,
    end: 1,
  }));
  return { items, marks, seen };
}

it("reads 5,000 marks of 20,000 turns by looking at each mark and each turn a fixed number of times", () => {
  const { items, marks, seen } = counted(20_000);
  expect(textsAt(items, marks)).toEqual(marks.map(() => "第"));
  expect(seen.marks).toBeLessThanOrEqual(2 * marks.length);
  expect(seen.items).toBeLessThanOrEqual(2 * items.length);
});

it("finds a turn's text and name without going through the turns again", () => {
  const { items, seen } = counted(20_000);
  textOf(items, 0);
  const once = seen.items;
  for (let segment = 0; segment < 20_000; segment += 4) {
    expect(textOf(items, segment)).toBe(`第${String(segment + 1)}則的內容`);
    expect(nameOf(items, segment)).toBe(`第 ${String(segment + 1)} 則`);
  }
  expect(seen.items).toBe(once);
  expect(textOf(items, 20_000)).toBe("");
  expect(nameOf(items, null)).toBeNull();
});
