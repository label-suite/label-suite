/**
 * The bounded indented-JSON writer (design D4): what it writes is always a
 * prefix of `JSON.stringify(value, null, 2)`, and it says whether it was cut.
 */
import { describe, expect, it } from "vitest";

import { boundedJson } from "./bounded-json";

function full(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

describe("boundedJson", () => {
  it.each([
    ["nested values", { a: [1, { b: null }], c: "x", d: true }],
    ["an empty array and object", { a: [], b: {} }],
    ["escapes in keys and strings", { 'k"\n': "tab\there" }],
  ])("writes %s exactly when they fit", (_name, value) => {
    expect(boundedJson(value, 500)).toEqual({ text: full(value), truncated: false });
  });

  it("writes null for numbers JSON cannot hold and for undefined array items, as JSON.stringify does", () => {
    const value = [Number.NaN, Number.POSITIVE_INFINITY, undefined, 1];

    expect(boundedJson(value, 500)).toEqual({ text: full(value), truncated: false });
  });

  it("skips inherited keys and undefined values", () => {
    const parent: Record<string, unknown> = { inherited: 1 };
    const value: Record<string, unknown> = { own: 1, gone: undefined };
    Object.setPrototypeOf(value, parent);

    expect(boundedJson(value, 500)).toEqual({ text: '{\n  "own": 1\n}', truncated: false });
  });

  it("cuts a long string inside a value at max + 1 characters, a prefix of the full JSON", () => {
    const value = { text: "字".repeat(2_000) };

    const { text, truncated } = boundedJson(value, 100);

    expect(truncated).toBe(true);
    expect(text).toHaveLength(101);
    expect(full(value).startsWith(text)).toBe(true);
  });

  it("does not split an emoji where a string is cut", () => {
    const value = ["😀".repeat(400)];

    const { text, truncated } = boundedJson(value, 50);

    expect(truncated).toBe(true);
    expect(full(value).startsWith(text)).toBe(true);
  });

  it("writes a bare string or number like JSON.stringify", () => {
    expect(boundedJson("a\nb", 10)).toEqual({ text: '"a\\nb"', truncated: false });
    expect(boundedJson(4.5, 10)).toEqual({ text: "4.5", truncated: false });
  });
});
