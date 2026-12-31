/** A text of any length that does not hold up the page (leader-rulings system-design §花多少). */
import { act, render, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { LongText } from "./long-text";
import { PIECE, piecesOf } from "./long-text-pieces";

const lines = (length: number, end = "\n") =>
  `${"一行回答，".repeat(9)}${end}`.repeat(Math.ceil(length / 46));

describe("piecesOf", () => {
  it.each([
    ["LF", lines(PIECE * 5)],
    ["CR LF", lines(PIECE * 5, "\r\n")],
    ["empty lines", "\n\n一段\n\n\n".repeat(PIECE)],
    ["spaces before a break", lines(PIECE * 5, "  \n  ")],
    ["no break at the end", `${lines(PIECE * 5)}完`],
  ])("cuts only after a break of the text, and together they are the text: %s", (_name, text) => {
    const pieces = piecesOf(text);

    expect(pieces.length).toBeGreaterThan(4);
    expect(pieces.join("") === text).toBe(true);
    expect(pieces.slice(0, -1).every((piece) => piece.endsWith("\n"))).toBe(true);
    // CR LF is one break.
    expect(pieces.some((piece) => piece.startsWith("\n") && text.includes("\r\n"))).toBe(false);
    expect(Math.max(...pieces.map(({ length }) => length))).toBeLessThanOrEqual(PIECE);
    expect(pieces).not.toContain("");
  });

  it.each([
    ["words", "word ".repeat(PIECE)],
    ["combining accents", "é".repeat(PIECE)],
    ["pairs of code units", "👍🏽".repeat(PIECE)],
    ["a CR alone, which is no break", "一段\r".repeat(PIECE)],
    ["a break at the very end alone", `${"字".repeat(PIECE * 3)}\n`],
  ])("is not cut where it has no break, however long: %s", (_name, text) => {
    expect(piecesOf(text)).toEqual([text]);
  });

  it("goes on to the next break where a stretch has none", () => {
    const stretch = `${"字".repeat(PIECE * 3)}\n`;

    expect(piecesOf(`一\n${stretch}二\n${lines(PIECE)}`).slice(0, 2)).toEqual(["一\n", stretch]);
  });
});

describe("LongText", () => {
  /** The blocks whose layout still waits. */
  const waiting = (container: HTMLElement) =>
    [...container.querySelectorAll("span")].filter((block) =>
      block.classList.contains("[content-visibility:auto]"),
    ).length;
  const text = lines(PIECE * 20);

  it("a usual text is itself and nothing around it", () => {
    const { container } = render(<LongText text={"第一行\n第二行"} />);

    expect(container.innerHTML).toBe("第一行\n第二行");
  });

  it("a long one is all there at once, and laid out a few blocks at a time until none is left", async () => {
    const { container } = render(<LongText text={text} />);
    const blocks = container.querySelectorAll("span.block");

    expect(container.textContent === text).toBe(true);
    // It begins on the line it stands on, and after its end there is no edge of a block to copy.
    expect(blocks).toHaveLength(piecesOf(text).length - 2);
    expect(container.firstChild?.nodeType).toBe(Node.TEXT_NODE);
    expect(container.lastChild?.nodeType).toBe(Node.TEXT_NODE);
    expect(waiting(container)).toBeGreaterThan(blocks.length / 2);
    // What is not laid out is not read aloud, so in the end nothing may wait.
    await waitFor(() => {
      expect(waiting(container)).toBe(0);
    });
    expect(container.textContent === text).toBe(true);
    expect([...container.querySelectorAll("span.block")]).toEqual([...blocks]);
  });

  it("another text in the middle of it begins anew and ends whole", async () => {
    const { container, rerender } = render(<LongText text={text} />);
    const all = waiting(container);
    await waitFor(() => {
      expect(waiting(container)).toBeLessThan(all);
    });
    const other = `另一份\n${text}`;
    rerender(<LongText text={other} />);

    expect(container.textContent === other).toBe(true);
    expect(waiting(container)).toBeGreaterThanOrEqual(all);
    await waitFor(() => {
      expect(waiting(container)).toBe(0);
    });
  });

  it("gone in the middle of it, it asks for no more frames", async () => {
    const ask = vi.spyOn(window, "requestAnimationFrame");
    const { container, unmount } = render(<LongText text={text} />);
    const all = waiting(container);
    await waitFor(() => {
      expect(waiting(container)).toBeLessThan(all);
    });
    unmount();
    const asked = ask.mock.calls.length;
    await act(() => new Promise((done) => setTimeout(done, 60)));

    expect(ask).toHaveBeenCalledTimes(asked);
    ask.mockRestore();
  });
});
