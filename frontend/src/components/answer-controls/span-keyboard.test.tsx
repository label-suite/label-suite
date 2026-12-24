/**
 * Selecting with the keyboard (ui-design §不用滑鼠圈選). jsdom has no lines, so
 * one is as long as the text has it; the wrapped ones are walked in e2e.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { EntityControl, type EntityControlProps } from "./entity-control";
import type { LabelledSpan } from "./span-rules";

const HELP = "用方向鍵移動，按住 Shift 選取，按 Enter 完成，按 Esc 取消。";

function Entities({
  text = "\u{1F600}台積電 董事長",
  ...given
}: Partial<EntityControlProps> & { text?: string }) {
  const [entities, setEntities] = useState<LabelledSpan[]>([]);
  return (
    <EntityControl
      items={[{ segment: null, name: null, source: { kind: "text", text } }]}
      labels={[{ name: "ORG", color: null }]}
      entities={entities}
      onChange={setEntities}
      snap="character"
      locale="zh-TW"
      refuseOverlap
      keyboardSelect={HELP}
      {...given}
    />
  );
}

const box = (name = "原始文本") => screen.getByRole("textbox", { name });
const rows = () => screen.queryAllByRole("listitem").map((row) => row.textContent);
/** The text before the cursor. */
const before = () => {
  const cursor = screen.getByTestId("span-cursor");
  const range = document.createRange();
  range.selectNodeContents(box());
  if (cursor.dataset.side === "after") range.setEndAfter(cursor);
  else range.setEndBefore(cursor);
  return range.toString();
};
const pending = () =>
  screen
    .queryAllByTestId("sequence-span-pending")
    .map((span) => span.textContent)
    .join("");

describe("the text with a keyboard", () => {
  it("is one tab stop, a read-only text box that says how, only while it has the focus", async () => {
    // Its line keeps its room: else what is below moves while it is pressed, and the press is lost.
    const says = () => !screen.getByText(HELP).classList.contains("invisible");
    const user = userEvent.setup();
    render(<Entities />);
    expect(box()).toHaveAttribute("aria-readonly", "true");
    expect(says()).toBe(false);
    expect(screen.getByText(HELP)).toBeVisible();
    expect(screen.queryByTestId("span-cursor")).toBeNull();

    await user.tab();
    expect(box()).toHaveFocus();
    expect(says()).toBe(true);
    expect(box()).toHaveAccessibleDescription(HELP);
    expect(before()).toBe("");
    await user.tab();
    expect(says()).toBe(false);
    expect(screen.getByRole("button", { name: "ORG" })).toHaveFocus();
  });

  it("keeps its line's room for a finger, too, once it was shown", async () => {
    // Without a mouse the line has none until then; gone with the focus, it would move the types
    // between the press and the release of the first tap.
    const hasNoRoom = () => screen.getByText(HELP).classList.contains("pointer-coarse:hidden");
    const user = userEvent.setup();
    render(<Entities />);
    expect(hasNoRoom()).toBe(true);

    await user.tab();
    expect(hasNoRoom()).toBe(false);
    await user.tab();
    expect(hasNoRoom()).toBe(false);
    expect(screen.getByText(HELP)).toHaveClass("invisible");
  });

  it("selects with Shift and the arrows, takes it on Enter and keeps the focus", async () => {
    const user = userEvent.setup();
    render(<Entities />);
    await user.tab();
    await user.keyboard("{ArrowRight}");
    // Over an emoji of two string units in one step.
    expect(before()).toBe("\u{1F600}");
    await user.keyboard("{Shift>}{ArrowRight}{ArrowRight}{ArrowRight}{/Shift}");
    expect(pending()).toBe("台積電");
    expect(rows()).toEqual([]);
    await user.keyboard("{Enter}");

    expect(box()).toHaveFocus();
    expect(pending()).toBe("台積電");
    await user.tab();
    await user.keyboard("{Enter}");
    expect(rows()).toEqual(["ORG台積電(1, 4)刪除"]);
  });

  it("goes to the ends of the line with Home and End, and selects with Shift", async () => {
    const user = userEvent.setup();
    render(<Entities text={"第一行\n第二行字"} />);
    await user.tab();
    await user.keyboard("{End}");
    expect(before()).toBe("第一行");
    await user.keyboard("{ArrowDown}");
    await user.keyboard("{Home}");
    expect(before()).toBe("第一行\n");
    await user.keyboard("{Shift>}{End}{/Shift}");
    expect(pending()).toBe("第二行字");
    await user.keyboard("{ArrowLeft}");
    expect(pending()).toBe("");
    expect(before()).toBe("第一行\n");
    await user.keyboard("{ArrowUp}{ArrowUp}{ArrowLeft}");
    expect(before()).toBe("");
  });

  it("鍵盤的取消與換筆: Esc drops it, Enter does nothing without one, Alt is the page's", async () => {
    const user = userEvent.setup();
    const pressed = vi.fn();
    render(
      <div
        onKeyDown={(event) => {
          pressed(event.key, event.altKey, event.defaultPrevented);
        }}
      >
        <Entities />
      </div>,
    );
    await user.click(screen.getByRole("button", { name: "ORG" }));
    box().focus();
    await user.keyboard("{Shift>}{ArrowRight}{/Shift}");
    expect(pending()).toBe("\u{1F600}");
    await user.keyboard("{Escape}");
    expect(pending()).toBe("");
    await user.keyboard("{Enter}");
    expect(rows()).toEqual([]);

    fireEvent.keyDown(box(), { key: "ArrowRight", altKey: true });
    expect(pressed).toHaveBeenLastCalledWith("ArrowRight", true, false);
    expect(before()).toBe("\u{1F600}");
  });

  it("stays inside its own text of a pair, each named with its small title", async () => {
    const user = userEvent.setup();
    render(
      <Entities
        items={[
          { segment: 0, name: "前提", source: { kind: "text", text: "有人" } },
          { segment: 1, name: "假設", source: { kind: "text", text: "喝咖啡" } },
        ]}
      />,
    );
    await user.click(screen.getByRole("button", { name: "ORG" }));
    box("原始文本 假設").focus();
    await user.keyboard("{Shift>}{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}{/Shift}{Enter}");

    expect(rows()).toEqual(["ORG喝咖啡假設(0, 3)刪除"]);
    expect(box("原始文本 前提")).toBeInTheDocument();
  });

  it("without keyboardSelect the text is no tab stop and no text box", () => {
    render(<Entities keyboardSelect={undefined} />);

    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByTestId("sequence-source-text")).not.toHaveAttribute("tabindex");
  });
});
