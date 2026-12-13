/**
 * Sequence tagging's selection rule (spec task-label-config 「序列標註預覽的圈選」):
 * spans are half-open; a selection that crosses or sits inside a span is
 * refused, one that only touches it is not.
 */
import { describe, expect, it } from "vitest";

import { blockingSpans } from "./span-rules";

const ORG = { start: 0, end: 3, label: "ORG" };
const PER = { start: 6, end: 9, label: "PER" };

describe("blockingSpans", () => {
  it("相交拒絕: refuses a selection that crosses a span", () => {
    expect(blockingSpans([ORG, PER], { start: 2, end: 5 })).toEqual([0]);
  });

  it("完全落在內拒絕: refuses a selection that sits inside a span", () => {
    expect(blockingSpans([ORG, PER], { start: 7, end: 8 })).toEqual([1]);
  });

  it("refuses a selection that covers spans, naming each", () => {
    expect(blockingSpans([ORG, PER], { start: 0, end: 9 })).toEqual([0, 1]);
  });

  it("相鄰允許: allows a selection that starts where a span ends", () => {
    expect(blockingSpans([ORG, PER], { start: 3, end: 6 })).toEqual([]);
  });

  it("allows a selection that ends where a span starts", () => {
    expect(blockingSpans([PER], { start: 3, end: 6 })).toEqual([]);
  });
});
