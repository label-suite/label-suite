/** The completion state's pill (annotation-list-shell 8.3; status-pill.md): a word for each state. */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { CompletionStatusPill } from "./completion-status-pill";

describe("CompletionStatusPill", () => {
  it.each([
    ["submitted", "已送出", "bg-success-bg"],
    ["saved", "已儲存", "bg-warning-bg"],
    ["pending", "待處理", "bg-border"],
  ] as const)("writes %s as %s and colours it without a border", (status, word, background) => {
    render(<CompletionStatusPill status={status} />);

    const pill = screen.getByText(word);
    expect(pill).toHaveClass(background, "rounded-full", "font-bold");
    expect(
      [...pill.classList].some((name) => name === "border" || name.startsWith("border-")),
    ).toBe(false);
  });
});
