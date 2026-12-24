/** What the marks of a text say, read together or one by one. */
import { expect, it } from "vitest";

import { type SourceItem, textAt, textsAt } from "./source-text";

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
