/** A text of any length that does not hold up the page (leader-rulings system-design §花多少). */
import { render, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { LongText } from "./long-text";
import { PIECE, piecesOf } from "./long-text-pieces";

const line = "一行回答，";
const lines = (length: number) => `${line.repeat(9)}\n`.repeat(Math.ceil(length / 46));

describe("piecesOf", () => {
  it.each([
    ["with line breaks", lines(PIECE * 3.5)],
    ["with nothing but words", line.repeat(PIECE)],
    ["with nothing to cut at", "字".repeat(PIECE * 2 + 5)],
    ["with pairs of code units at every place", `a${"😀".repeat(PIECE * 2)}`],
    ["empty", ""],
  ])("holds all of it, in pieces that are not too long: %s", (_name, text) => {
    const pieces = piecesOf(text);

    expect(pieces.join("") === text).toBe(true);
    expect(Math.max(...pieces.map(({ length }) => length))).toBeLessThanOrEqual(PIECE);
    // No piece has half of a character.
    expect(pieces.some((piece) => /\p{Surrogate}/u.test(piece))).toBe(false);
  });

  it("cuts where a line ends, else after a mark or a space, so that no word is torn", () => {
    expect(
      piecesOf(lines(PIECE * 3))
        .slice(0, -1)
        .every((piece) => piece.endsWith("\n")),
    ).toBe(true);
    expect(
      piecesOf("word ".repeat(PIECE))
        .slice(0, -1)
        .every((piece) => piece.endsWith(" ")),
    ).toBe(true);
    expect(
      piecesOf(line.repeat(PIECE))
        .slice(0, -1)
        .every((piece) => piece.endsWith("，")),
    ).toBe(true);
  });
});

describe("LongText", () => {
  it("a usual text is itself and nothing around it", () => {
    const { container } = render(<LongText text={"第一行\n第二行"} />);

    expect(container.innerHTML).toBe("第一行\n第二行");
  });

  /** The blocks whose layout still waits. */
  const waiting = (container: HTMLElement) =>
    [...container.querySelectorAll("span")].filter((block) =>
      block.classList.contains("[content-visibility:auto]"),
    ).length;

  it("a long one is all there at once, and laid out a few blocks at a time until none is left", async () => {
    const text = lines(PIECE * 9);
    const { container, rerender } = render(<LongText text={text} />);
    const blocks = piecesOf(text).length - 1;

    expect(container.textContent === text).toBe(true);
    expect(container.firstChild?.nodeType).toBe(Node.TEXT_NODE);
    expect(container.querySelectorAll("span.block")).toHaveLength(blocks);
    expect(waiting(container)).toBeGreaterThan(blocks / 2);
    // What is not laid out is not read aloud, so in the end nothing may wait.
    await waitFor(() => {
      expect(waiting(container)).toBe(0);
    });
    expect(container.textContent === text).toBe(true);

    // Another text begins anew.
    rerender(<LongText text={`另一份${text}`} />);
    expect(waiting(container)).toBeGreaterThan(blocks / 2);
  });

  it("stops when it goes", () => {
    const cancel = vi.spyOn(window, "cancelAnimationFrame");
    const { unmount } = render(<LongText text={lines(PIECE * 9)} />);
    unmount();

    expect(cancel).toHaveBeenCalled();
    cancel.mockRestore();
  });
});
