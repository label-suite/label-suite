/**
 * The bounded views the Worker builds of a file's first records: every
 * string is capped, so an enormous record costs the page a few kilobytes.
 */
import { describe, expect, it } from "vitest";

import {
  CELL_RAW_MAX,
  CELL_TEXT_MAX,
  TITLE_TEXT_MAX,
  TURN_KEYS_MAX,
  capText,
  shapeRow,
  tableRow,
  titleRow,
} from "./record-views";

const HUGE = "字".repeat(1_000_000);

describe("capText", () => {
  it("keeps short text and cuts long text with an ellipsis, never inside a surrogate pair", () => {
    expect(capText("abc", 3)).toBe("abc");
    expect(capText("abcd", 3)).toBe("abc…");
    expect(capText("a😀b", 2)).toBe("a…");
  });
});

describe("tableRow", () => {
  it("caps a huge cell's display and hover, and says the hover was cut", () => {
    const [[column, cell] = ["", null]] = tableRow({ text: HUGE });

    expect(column).toBe("text");
    expect(cell?.summary).toEqual({ kind: "text", text: `${HUGE.slice(0, CELL_TEXT_MAX)}…` });
    expect(cell?.raw).toHaveLength(CELL_RAW_MAX);
    expect(cell?.truncated).toBe(true);
  });

  it("summarizes arrays by length and objects by their first keys, with raw JSON for the hover", () => {
    const row = new Map(tableRow({ list: [1, 2], obj: { a: 1, b: 2, c: 3, d: 4 }, none: null }));

    expect(row.get("list")).toEqual({
      summary: { kind: "array", length: 2 },
      raw: "[1,2]",
      truncated: false,
    });
    expect(row.get("obj")?.summary).toEqual({ kind: "text", text: "{a, b, c, …}" });
    expect(row.get("none")).toEqual({
      summary: { kind: "text", text: "" },
      raw: "null",
      truncated: false,
    });
  });
});

describe("titleRow", () => {
  it("gives the chosen-field title cut at 40 characters, and caps auto's text and the id", () => {
    const row = titleRow({ id: HUGE, text: HUGE, blank: " " });
    const cells = new Map(row.cells);

    expect(cells.get("text")?.chosen).toEqual({ kind: "text", text: `${"字".repeat(40)}…` });
    expect(cells.get("text")?.text).toHaveLength(TITLE_TEXT_MAX + 1);
    expect(cells.get("blank")).toEqual({ chosen: { kind: "blank" }, text: "", turns: [] });
    expect(row.id).toHaveLength(TITLE_TEXT_MAX + 1);
  });

  it("titles an object array by its first item's text and joins each sub-field over the turns", () => {
    const row = titleRow({
      turns: [
        { text: "hi", who: "a" },
        { text: "there", who: "b" },
      ],
    });
    const cell = new Map(row.cells).get("turns");

    expect(cell?.chosen).toEqual({ kind: "text", text: "hi" });
    expect(cell?.turns).toEqual([
      ["text", "hi there"],
      ["who", "a b"],
    ]);
    expect(row.id).toBeNull();
  });
});

describe("shapeRow", () => {
  it("describes only the structure of a column's turns, at most TURN_KEYS_MAX sub-fields", () => {
    const wide = Object.fromEntries(
      Array.from({ length: TURN_KEYS_MAX + 10 }, (_, index) => [`k${String(index)}`, "v"]),
    );
    const row = new Map(
      shapeRow({
        turns: [
          { text: "hi", n: 1, reply: null },
          { text: HUGE, n: "2" },
        ],
        wide: [wide],
        plain: "x",
        gone: null,
      }),
    );

    expect(row.get("turns")).toEqual({
      keys: [
        ["text", { text: true, turnId: true, scalar: true, filled: true }],
        ["n", { text: false, turnId: true, scalar: true, filled: true }],
        ["reply", { text: false, turnId: false, scalar: true, filled: false }],
      ],
    });
    expect(row.get("wide")?.keys).toHaveLength(TURN_KEYS_MAX);
    expect(row.get("plain")).toBeNull();
    expect(row.has("gone")).toBe(false);
    expect(JSON.stringify([...row])).not.toContain("字");
  });
});
