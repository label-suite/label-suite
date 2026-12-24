/** Selecting in a dialogue with a finger (dialogue-answering ui-design §用手指). */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fingerDown, fingerSelects, fingerUp, longPress } from "./answer-controls.test-helper";
import { dialogueOf, rowOf, turnText, WORDS } from "./dialogue-sources.test-helper";
import { SpanSources, type SpanSourcesProps } from "./span-sources";

const onSelect = vi.fn();
const onSelectionEnd = vi.fn();

function Sources(given: Partial<SpanSourcesProps>) {
  return (
    <SpanSources
      items={dialogueOf(["第一則的內容", "第二則的內容", "第三則的內容"])}
      marks={[]}
      highlight={null}
      onSelect={onSelect}
      onSelectionEnd={onSelectionEnd}
      dialogue={WORDS}
      touchSettle
      {...given}
    />
  );
}
const wait = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  window.getSelection()?.removeAllRanges();
  vi.useRealTimers();
  onSelect.mockReset();
  onSelectionEnd.mockReset();
});

describe("a finger in the dialogue", () => {
  it("counts once it rests for 0.8 seconds, and adjusts the same one", () => {
    render(<Sources />);
    longPress(turnText(1), 0, 2);
    wait(799);
    expect(onSelect).not.toHaveBeenCalled();
    wait(1);
    fingerDown(turnText(1));
    fingerSelects(turnText(1), 0, 4);
    fingerUp(turnText(1));
    wait(800);
    expect(onSelect.mock.calls).toEqual([
      [{ segment: 1, start: 0, end: 2 }],
      [{ segment: 1, start: 0, end: 4 }, true],
    ]);
  });

  it("手指調整到另一則: says it crosses once it rests, drops it and leaves the mark as it was", () => {
    render(<Sources />);
    longPress(turnText(1), 0, 2);
    wait(800);
    fingerDown(turnText(1));
    fingerSelects(turnText(1), 0, 3, { to: turnText(2) });
    fingerUp(turnText(2));
    expect(screen.queryByRole("alert")).toBeNull();
    wait(800);
    expect(screen.getByRole("alert")).toHaveTextContent(WORDS.crossTurn);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelectionEnd).toHaveBeenCalledTimes(1);
    expect(window.getSelection()?.rangeCount).toBe(0);
  });

  it("does not draw anything again while its selection is there", () => {
    const { rerender } = render(<Sources />);
    longPress(turnText(1), 0, 2);
    wait(800);
    const before = [0, 1, 2].map((index) => rowOf(index).innerHTML);
    rerender(
      <Sources
        marks={[
          { segment: 1, start: 0, end: 2, color: "#6366F1" },
          { segment: 2, start: 0, end: 2, color: "#6366F1" },
        ]}
      />,
    );
    expect([0, 1, 2].map((index) => rowOf(index).innerHTML)).toEqual(before);

    act(() => {
      window.getSelection()?.removeAllRanges();
      fireEvent(document, new Event("selectionchange"));
    });
    expect(screen.getAllByTestId("sequence-span")).toHaveLength(2);
  });
});
