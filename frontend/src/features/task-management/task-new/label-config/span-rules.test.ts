/**
 * Sequence tagging's selection rule (spec task-label-config 「序列標註預覽的圈選」):
 * spans are half-open; a selection that crosses or sits inside a span is
 * refused, one that only touches it is not.
 */
import { describe, expect, it } from "vitest";

import { blockingSpans, rangesIntersect, sameRange } from "./span-rules";

const ORG = { segment: null, start: 0, end: 3, label: "ORG" };
const PER = { segment: null, start: 6, end: 9, label: "PER" };

describe("blockingSpans", () => {
  it("相交拒絕: refuses a selection that crosses a span", () => {
    expect(blockingSpans([ORG, PER], { segment: null, start: 2, end: 5 })).toEqual([0]);
  });

  it("完全落在內拒絕: refuses a selection that sits inside a span", () => {
    expect(blockingSpans([ORG, PER], { segment: null, start: 7, end: 8 })).toEqual([1]);
  });

  it("refuses a selection that covers spans, naming each", () => {
    expect(blockingSpans([ORG, PER], { segment: null, start: 0, end: 9 })).toEqual([0, 1]);
  });

  it("相鄰允許: allows a selection that starts where a span ends", () => {
    expect(blockingSpans([ORG, PER], { segment: null, start: 3, end: 6 })).toEqual([]);
  });

  it("allows a selection that ends where a span starts", () => {
    expect(blockingSpans([PER], { segment: null, start: 3, end: 6 })).toEqual([]);
  });

  it("項目對的兩段同起訖不算相交: compares only the ranges of the same text", () => {
    const first = { segment: 0, start: 0, end: 2 };

    expect(blockingSpans([first], { segment: 1, start: 0, end: 2 })).toEqual([]);
    expect(blockingSpans([first], { segment: 0, start: 0, end: 2 })).toEqual([0]);
  });
});

describe("rangesIntersect", () => {
  it("is false for two texts, and as before in one text or without texts", () => {
    const range = (segment: number | null, start: number, end: number) => ({ segment, start, end });

    expect(rangesIntersect(range(0, 0, 2), range(1, 0, 2))).toBe(false);
    expect(rangesIntersect(range(1, 0, 2), range(1, 1, 3))).toBe(true);
    expect(rangesIntersect(range(null, 0, 2), range(null, 1, 3))).toBe(true);
    expect(rangesIntersect(range(null, 0, 2), range(null, 2, 3))).toBe(false);
  });
});

describe("sameRange", () => {
  it("is true only for the same text, start and end", () => {
    const range = { segment: 1, start: 0, end: 2 };

    expect(sameRange(range, { ...range })).toBe(true);
    expect(sameRange({ ...range, segment: null }, { ...range, segment: null })).toBe(true);
    expect(sameRange(range, { ...range, segment: 0 })).toBe(false);
    expect(sameRange(range, { ...range, start: 1 })).toBe(false);
    expect(sameRange(range, { ...range, end: 3 })).toBe(false);
  });
});
