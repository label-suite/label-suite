/** Selecting in the turns of a dialogue (dialogue-answering ui-design §圈選). */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { dragAcross, dragSelect, tripleClick } from "./answer-controls.test-helper";
import { dialogueOf, rowOf, turnText, WORDS } from "./dialogue-sources.test-helper";
import { SpanSources, type SourceMark, type SpanSourcesProps } from "./span-sources";

const TEXTS = ["台積電董事長", "他在台北轉車再回台北", "魏哲家出席"];

/** Counts how often the pieces of each text are cut, which is once each time it is drawn. */
const cut = vi.hoisted(() => ({ texts: [] as string[] }));
vi.mock("./text-positions", async (original) => {
  const real = await original<typeof import("./text-positions")>();
  return {
    ...real,
    indexesOf: (text: string, positions: readonly number[]) => {
      cut.texts.push(text);
      return real.indexesOf(text, positions);
    },
  };
});

const onSelect = vi.fn();
afterEach(() => {
  onSelect.mockReset();
  cut.texts.length = 0;
  window.getSelection()?.removeAllRanges();
});

function Sources(given: Partial<SpanSourcesProps>) {
  return (
    <SpanSources
      items={dialogueOf(TEXTS)}
      marks={[]}
      highlight={null}
      onSelect={onSelect}
      dialogue={WORDS}
      {...given}
    />
  );
}
const mark = (segment: number, start: number, end: number): SourceMark => ({
  segment,
  start,
  end,
  color: "#6366F1",
  label: "PER",
});
const alerts = () => screen.queryAllByRole("alert").map((each) => each.textContent);

