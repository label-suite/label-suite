/**
 * Going through a dialogue with the keyboard (dialogue-answering ui-design
 * §用鍵盤). jsdom has no lines, so one is as long as the text has it, and every
 * place in it is as near; wrapped lines are walked in e2e.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { dragAcross, dragSelect } from "./answer-controls.test-helper";
import { dialogueOf, turnText, WORDS } from "./dialogue-sources.test-helper";
import { SpanSources, type SpanSourcesProps } from "./span-sources";

const HELP = "用方向鍵移動，按住 Shift 選取，按 Enter 完成，按 Esc 取消。";
const TEXTS = ["第一則", "第二則\n有兩行", "第三則", "", "第五則"];

const onSelect = vi.fn();
afterEach(() => {
  onSelect.mockReset();
  window.getSelection()?.removeAllRanges();
});

function show(given: Partial<SpanSourcesProps> = {}) {
  const sources = (more: Partial<SpanSourcesProps> = {}) => (
    <>
      <button type="button">前</button>
      <SpanSources
        items={dialogueOf(TEXTS)}
        marks={[]}
        highlight={null}
        onSelect={onSelect}
        dialogue={WORDS}
        keyboardSelect={HELP}
        {...given}
        {...more}
      />
      <button type="button">後</button>
    </>
  );
  const { rerender } = render(sources());
  return {
    user: userEvent.setup(),
    again: (more: Partial<SpanSourcesProps>) => {
      rerender(sources(more));
    },
  };
}

/** Which turns the Tab key stops at. */
const stops = () =>
  [0, 1, 2, 3, 4].filter((index) => turnText(index).getAttribute("tabindex") === "0");
/** The turn with the focus, and what of it stands before the cursor. */
function at(): [number, string] {
  const cursor = screen.getByTestId("span-cursor");
  const index = [0, 1, 2, 3, 4].findIndex((each) => turnText(each).contains(cursor));
  expect(turnText(index)).toHaveFocus();
  const range = document.createRange();
  range.selectNodeContents(turnText(index));
  if (cursor.dataset.side === "after") range.setEndAfter(cursor);
  else range.setEndBefore(cursor);
  return [index, range.toString()];
}
const pending = () =>
  screen
    .queryAllByTestId("sequence-span-pending")
    .map((each) => each.textContent)
    .join("");

