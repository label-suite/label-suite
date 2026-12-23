/**
 * The whole answer of an item in one place (annotation-answering ui-design
 * §答案放在哪裡; spec annotation-prefill 「預填只在開啟時帶入一次」).
 */
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { AnswerSpan } from "./answer-values";
import { prefilledAnswer } from "./output-starts";
import type { PrefillStart } from "./read-prefill";
import { useItemAnswer, type OutputStart } from "./use-item-answer";

const start = (value: PrefillStart["value"], more: Partial<PrefillStart> = {}): PrefillStart => ({
  value,
  refusedScores: [],
  skipped: [],
  mismatched: 0,
  ...more,
});
const mark = (from: number, to: number): AnswerSpan => ({
  segment: null,
  start: from,
  end: to,
  label: "ORG",
});
const STARTS: readonly OutputStart[] = [
  { key: "a", start: start({ kind: "choice", label: "positive" }) },
  { key: "b", start: start({ kind: "spans", spans: [] }) },
  { key: "c", start: start({ kind: "scores", values: [null] }, { refusedScores: [9] }) },
];

function open(starts: readonly OutputStart[] = STARTS) {
  const begin = vi.fn((given: readonly OutputStart[]) => given);
  const view = renderHook(({ given }) => useItemAnswer(() => prefilledAnswer(begin(given))), {
    initialProps: { given: starts },
  });
  return { ...view, begin };
}

describe("整筆答案", () => {
  it("starts with the prefill of every output type, and gives the whole answer back", () => {
    const { result } = open();

    expect(
      result.current.outputs.map(({ key, value, bypassed }) => [key, value, bypassed]),
    ).toEqual([
      ["a", { kind: "choice", label: "positive" }, false],
      ["b", { kind: "spans", spans: [] }, false],
      ["c", { kind: "scores", values: [null] }, false],
    ]);
    expect(result.current.outputs[2]?.refusedScores).toEqual([9]);
  });

  it("重新讀取不蓋掉已改的: the prefill is read once, whatever comes later", () => {
    const { result, rerender, begin } = open();
    act(() => {
      result.current.change("a", { kind: "choice", label: "negative" });
    });
    rerender({ given: [{ key: "a", start: start({ kind: "choice", label: "positive" }) }] });

    expect(result.current.outputs[0]?.value).toEqual({ kind: "choice", label: "negative" });
    expect(result.current.outputs).toHaveLength(3);
    expect(begin).toHaveBeenCalledTimes(1);
  });

  it("changes one output type and leaves the others as they are, the same objects", () => {
    const { result } = open();
    const [first, , third] = result.current.outputs;
    act(() => {
      result.current.change("b", { kind: "spans", spans: [mark(0, 2)] });
    });

    expect(result.current.outputs[1]?.value).toEqual({ kind: "spans", spans: [mark(0, 2)] });
    expect(result.current.outputs[0]).toBe(first);
    expect(result.current.outputs[2]).toBe(third);
  });

  it("takes two changes made before the page is drawn again", () => {
    const { result } = open();
    act(() => {
      result.current.change("a", { kind: "choice", label: "negative" });
      result.current.change("b", { kind: "spans", spans: [mark(0, 2)] });
    });

    expect(result.current.outputs[0]?.value).toEqual({ kind: "choice", label: "negative" });
    expect(result.current.outputs[1]?.value).toEqual({ kind: "spans", spans: [mark(0, 2)] });
  });

  it("replaces one mark in its place, with none added", () => {
    const { result } = open();
    const three = [mark(0, 2), mark(4, 5), mark(7, 9)];
    act(() => {
      result.current.change("b", { kind: "spans", spans: three });
    });
    act(() => {
      result.current.change("b", {
        kind: "spans",
        spans: three.map((each, index) => (index === 1 ? mark(4, 6) : each)),
      });
    });

    expect(result.current.outputs[1]?.value).toEqual({
      kind: "spans",
      spans: [mark(0, 2), mark(4, 6), mark(7, 9)],
    });
  });

  it("無法判定: clears only that one, and starts it over from the prefill when it is taken back", () => {
    const { result } = open();
    act(() => {
      result.current.change("a", { kind: "choice", label: "negative" });
      result.current.change("b", { kind: "spans", spans: [mark(0, 2)] });
    });
    act(() => {
      result.current.bypass("a", true);
    });

    expect(result.current.outputs[0]).toMatchObject({
      value: { kind: "choice", label: null },
      bypassed: true,
    });
    expect(result.current.outputs[1]?.value).toEqual({ kind: "spans", spans: [mark(0, 2)] });

    act(() => {
      result.current.bypass("a", false);
    });
    expect(result.current.outputs[0]).toMatchObject({
      value: { kind: "choice", label: "positive" },
      bypassed: false,
    });
  });

  it("asks for a refused score again after 無法判定 is taken back", () => {
    const { result } = open();
    act(() => {
      result.current.bypass("c", true);
    });
    expect(result.current.outputs[2]).toMatchObject({
      value: { kind: "scores", values: [null] },
      refusedScores: [null],
    });
    act(() => {
      result.current.bypass("c", false);
    });

    expect(result.current.outputs[2]?.refusedScores).toEqual([9]);
  });

  it("does not change what is bypassed", () => {
    const { result } = open();
    act(() => {
      result.current.bypass("a", true);
      result.current.change("a", { kind: "choice", label: "negative" });
    });

    expect(result.current.outputs[0]?.value).toEqual({ kind: "choice", label: null });
  });

  it("keeps the reason with its tick, and drops it with it", () => {
    const { result } = open();
    act(() => {
      result.current.explain("a", "還沒勾");
    });
    expect(result.current.outputs[0]?.bypassReason).toBe("");
    act(() => {
      result.current.bypass("a", true);
      result.current.explain("a", "看不出來");
    });
    expect(result.current.outputs.map(({ bypassReason }) => bypassReason)).toEqual([
      "看不出來",
      "",
      "",
    ]);
    act(() => {
      result.current.bypass("a", false);
    });
    act(() => {
      result.current.bypass("a", true);
    });

    expect(result.current.outputs[0]?.bypassReason).toBe("");
  });

  it("連帶: the follower's own tick and reason go, and come back with neither", () => {
    const { result } = open();
    act(() => {
      result.current.bypass("a", true);
      result.current.explain("a", "自己的理由");
      result.current.bypass("b", true, "a");
    });
    const gone = { bypassed: false, bypassReason: "", withheld: true, value: { label: null } };
    expect(result.current.outputs[0]).toMatchObject(gone);
    act(() => {
      result.current.bypass("a", true);
      result.current.explain("a", "不能寫");
    });
    expect(result.current.outputs[0]).toMatchObject(gone);
    act(() => {
      result.current.bypass("b", false, "a");
    });

    expect(result.current.outputs[0]).toMatchObject({
      bypassed: false,
      bypassReason: "",
      withheld: false,
      value: { label: "positive" },
    });
  });
});
