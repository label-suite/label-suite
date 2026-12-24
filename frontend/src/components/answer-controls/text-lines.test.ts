/** Where a key takes the cursor, over lines as a browser measures them. */
import { describe, expect, it } from "vitest";

import { type CharacterBox, type Cursor, enterAt, leavesAt, moveCursor } from "./text-lines";

/** Lays `text` out in lines of `width` characters, each 10 wide and 20 high. */
function laidOut(text: string, width: number): (index: number) => CharacterBox | null {
  const boxes: CharacterBox[] = [];
  let line = 0;
  let column = 0;
  for (let index = 0; index < text.length; index += 1) {
    if (column === width) {
      line += 1;
      column = 0;
    }
    const wide = text[index] === "\n" ? 0 : 10;
    boxes.push({
      left: column * 10,
      right: column * 10 + wide,
      top: line * 20,
      bottom: line * 20 + 20,
    });
    column += 1;
    if (text[index] === "\n") {
      line += 1;
      column = 0;
    }
  }
  return (index) => boxes[index] ?? null;
}

const at = (index: number, upstream = false): Cursor => ({ index, upstream, x: null });

describe("moveCursor over the wrapped line 0123 / 4567 / 89", () => {
  const text = "0123456789";
  const box = laidOut(text, 4);
  const move = (cursor: Cursor, ...keys: string[]) =>
    keys.reduce((now, key) => moveCursor(text, box, now, key) ?? now, cursor);

  it("goes up and down by the lines on the screen, in the same column", () => {
    expect(move(at(5), "ArrowDown")).toMatchObject({ index: 9 });
    expect(move(at(5), "ArrowUp")).toMatchObject({ index: 1 });
    expect(move(at(1), "ArrowUp")).toMatchObject({ index: 0 });
    expect(move(at(9), "ArrowDown")).toMatchObject({ index: 10 });
  });

  it("comes back to the column it left over a shorter line", () => {
    expect(move(at(7), "ArrowDown")).toMatchObject({ index: 10 });
    expect(move(at(7), "ArrowDown", "ArrowUp")).toMatchObject({ index: 7 });
  });

  it("End stays on its line though the place is also the next line's start", () => {
    const end = move(at(5), "End");
    expect(end).toMatchObject({ index: 8, upstream: true });
    expect(move(end, "Home")).toMatchObject({ index: 4, upstream: false });
    expect(move(end, "ArrowUp")).toMatchObject({ index: 4, upstream: true });
    expect(move(at(8), "Home")).toMatchObject({ index: 8 });
  });
});

it("passes empty lines and keeps out of the middle of a character", () => {
  const text = "ab\n\n\u{1F600}d";
  const box = laidOut(text, 9);
  const move = (index: number, key: string) => moveCursor(text, box, at(index), key)?.index;

  expect(move(1, "End")).toBe(2);
  expect(move(1, "ArrowDown")).toBe(3);
  expect(move(3, "ArrowDown")).toBe(4);
  expect(move(4, "ArrowRight")).toBe(6);
  expect(move(6, "ArrowLeft")).toBe(4);
  expect(moveCursor(text, box, at(0), "a")).toBeNull();
});

describe("leaving a text for the one above or below", () => {
  const text = "0123456789";
  const box = laidOut(text, 4);

  it("says where it aims at on the first and the last line only", () => {
    expect(leavesAt(text, box, at(2), "ArrowUp")).toBe(20);
    expect(leavesAt(text, box, at(4, true), "ArrowUp")).toBe(40);
    expect(leavesAt(text, box, at(2), "ArrowDown")).toBeNull();
    expect(leavesAt(text, box, at(6), "ArrowUp")).toBeNull();
    expect(leavesAt(text, box, at(9), "ArrowDown")).toBe(10);
    expect(leavesAt(text, box, at(10), "ArrowDown")).toBe(20);
  });

  it("keeps aiming at the column it came from", () => {
    expect(leavesAt(text, box, { ...at(9), x: 40 }, "ArrowDown")).toBe(40);
  });

  it("enters on the first line from above and on the last from below, nearest to that", () => {
    expect(enterAt(text, box, "ArrowDown", 30)).toEqual({ index: 3, upstream: false, x: 30 });
    expect(enterAt(text, box, "ArrowDown", 90)).toEqual({ index: 4, upstream: true, x: 90 });
    expect(enterAt(text, box, "ArrowUp", 10)).toEqual({ index: 9, upstream: false, x: 10 });
    expect(enterAt(text, box, "ArrowUp", 90)).toEqual({ index: 10, upstream: false, x: 90 });
  });
});
