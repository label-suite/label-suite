/** The state of a review unit in words (review-unit-list 「狀態用文字寫清楚，篩選只用三個原名」). */
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { changeInterfaceLanguage } from "@/lib/i18n";

import { ReviewStatePill } from "./review-state-pill";

afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

/** Draws the pill and gives it. */
function pill(state: "pending" | "disputed" | "finalized"): HTMLElement {
  render(<ReviewStatePill state={state} />);
  return screen.getByTestId("list-review-state");
}

describe("ReviewStatePill", () => {
  it.each([
    ["zh-TW", "finalized", ["已定稿 ·", "已鎖定"], "bg-success-bg"],
    ["zh-TW", "disputed", ["爭議中 ·", "未定稿"], "bg-warning-bg"],
    ["en", "finalized", ["Finalized ·", "locked"], "bg-success-bg"],
    ["en", "disputed", ["Disputed ·", "not finalized"], "bg-warning-bg"],
  ] as const)(
    "[04-01-S146] 終態用文字標示: in %s %s is one text that breaks only behind the dot",
    async (language, state, parts, ground) => {
      await changeInterfaceLanguage(language);
      const element = pill(state);

      expect(element).toHaveTextContent(new RegExp(`^${parts.join(" ")}$`));
      expect(element).toHaveClass(ground);
      expect(element).toHaveAttribute("data-state", state);
      // The pill is a flex box: only one child of its own can break into lines.
      expect(element.children).toHaveLength(1);
      const pieces = [...(element.firstElementChild?.children ?? [])];
      expect(pieces.map((piece) => piece.textContent)).toEqual(parts);
      for (const piece of pieces) expect(piece).toHaveClass("whitespace-nowrap");
    },
  );

  it.each([
    ["zh-TW", "待審"],
    ["en", "Pending review"],
  ] as const)("[04-01-S148] 待審不附註記 (%s)", async (language, word) => {
    await changeInterfaceLanguage(language);
    const element = pill("pending");

    expect(element).toHaveTextContent(new RegExp(`^${word}$`));
    expect(element).toHaveClass("bg-border");
    // Two English words are wider than the column: they may stand on two lines.
    expect(element.querySelector(".whitespace-nowrap")).toBeNull();
  });
});
