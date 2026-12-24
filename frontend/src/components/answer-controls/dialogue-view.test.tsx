/** The two ways to show a dialogue (dialogue-answering ui-design §兩個顯示按鈕). */
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { dragAcross, dragSelect } from "./answer-controls.test-helper";
import { dialogueOf, turnText, WORDS } from "./dialogue-sources.test-helper";
import {
  type SourceHighlight,
  type SourceMark,
  SpanSources,
  type SpanSourcesProps,
} from "./span-sources";

/** Counts the texts cut into pieces, once each time one is drawn. */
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

const mark = (segment: number, start: number, end: number): SourceMark => ({
  segment,
  start,
  end,
  color: "#6366F1",
  label: "PER",
});
const PENDING: SourceHighlight = { segment: 1, start: 0, end: 3, tone: "pending" };
const TEXTS = ["台積電董事長", "魏哲家出席"];
function Sources(given: Partial<SpanSourcesProps>) {
  return (
    <SpanSources
      items={dialogueOf(TEXTS)}
      marks={[mark(0, 0, 3)]}
      highlight={null}
      onSelect={onSelect}
      dialogue={WORDS}
      {...given}
    />
  );
}
const group = () => screen.getByRole("group", { name: "對話串的顯示方式" });
const view = (name: string) => within(group()).getByRole("button", { name });
const spans = () => screen.queryAllByTestId("sequence-span").map((each) => each.textContent);

describe("顯示已標實體／純文字", () => {
  it("is a named group of two buttons over the turns, of which one is always pressed", async () => {
    const user = userEvent.setup();
    render(<Sources />);
    expect(screen.getByTestId("dialogue-block").firstElementChild).toBe(group());
    expect(screen.queryByText("對話串的顯示方式")).toBeNull();
    const pressed = () => [view("顯示已標實體"), view("純文字")].map((each) => each.ariaPressed);
    expect(pressed()).toEqual(["true", "false"]);
    await user.click(view("純文字"));
    expect(pressed()).toEqual(["false", "true"]);
    expect(view("純文字")).toHaveFocus();
    await user.click(view("純文字"));
    expect(pressed()).toEqual(["false", "true"]);
    await user.click(view("顯示已標實體"));
    expect(pressed()).toEqual(["true", "false"]);
  });

  it("draws nothing over the plain text, takes a selection as before, and draws all of it again", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Sources highlight={PENDING} />);
    expect(spans()).toEqual(["台積電"]);
    await user.click(view("純文字"));
    expect(spans()).toEqual([]);
    expect(screen.queryByTestId("sequence-span-pending")).toBeNull();
    dragSelect(turnText(1), 0, 3);
    expect(onSelect.mock.calls).toEqual([[{ segment: 1, start: 0, end: 3 }]]);
    rerender(<Sources marks={[mark(0, 0, 3), mark(1, 0, 3)]} />);
    expect(spans()).toEqual([]);
    await user.click(view("顯示已標實體"));
    expect(spans()).toEqual(["台積電", "魏哲家"]);
  });

  it("says what is selected in plain text, where it cannot be seen, unless the control does", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Sources highlight={PENDING} />);
    const said = () => screen.queryByText("已選取「魏哲家」");
    expect(said()).toBeNull();
    await user.click(view("純文字"));
    expect(said()).toBeVisible();
    expect(screen.getByTestId("dialogue-selection-tray")).toContainElement(said());
    rerender(<Sources highlight={PENDING} saysSelection />);
    expect(said()).toBeNull();
    dragSelect(turnText(1), 0, 3);
    rerender(<Sources highlight={{ ...PENDING, tone: "error" }} rejection={<p>相交</p>} />);
    expect(said()).toBeNull();
    expect(screen.getByText("相交")).toBeVisible();
  });

  it("still shows what the keyboard is selecting in plain text", async () => {
    const user = userEvent.setup();
    render(<Sources keyboardSelect="按住 Shift 選取" />);
    await user.click(view("純文字"));
    turnText(1).focus();
    await user.keyboard("{Shift>}{ArrowRight}{/Shift}");
    expect(screen.getByTestId("span-cursor")).toBeInTheDocument();
    expect(screen.getAllByTestId("sequence-span-pending").map((each) => each.textContent)).toEqual([
      "魏",
    ]);
  });

  it("takes back what was refused, its own sentence and the control's, until the next one", async () => {
    const user = userEvent.setup();
    render(<Sources rejection={<p role="alert">相交</p>} />);
    dragAcross(turnText(0), 0, turnText(1), 1);
    expect(screen.getByRole("alert")).toHaveTextContent(WORDS.crossTurn);
    await user.click(view("純文字"));
    expect(screen.queryByRole("alert")).toBeNull();
    dragSelect(turnText(0), 0, 1);
    expect(screen.getByRole("alert")).toHaveTextContent("相交");
  });

  it("can be switched where the dialogue is only to be read", () => {
    render(<Sources readOnly />);
    fireEvent.click(view("純文字"));
    expect(spans()).toEqual([]);
  });

  it("draws only the turns with marks again, of 500", () => {
    const long = Array.from({ length: 500 }, (_, index) => `第${String(index)}則的內容`);
    render(<Sources items={dialogueOf(long)} marks={[mark(3, 0, 1), mark(400, 0, 1)]} />);
    cut.texts.length = 0;
    fireEvent.click(view("純文字"));
    expect(new Set(cut.texts.splice(0))).toEqual(new Set([long[3], long[400]]));
    fireEvent.click(view("顯示已標實體"));
    expect(new Set(cut.texts)).toEqual(new Set([long[3], long[400]]));
  });
});
