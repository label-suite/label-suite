/**
 * How large a record is in the file's own writing (spec 03-02 §上傳資料集 第 8、9
 * 條; reading_rules.py MAX_RECORD_BYTES): measured in the text, since a parsed
 * record no longer has its spaces and escapes.
 */
import { describe, expect, it } from "vitest";

import { firstRecordOver } from "./record-sizes";

describe("firstRecordOver", () => {
  it("counts the record's bytes as written, spaces and multi-byte characters included", () => {
    const record = '{ "a" : "中文" }';
    const bytes = new TextEncoder().encode(record).length;
    const text = `[ {}, ${record}\n]`;

    expect(firstRecordOver(text, [], bytes)).toBeNull();
    expect(firstRecordOver(text, [], bytes - 1)).toBe(2);
  });

  it("counts the position over every item, and measures only the objects", () => {
    const long = `"${"x".repeat(50)}"`;

    expect(firstRecordOver(`[5, ${long}, [${long}], {"a":${long}}]`, [], 20)).toBe(4);
  });

  it("finds the list inside the document, past brackets and quotes in strings", () => {
    const text = JSON.stringify({
      note: 'a "quoted" ] } \\',
      skipped: [{ a: "x".repeat(50) }],
      data: { items: [{ a: 1 }, { a: "x".repeat(50) }] },
    });

    expect(firstRecordOver(text, ["data", "items"], 40)).toBe(2);
    expect(firstRecordOver(text, ["data", "items"], 100)).toBeNull();
    expect(firstRecordOver(text, ["data", "gone"], 40)).toBeNull();
  });

  it("reads an escaped key and a wrapper array", () => {
    expect(firstRecordOver('[{"\\u0061": [{"b": "xxxxxxxxxx"}]}]', [0, "a"], 10)).toBe(1);
  });

  it("reads one record per line, without counting blank lines", () => {
    const text = `{"a":1}\n\n  {"a":"${"x".repeat(50)}"}  \r\n{"a":2}`;

    expect(firstRecordOver(text, [], 40)).toBe(2);
    expect(
      firstRecordOver(`{"rows":[{"a":1}]}\n{"rows":[{"a":"${"x".repeat(50)}"}]}`, [1, "rows"], 40),
    ).toBe(1);
  });
});
