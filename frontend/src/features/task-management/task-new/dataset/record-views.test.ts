/**
 * The bounded views the Worker builds of a file's first records: every
 * string is capped, so an enormous record costs the page a few kilobytes.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  CELL_RAW_MAX,
  CELL_TEXT_MAX,
  KEY_NAME_MAX,
  TITLE_TEXT_MAX,
  PREVIEW_TEXT_MAX,
  PREVIEW_TURNS_MAX,
  PREVIEW_TURN_TEXT_MAX,
  TURN_KEYS_MAX,
  capText,
  firstRecordView,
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
    expect(cells.get("blank")).toEqual({
      chosen: { kind: "blank" },
      text: "",
      size: null,
      turns: [],
    });
    expect(row.id).toHaveLength(TITLE_TEXT_MAX + 1);
  });

  it("titles an object array by its first item's text and tells what the first turn has", () => {
    const row = titleRow({
      turns: [{ text: "hi", who: "a" }, { text: "there" }],
    });
    const cell = new Map(row.cells).get("turns");

    expect(cell?.chosen).toEqual({ kind: "text", text: "hi" });
    expect(cell?.size).toEqual({ kind: "turns", count: 2 });
    expect(cell?.turns).toEqual([
      ["text", { first: "hi", always: true }],
      ["who", { first: "a", always: false }],
    ]);
    expect(row.id).toBeNull();
  });
});

describe("titleRow without a text", () => {
  it("gives a number or a boolean as text, and the size of a list or an object", () => {
    const row = titleRow({
      score: 0,
      flag: false,
      none: null,
      list: ["a", "b"],
      mixed: ["a", { b: 1 }],
      parts: { a: 1, b: null },
      emptyList: [],
      emptyObject: {},
    });
    expect(row.cells.map(([column, cell]) => [column, cell.text, cell.size])).toEqual([
      ["score", "0", null],
      ["flag", "false", null],
      ["none", "", null],
      ["list", "", { kind: "items", count: 2 }],
      ["mixed", "", { kind: "turns", count: 2 }],
      ["parts", "", { kind: "fields", count: 2 }],
      ["emptyList", "", null],
      ["emptyObject", "", null],
    ]);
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

describe("a sub-field named like something every object has", () => {
  it("reads only what a turn itself holds, never the object's built-in", () => {
    const turns: unknown[] = [{ text: "hi", constructor: "x", toString: "y" }, { text: "yo" }];

    const shape = new Map(new Map(shapeRow({ turns })).get("turns")?.keys);
    const first = new Map(new Map(titleRow({ turns }).cells).get("turns")?.turns);

    // Only the first turn has them, so they are not a text of every turn, but may be empty.
    const absentOnce = { text: false, turnId: false, scalar: true, filled: true };
    expect(shape.get("constructor")).toEqual(absentOnce);
    expect(shape.get("toString")).toEqual(absentOnce);
    expect(shape.get("text")).toEqual({ text: true, turnId: true, scalar: true, filled: true });
    expect(first.get("constructor")).toEqual({ first: "x", always: false });
  });

  it("does not take the built-in for a value that is filled", () => {
    const shape = new Map(
      new Map(shapeRow({ turns: [{ valueOf: null }, { text: "yo" }] })).get("turns")?.keys,
    );

    expect(shape.get("valueOf")).toEqual({
      text: false,
      turnId: false,
      scalar: true,
      filled: false,
    });
  });
});

describe("firstRecordView (the step-two preview's first record, design D4)", () => {
  it("keeps 500 characters of an 800-character string, with its length and truncated", () => {
    const view = firstRecordView({ text: "a".repeat(800) }, ["text"]);

    expect(view.cells).toEqual([
      { kind: "text", text: "a".repeat(PREVIEW_TEXT_MAX), length: 800, truncated: true },
    ]);
  });

  it("keeps a short string whole", () => {
    expect(firstRecordView({ text: "short" }, ["text"]).cells).toEqual([
      { kind: "text", text: "short", length: 5, truncated: false },
    ]);
  });

  it("counts the length in characters over the whole text, before the cut", () => {
    const [short, long] = firstRecordView(
      { short: "\u{1F44D}\u{1F3FD}今天天氣很好", long: "\u{1F600}".repeat(600) },
      ["short", "long"],
    ).cells;

    expect(short).toMatchObject({ length: 8, truncated: false });
    expect(long).toEqual({
      kind: "text",
      text: "\u{1F600}".repeat(PREVIEW_TEXT_MAX / 2),
      length: 600,
      truncated: true,
    });
  });

  it("gives objects, numbers and booleans as raw JSON, the first 500 characters of the indented text", () => {
    const meta = { source: "x".repeat(600), lang: "zh" };
    const json = JSON.stringify(meta, null, 2);

    const view = firstRecordView({ meta, score: 4.5, flag: true }, ["meta", "score", "flag"]);

    expect(view.cells).toEqual([
      {
        kind: "raw",
        json: json.slice(0, PREVIEW_TEXT_MAX),
        // Cut: at least the characters read, never the whole JSON's length (design D4).
        length: PREVIEW_TEXT_MAX + 1,
        truncated: true,
        turns: null,
      },
      { kind: "raw", json: "4.5", length: 3, truncated: false, turns: null },
      { kind: "raw", json: "true", length: 4, truncated: false, turns: null },
    ]);
  });

  it("adds the turns of an object array, keeping only string, number and null sub-fields", () => {
    const turns = [
      { utt_id: 1, speaker: "A", text: "hi", reply_to: null, meta: { x: 1 }, ok: true },
      { utt_id: 2, speaker: "B", text: "yo", reply_to: 1 },
    ];

    const [cell] = firstRecordView({ turns }, ["turns"]).cells;

    expect(cell?.kind).toBe("raw");
    if (cell?.kind !== "raw") return;
    expect(cell.json).toBe(JSON.stringify(turns, null, 2).slice(0, PREVIEW_TEXT_MAX));
    expect(cell.turns).toEqual({
      count: 2,
      turns: [
        [
          ["utt_id", "1"],
          ["speaker", "A"],
          ["text", "hi"],
          ["reply_to", null],
        ],
        [
          ["utt_id", "2"],
          ["speaker", "B"],
          ["text", "yo"],
          ["reply_to", "1"],
        ],
      ],
      truncated: false,
    });
  });

  it("marks the turns cut when a turn is not an object, a key is too long or there are too many keys", () => {
    const longKey = "k".repeat(KEY_NAME_MAX + 1);
    const manyKeys = Object.fromEntries(
      Array.from({ length: TURN_KEYS_MAX + 5 }, (_, i) => [`f${String(i)}`, "v"]),
    );

    for (const turns of [
      [{ text: "a" }, "not a turn"],
      [{ text: "a", [longKey]: "x" }],
      [manyKeys],
    ]) {
      const [cell] = firstRecordView({ turns }, ["turns"]).cells;
      expect(cell?.kind === "raw" ? cell.turns?.truncated : null).toBe(true);
    }
    const [wide] = firstRecordView({ turns: [manyKeys] }, ["turns"]).cells;
    expect(wide?.kind === "raw" ? wide.turns?.turns[0] : null).toHaveLength(TURN_KEYS_MAX);
  });

  it("counts every turn of an 80-turn dialogue but keeps the first 50", () => {
    const turns = Array.from({ length: 80 }, (_, i) => ({ text: `t${String(i)}` }));

    const [cell] = firstRecordView({ turns }, ["turns"]).cells;

    expect(cell?.kind === "raw" ? cell.turns?.count : null).toBe(80);
    expect(cell?.kind === "raw" ? cell.turns?.turns : null).toHaveLength(PREVIEW_TURNS_MAX);
  });

  it("cuts a long turn text and says so", () => {
    const [cell] = firstRecordView({ turns: [{ text: "b".repeat(900) }] }, ["turns"]).cells;

    expect(cell?.kind === "raw" ? cell.turns : null).toEqual({
      count: 1,
      turns: [[["text", "b".repeat(PREVIEW_TURN_TEXT_MAX)]]],
      truncated: true,
    });
  });

  it("is empty for a missing key or null, in the columns' order", () => {
    expect(firstRecordView({ b: null, c: "" }, ["a", "b", "c"]).cells).toEqual([
      { kind: "empty" },
      { kind: "empty" },
      { kind: "text", text: "", length: 0, truncated: false },
    ]);
  });

  it("gives an array that is not of objects as raw JSON without turns", () => {
    expect(firstRecordView({ tags: ["a", "b"] }, ["tags"]).cells).toEqual([
      {
        kind: "raw",
        json: JSON.stringify(["a", "b"], null, 2),
        length: JSON.stringify(["a", "b"], null, 2).length,
        truncated: false,
        turns: null,
      },
    ]);
  });

  it("costs a few kilobytes for an enormous first record", () => {
    const view = firstRecordView({ text: HUGE, turns: [{ text: HUGE }] }, ["text", "turns"]);

    expect(JSON.stringify(view).length).toBeLessThan(5_000);
  });
});

describe("firstRecordView: a large non-string value is never serialized whole", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("matches the indented JSON of small values exactly", () => {
    const values: unknown[] = [
      { a: 1, b: [true, false, null], c: { d: 'x\n"y' }, e: [], f: {} },
      [1.5, -0, 1e21, "😀"],
      42,
      false,
    ];
    for (const value of values) {
      const [cell] = firstRecordView({ v: value }, ["v"]).cells;
      expect(cell).toMatchObject({
        kind: "raw",
        json: JSON.stringify(value, null, 2),
        truncated: false,
      });
    }
  });

  it("cuts a large nested value after the first 500 characters without building its whole JSON", () => {
    const huge = Array.from({ length: 200_000 }, (_, i) => ({
      id: i,
      text: "字".repeat(50),
      tags: ["a", "b"],
    }));
    const expected = JSON.stringify(huge.slice(0, 20), null, 2).slice(0, PREVIEW_TEXT_MAX);
    const stringify = vi.spyOn(JSON, "stringify");

    const [cell] = firstRecordView({ v: huge }, ["v"]).cells;

    expect(cell?.kind === "raw" ? cell.json : null).toBe(expected);
    expect(cell).toMatchObject({ kind: "raw", truncated: true });
    // Only short strings are ever handed to JSON.stringify: never the value or a large part of it.
    for (const [argument] of stringify.mock.calls) {
      expect(typeof argument === "string" && argument.length <= PREVIEW_TEXT_MAX + 2).toBe(true);
    }
  });

  it("walks a wide object key by key, stopping without listing every key", () => {
    const wide: Record<string, unknown> = {};
    const shown: string[] = [];
    for (let i = 0; i < 300_000; i += 1) {
      const value = i % 3 === 0 ? undefined : `v${String(i)}`;
      wide[`key_${String(i)}`] = value;
      // The expected text from the first keys inserted, never from the whole object.
      if (value !== undefined && shown.length < 100) shown.push(`  "key_${String(i)}": "${value}"`);
    }
    const expected = `{\n${shown.join(",\n")}`.slice(0, PREVIEW_TEXT_MAX);
    const entries = vi.spyOn(Object, "entries");
    const keys = vi.spyOn(Object, "keys");

    const [cell] = firstRecordView({ v: wide }, ["v"]).cells;
    // Counted before any assertion: the matchers list keys themselves.
    const listed = entries.mock.calls.length + keys.mock.calls.length;
    vi.restoreAllMocks();

    expect(listed).toBe(0);
    expect(cell).toMatchObject({ kind: "raw", json: expected, truncated: true });
  });

  it("keeps JSON.stringify's key order and skips undefined values", () => {
    const value = { b: 1, 2: "two", a: undefined, 1: "one", c: { z: undefined } };
    const [cell] = firstRecordView({ v: value }, ["v"]).cells;

    expect(cell).toMatchObject({
      kind: "raw",
      json: JSON.stringify(value, null, 2),
      truncated: false,
    });
  });

  it("reports at least the characters it read for a cut value", () => {
    const [cell] = firstRecordView({ v: { long: "x".repeat(10_000) } }, ["v"]).cells;

    expect(cell?.kind === "raw" ? cell.length : 0).toBeGreaterThan(PREVIEW_TEXT_MAX);
    expect(cell?.kind === "raw" ? cell.json : "").toBe(
      `{\n  "long": "${"x".repeat(PREVIEW_TEXT_MAX - 13)}`,
    );
  });
});
