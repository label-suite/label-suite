/**
 * A dialogue, one turn a row (dialogue-answering ui-design §和新增任務共用什麼).
 * Without a look it is what the New Task page always drew, class by class.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DialogueThread, type ThreadTurn } from "./dialogue-thread";

const TURNS: readonly ThreadTurn[] = [
  { number: "u1", speaker: "A", text: "你好\n嗎", indented: false },
  { number: "u2", speaker: null, text: "嗨…", indented: true },
];

describe("DialogueThread as the New Task page draws it", () => {
  it("is an ordered list with a frame of its own", () => {
    render(<DialogueThread turns={TURNS} />);
    const list = screen.getByRole("list");
    expect(list.tagName).toBe("OL");
    expect(list).toHaveAttribute("data-testid", "dialogue-thread-preview");
    expect(list.className).toBe(
      "flex flex-col gap-(--space-xs) rounded-(--radius-md) border border-border bg-card px-4 py-3.5 text-(length:--text-caption)",
    );
  });

  it("puts the number, the speaker and the text on one line, and moves only an indented turn", () => {
    render(<DialogueThread turns={TURNS} />);
    const rows = screen.getAllByRole("listitem");
    expect(rows.map((row) => row.className)).toEqual([
      "flex gap-(--space-sm)",
      "flex gap-(--space-sm) pl-(--space-lg)",
    ]);
    expect(rows.map((row) => row.getAttribute("data-root"))).toEqual(["true", "false"]);
    const parts = (row: HTMLElement | undefined) =>
      [...(row?.children ?? [])].map((part) => [
        part.tagName,
        part.getAttribute("data-testid"),
        part.className,
        part.textContent,
      ]);
    const number = "shrink-0 text-muted-foreground";
    const text = "min-w-0 break-words whitespace-pre-wrap text-foreground";
    expect(parts(rows[0])).toEqual([
      ["SPAN", "dialogue-utt-id", number, "u1"],
      ["SPAN", "dialogue-speaker", "shrink-0 font-semibold text-foreground", "A"],
      ["SPAN", "dialogue-text", text, "你好\n嗎"],
    ]);
    expect(parts(rows[1])).toEqual([
      ["SPAN", "dialogue-utt-id", number, "u2"],
      ["SPAN", "dialogue-text", text, "嗨…"],
    ]);
  });

  it("draws the page's own last line about the turns it left out, and none without it", () => {
    const { rerender } = render(<DialogueThread turns={TURNS} more="…還有 30 則" />);
    const last = screen.getAllByRole("listitem").at(-1);
    expect(last).toHaveTextContent(/^…還有 30 則$/);
    expect(last?.className).toBe("text-muted-foreground");
    expect(last).not.toHaveAttribute("data-testid");
    rerender(<DialogueThread turns={TURNS} />);
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });
});
