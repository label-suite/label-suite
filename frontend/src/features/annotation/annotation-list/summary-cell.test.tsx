/**
 * The text summary of one row (annotator-list-view ui-design §文本摘要; spec
 * 04-01 §文本摘要的截斷與展開 第 39–42 條). jsdom has no layout, so the heights are
 * made up here; the real ones are checked in the browser (task 6.3).
 */
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { changeInterfaceLanguage } from "@/lib/i18n";

import { SummaryCell } from "./summary-cell";

const LINE = 20;
/** How many characters fit on a line now; a case changes it to make the column wider. */
let lineLength = 10;
let resized: (() => void)[] = [];

/** The lines the text of `element` takes. */
function linesOf(element: Element): number {
  return Math.ceil(element.textContent.length / lineLength);
}

beforeEach(() => {
  lineLength = 10;
  resized = [];
  vi.spyOn(Element.prototype, "scrollHeight", "get").mockImplementation(function (this: Element) {
    return linesOf(this) * LINE;
  });
  vi.spyOn(Element.prototype, "clientHeight", "get").mockImplementation(function (this: Element) {
    const lines = linesOf(this);
    return (this.classList.contains("line-clamp-3") ? Math.min(3, lines) : lines) * LINE;
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        resized.push(callback);
      }
      observe(): void {}
      disconnect(): void {}
    },
  );
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await changeInterfaceLanguage("zh-TW");
});

/** The column now fits `characters` on a line. */
function widen(characters: number): void {
  act(() => {
    lineLength = characters;
    for (const callback of resized) callback();
  });
}

const LONG = "很".repeat(45);
const SHORT = "湯頭很濃";

describe("SummaryCell", () => {
  it("shows three lines and 「展開全文」 only when the text really takes more", () => {
    render(
      <>
        <SummaryCell id="absa-1" text={LONG} />
        <SummaryCell id="absa-2" text={"剛".repeat(30)} />
        <SummaryCell id="absa-3" text={SHORT} />
      </>,
    );

    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(1);
    expect(buttons[0]).toHaveAccessibleName("展開全文：absa-1");
    expect(buttons[0]).toHaveTextContent(/^展開全文$/);
    expect(buttons[0]).toHaveAttribute("aria-expanded", "false");
    // The whole text is there for a screen reader, cut only for the eye.
    expect(screen.getByText(LONG)).toHaveClass("line-clamp-3");
  });

  it("expands and collapses with the mouse, Enter and Space, and keeps the focus on the button", async () => {
    const user = userEvent.setup();
    render(<SummaryCell id="absa-1" text={LONG} />);

    await user.click(screen.getByRole("button", { name: "展開全文：absa-1" }));
    const button = screen.getByRole("button", { name: "收合：absa-1" });
    expect(button).toHaveTextContent(/^收合$/);
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(button).toHaveFocus();
    expect(screen.getByText(LONG)).not.toHaveClass("line-clamp-3");

    await user.keyboard("{Enter}");
    expect(button).toHaveAccessibleName("展開全文：absa-1");
    expect(screen.getByText(LONG)).toHaveClass("line-clamp-3");
    await user.keyboard(" ");
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(button).toHaveFocus();
  });

  it("brings the row back into view after collapsing, and does not scroll when expanding", async () => {
    const user = userEvent.setup();
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
    render(<SummaryCell id="absa-1" text={LONG} />);

    await user.click(screen.getByRole("button"));
    expect(scroll).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button"));
    expect(scroll.mock.calls).toEqual([[{ block: "nearest" }]]);
  });

  it("measures again when the column or the text changes, expanded or not", async () => {
    const user = userEvent.setup();
    const view = render(<SummaryCell id="absa-1" text={LONG} />);
    widen(20);
    expect(screen.queryByRole("button")).toBeNull();
    widen(10);
    await user.click(screen.getByRole("button", { name: "展開全文：absa-1" }));
    widen(20);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText(LONG)).not.toHaveClass("line-clamp-3");
    widen(10);
    expect(screen.getByRole("button", { name: "收合：absa-1" })).toBeVisible();

    view.rerender(<SummaryCell id="absa-1" text={SHORT} />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("draws the text as plain text", () => {
    const text = "<img src=x onerror=alert(1)> <b>粗</b>\n第二行";
    const { container } = render(<SummaryCell id="1" text={text} />);
    expect(container.querySelector("img, b, br")).toBeNull();
    expect(screen.getByTestId("summary-text").textContent).toBe(text);
  });

  it("換條件後展開的列: the open text follows its item, not the row's place, and closes when it leaves", async () => {
    const user = userEvent.setup();
    const rows = (ids: string[]) => ids.map((id) => <SummaryCell key={id} id={id} text={LONG} />);
    const view = render(<>{rows(["甲", "乙", "丙"])}</>);
    await user.click(screen.getByRole("button", { name: "展開全文：甲" }));
    await user.click(screen.getByRole("button", { name: "展開全文：乙" }));

    view.rerender(<>{rows(["丙", "甲"])}</>);
    expect(screen.getAllByRole("button").map((each) => each.getAttribute("aria-label"))).toEqual([
      "展開全文：丙",
      "收合：甲",
    ]);
    view.rerender(<>{rows(["甲", "乙", "丙"])}</>);
    expect(screen.getAllByRole("button").map((each) => each.getAttribute("aria-label"))).toEqual([
      "收合：甲",
      "展開全文：乙",
      "展開全文：丙",
    ]);
  });

  it("is at least 200px wide unless the table says otherwise", () => {
    render(
      <>
        <SummaryCell id="1" text="甲" />
        <SummaryCell id="2" text="乙" minWidthClassName="min-w-40" />
      </>,
    );
    expect(screen.getByText("甲").parentElement).toHaveClass("min-w-50");
    expect(screen.getByText("乙").parentElement).toHaveClass("min-w-40");
    expect(screen.getByText("乙").parentElement).not.toHaveClass("min-w-50");
  });

  it("names the button in English", async () => {
    await changeInterfaceLanguage("en");
    const user = userEvent.setup();
    render(<SummaryCell id="absa-1" text={LONG} />);
    const button = screen.getByRole("button", { name: "Show full text: absa-1" });
    expect(button).toHaveTextContent(/^Show full text$/);
    await user.click(button);
    expect(button).toHaveAccessibleName("Collapse: absa-1");
    expect(button).toHaveTextContent(/^Collapse$/);
  });
});
