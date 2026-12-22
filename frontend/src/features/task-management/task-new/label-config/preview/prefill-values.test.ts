/**
 * What the previews start from in a checked value: every range keeps the text
 * it is in (design D1, D2).
 */
import { describe, expect, it } from "vitest";

import type { PrefillSegment, PrefillValue } from "../../dataset/prefill-scan";
import { prefilledSpans } from "./prefill-values";
import { prefilledTriples } from "./relation-triples";

const position = (segment: PrefillSegment, start: number, end: number) => ({ segment, start, end });

describe("prefilledSpans", () => {
  it("keeps each span's segment, and reads one that is no number as none", () => {
    const value: PrefillValue = {
      shape: "spans",
      value: [
        { ...position(1, 6, 8), label: "LOC" },
        { ...position(null, 0, 2), label: "PER" },
        { ...position("invalid", 0, 2), label: "PER" },
      ],
    };

    expect(prefilledSpans(value)).toEqual([
      { segment: 1, start: 6, end: 8, label: "LOC" },
      { segment: null, start: 0, end: 2, label: "PER" },
      { segment: null, start: 0, end: 2, label: "PER" },
    ]);
  });

  it("is empty for another shape", () => {
    expect(prefilledSpans({ shape: "label", value: "x" })).toEqual([]);
    expect(prefilledSpans(null)).toEqual([]);
  });
});

describe("prefilledTriples", () => {
  it("keeps the segment of both ends and of the relation when it has a place", () => {
    const [triple] = prefilledTriples({
      shape: "triples",
      value: [
        {
          e1: { ...position(1, 0, 2), text: "小明" },
          rel: { text: "住在", position: null },
          e2: { ...position(0, 0, 3), text: "王小明" },
          relationType: "lives",
        },
      ],
    });

    expect(triple?.e1).toEqual({ segment: 1, start: 0, end: 2, text: "小明" });
    expect(triple?.e2).toEqual({ segment: 0, start: 0, end: 3, text: "王小明" });
    expect(triple?.rel).toEqual({ text: "住在", position: null });
    expect(triple?.type).toBe("lives");
  });

  it("keeps the relation's position", () => {
    const [triple] = prefilledTriples({
      shape: "triples",
      value: [
        {
          e1: { ...position(null, 0, 2), text: "吸菸" },
          rel: { text: "導致", position: position(1, 2, 4) },
          e2: { ...position(null, 4, 6), text: "肺癌" },
          relationType: null,
        },
      ],
    });

    expect(triple?.rel).toEqual({ text: "導致", position: { segment: 1, start: 2, end: 4 } });
  });

  it("is empty for another shape", () => {
    expect(prefilledTriples({ shape: "number", value: 1 })).toEqual([]);
  });
});