describe("DialogueSources", () => {
  it("draws every turn with who speaks and the number, and each mark in its own turn", () => {
    render(
      <Sources
        items={dialogueOf(TEXTS, { 2: { indented: true, reply: "跨發言 · 回應 #0" } })}
        marks={[mark(1, 2, 4), mark(2, 0, 3)]}
        highlight={{ segment: 0, start: 0, end: 3, tone: "pending" }}
      />,
    );
    expect(rowOf(0)).toHaveTextContent("王王小明#0台積電董事長");
    expect(rowOf(2)).toHaveTextContent("王小明#2跨發言 · 回應 #0魏哲家出席");
    const marks = (index: number) =>
      within(rowOf(index))
        .queryAllByTestId("sequence-span")
        .map((each) => each.textContent);
    expect([marks(0), marks(1), marks(2)]).toEqual([[], ["台北"], ["魏哲家"]]);
    expect(within(rowOf(0)).getByTestId("sequence-span-pending")).toHaveTextContent("台積電");
    expect(screen.getAllByTestId("sequence-span-pending")).toHaveLength(1);
  });

  it("reports the turn and the place in its own text, also when two numbers are the same", () => {
    render(<Sources items={dialogueOf(TEXTS, { 0: { number: "7" }, 2: { number: "7" } })} />);
    dragSelect(turnText(2), 0, 3);
    expect(onSelect.mock.calls).toEqual([[{ segment: 2, start: 0, end: 3 }]]);
    expect(window.getSelection()?.rangeCount).toBe(0);
    expect(alerts()).toEqual([]);
  });

  it("跨發言反白被拒: says so once, adds nothing and drops the selection, until the next one", () => {
    render(<Sources />);
    dragAcross(turnText(1), 0, turnText(2), 2);
    expect(alerts()).toEqual([WORDS.crossTurn]);
    expect(onSelect).not.toHaveBeenCalled();
    expect(window.getSelection()?.rangeCount).toBe(0);

    dragSelect(turnText(1), 0, 2);
    expect(alerts()).toEqual([]);
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it.each(["dialogue-speaker", "dialogue-utt-id"])("refuses a selection of the %s", (part) => {
    render(<Sources />);
    dragSelect(within(rowOf(1)).getByTestId(part), 0, 2);
    expect(alerts()).toEqual([WORDS.crossTurn]);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("treats a drag that is let go outside the dialogue as one inside it", () => {
    render(
      <>
        <Sources />
        <p>儲存與送出</p>
      </>,
    );
    const outside = screen.getByText("儲存與送出");
    fireEvent.mouseDown(turnText(2));
    dragAcross(turnText(2), 0, outside, 2);
    expect(alerts()).toEqual([WORDS.crossTurn]);
    expect(window.getSelection()?.rangeCount).toBe(0);
    expect(onSelect).not.toHaveBeenCalled();

    // A press that began elsewhere is not the dialogue's.
    fireEvent.mouseDown(outside);
    dragAcross(outside, 0, outside, 3);
    expect(window.getSelection()?.toString()).toBe("儲存與");
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("takes a range of one turn, too, when the mouse is let go beside the dialogue", () => {
    render(
      <>
        <Sources />
        <p>旁邊</p>
      </>,
    );
    fireEvent.mouseDown(turnText(1));
    const range = document.createRange();
    const words = turnText(1).querySelector("span")?.firstChild;
    if (words == null) throw new Error("no text");
    range.setStart(words, 2);
    range.setEnd(words, 4);
    window.getSelection()?.addRange(range);
    fireEvent.mouseUp(screen.getByText("旁邊"));
    expect(onSelect.mock.calls).toEqual([[{ segment: 1, start: 2, end: 4 }]]);
    expect(alerts()).toEqual([]);
  });

  it("does not take an end at the beginning of the next turn for a crossing", () => {
    render(<Sources />);
    dragAcross(turnText(0), 3, within(rowOf(1)).getByTestId("dialogue-avatar"), 0);
    expect(alerts()).toEqual([]);
    expect(onSelect.mock.calls).toEqual([[{ segment: 0, start: 3, end: 6 }]]);
  });

  it("連點三下選整則發言: the whole turn in the place of the second click's word", () => {
    render(<Sources />);
    tripleClick(turnText(1), 2, 4);
    expect(onSelect.mock.calls).toEqual([
      [{ segment: 1, start: 2, end: 4 }],
      [{ segment: 1, start: 0, end: 10 }, true],
    ]);
    expect(alerts()).toEqual([]);
  });

  it("does nothing for a selection of 「沒有內容」, however it is clicked", () => {
    render(<Sources items={dialogueOf(["", "甲"])} />);
    const none = screen.getByText("沒有內容");
    dragSelect(none, 0, 2);
    fireEvent.mouseUp(none, { detail: 3 });
    expect(onSelect).not.toHaveBeenCalled();
    expect(alerts()).toEqual([]);
    expect(rowOf(0)).toHaveTextContent("#0沒有內容");
  });

  it("[04-02-S460] says it cannot tell the place when the page shows other words, and guesses none", () => {
    render(<Sources />);
    const shown = turnText(1).querySelector("span")?.firstChild;
    if (shown == null) throw new Error("no text");
    // As a browser that translates the page leaves it.
    shown.nodeValue = "台北回來又去台北";
    dragSelect(turnText(1), 0, 2);
    expect(alerts()).toEqual([WORDS.ambiguous]);
    expect(onSelect).not.toHaveBeenCalled();

    shown.nodeValue = "轉車再走";
    dragSelect(turnText(1), 0, 2);
    expect(alerts()).toEqual([]);
    expect(onSelect.mock.calls).toEqual([[{ segment: 1, start: 4, end: 6 }]]);
  });

  it("says one sentence at a time: its own before the control's, which comes back on a type", () => {
    render(
      <div data-span-control="">
        <Sources rejection={<p role="alert">相交</p>} />
        <div data-takes-selection="">
          <button type="button">PER</button>
        </div>
      </div>,
    );
    expect(alerts()).toEqual(["相交"]);
    dragAcross(turnText(0), 0, turnText(1), 2);
    expect(alerts()).toEqual([WORDS.crossTurn]);
    fireEvent.click(screen.getByRole("button", { name: "PER" }));
    expect(alerts()).toEqual(["相交"]);
  });

  it("keeps what it says in sight at the bottom of the part of the dialogue that shows", () => {
    render(<Sources />);
    expect(screen.queryByTestId("dialogue-selection-tray")).toBeNull();
    dragAcross(turnText(0), 0, turnText(1), 2);
    const tray = screen.getByTestId("dialogue-selection-tray");
    expect(tray).toHaveClass("sticky", "bottom-(--selection-tray-bottom,var(--space-sm))");
    expect(screen.getByTestId("dialogue-block")).toContainElement(tray);
    expect(tray).toContainElement(screen.getByRole("alert"));
  });

  it("整串沒有文字只寫一次沒有內容: a sentence, no row and nothing to press", () => {
    render(<Sources items={[]} />);
    expect(screen.getByTestId("dialogue-block").textContent).toBe("沒有內容");
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("leaves the browser its selection when it is only to be read", () => {
    render(<Sources readOnly highlight={{ segment: 0, start: 0, end: 3, tone: "pending" }} />);
    dragAcross(turnText(0), 0, turnText(1), 2);
    expect(alerts()).toEqual([]);
    expect(window.getSelection()?.isCollapsed).toBe(false);
    dragSelect(turnText(0), 0, 2);
    expect(onSelect).not.toHaveBeenCalled();
    expect(window.getSelection()?.toString()).toBe("台積");
    expect(screen.queryByTestId("sequence-span-pending")).toBeNull();
  });
});

describe("只重畫有改變的發言", () => {
  const LONG = Array.from({ length: 500 }, (_, index) => `第${String(index)}則的內容`);
  /** The turns drawn since the last look, by their texts. */
  const drawn = () => new Set(cut.texts.splice(0));

  it("draws one turn again for a new mark, a new selection and none for a refusal", () => {
    const start = [mark(3, 0, 1), mark(400, 0, 1)];
    const { rerender } = render(<Sources items={dialogueOf(LONG)} marks={start} />);
    expect(drawn().size).toBe(500);

    rerender(
      <Sources
        items={dialogueOf(LONG)}
        marks={start.map((each) => ({ ...each }))}
        highlight={{ segment: 250, start: 0, end: 2, tone: "pending" }}
      />,
    );
    expect(drawn()).toEqual(new Set([LONG[250]]));

    rerender(<Sources items={dialogueOf(LONG)} marks={[...start, mark(250, 0, 2)]} />);
    expect(drawn()).toEqual(new Set([LONG[250]]));

    dragAcross(turnText(7), 0, turnText(8), 1);
    expect(alerts()).toEqual([WORDS.crossTurn]);
    expect(drawn()).toEqual(new Set());
  });
});