describe("the dialogue with a keyboard", () => {
  it("is one tab stop at the first turn with a text, and Tab leaves all of it", async () => {
    const { user } = show({ items: dialogueOf(["", "甲", "乙", "", "丙"]) });
    expect(stops()).toEqual([1]);
    await user.click(screen.getByRole("button", { name: "前" }));
    await user.tab();
    expect(at()).toEqual([1, ""]);
    await user.tab();
    expect(screen.getByRole("button", { name: "後" })).toHaveFocus();
    await user.tab({ shift: true });
    expect(at()[0]).toBe(1);
  });

  it("names each turn's text by who speaks and its number, a read-only text box", () => {
    show({ items: dialogueOf(["甲", "乙", "", "丙", "丁"], { 1: { speaker: null } }) });
    expect(screen.getAllByRole("textbox").map((each) => each.ariaLabel)).toEqual([
      "原始文本 王小明 #0",
      "原始文本 #1",
      "原始文本 Lin #3",
      "原始文本 王小明 #4",
    ]);
    expect(turnText(0)).toHaveAttribute("aria-readonly", "true");
    expect(turnText(0)).toHaveAccessibleDescription(HELP);
    expect(turnText(2)).not.toHaveAttribute("tabindex");
  });

  it("對話串用鍵盤走: down on the last line and up on the first go to the turn beside", async () => {
    const { user } = show();
    await user.click(screen.getByRole("button", { name: "前" }));
    await user.tab();
    await user.keyboard("{ArrowDown}");
    expect(at()).toEqual([1, ""]);
    expect(stops()).toEqual([1]);
    await user.keyboard("{ArrowDown}");
    expect(at()).toEqual([1, "第二則\n"]);
    await user.keyboard("{ArrowDown}");
    expect(at()[0]).toBe(2);
    await user.keyboard("{ArrowUp}");
    expect(at()).toEqual([1, "第二則\n"]);
    await user.keyboard("{ArrowUp}{ArrowUp}");
    expect(at()[0]).toBe(0);
  });

  it("goes over a turn without a text, and stops at the first and the last", async () => {
    const { user } = show();
    turnText(2).focus();
    await user.keyboard("{ArrowDown}");
    expect(at()).toEqual([4, ""]);
    await user.keyboard("{ArrowDown}");
    expect(at()).toEqual([4, "第五則"]);
    await user.keyboard("{ArrowUp}");
    expect(at()[0]).toBe(2);
    await user.keyboard("{ArrowUp}{ArrowUp}{ArrowUp}{ArrowUp}");
    expect(at()).toEqual([0, ""]);
  });

  it("stays in the turn with Shift, without a word about turns, and takes it on Enter", async () => {
    const { user } = show();
    turnText(2).focus();
    await user.keyboard("{ArrowRight}{Shift>}{ArrowDown}{ArrowDown}{/Shift}");
    expect(at()).toEqual([2, "第三則"]);
    expect(pending()).toBe("三則");
    expect(screen.queryByRole("alert")).toBeNull();
    await user.keyboard("{Enter}");
    expect(onSelect.mock.calls).toEqual([[{ segment: 2, start: 1, end: 3 }]]);
    expect(at()[0]).toBe(2);
  });

  it("drops what is selected and not taken when it goes to another turn", async () => {
    const { user } = show();
    turnText(0).focus();
    await user.keyboard("{Shift>}{ArrowRight}{/Shift}{ArrowDown}");
    expect(at()[0]).toBe(1);
    expect(pending()).toBe("");
    await user.keyboard("{Enter}");
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("comes back to the turn it was in last, also one pressed with the mouse", async () => {
    const { user } = show();
    await user.click(turnText(4));
    expect(stops()).toEqual([4]);
    await user.click(screen.getByRole("button", { name: "後" }));
    await user.tab({ shift: true });
    expect(at()[0]).toBe(4);
  });

  it("says how at the bottom while the keyboard is used, and a refusal in its place", async () => {
    const { user, again } = show();
    const help = () => screen.getByText(HELP);
    expect(help()).not.toBeVisible();
    await user.click(screen.getByRole("button", { name: "前" }));
    await user.tab();
    expect(help()).toBeVisible();
    expect(screen.getByTestId("dialogue-selection-tray")).toContainElement(help());
    again({ rejection: <p role="alert">相交</p> });
    expect(help()).not.toBeVisible();
    expect(screen.getByRole("alert")).toBeVisible();
    again({ rejection: null });
    await user.click(screen.getByRole("button", { name: "後" }));
    expect(help()).not.toBeVisible();
  });

  it("drops a selection of the keyboard for one of the mouse, and a refusal for one of the keyboard", async () => {
    const { user } = show();
    turnText(0).focus();
    await user.keyboard("{Shift>}{ArrowRight}{/Shift}");
    expect(pending()).toBe("第");
    dragSelect(turnText(0), 1, 3);
    expect(pending()).toBe("");
    dragAcross(turnText(0), 1, turnText(1), 2);
    expect(screen.getByRole("alert")).toHaveTextContent(WORDS.crossTurn);
    await user.keyboard("{Shift>}{ArrowRight}{/Shift}{Enter}");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(onSelect).toHaveBeenLastCalledWith({ segment: 0, start: 1, end: 2 });
  });

  it("has no stop, no name and no help when it is only to be read", () => {
    show({ readOnly: true });
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByText(HELP)).toBeNull();
    expect(turnText(0)).not.toHaveAttribute("tabindex");
  });
});
