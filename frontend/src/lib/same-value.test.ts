import { expect, it } from "vitest";

import { sameValue } from "./same-value";

it("compares plain data by what it holds, whatever the order of the keys", () => {
  expect(sameValue({ a: [1, { b: null }], c: "x" }, { c: "x", a: [1, { b: null }] })).toBe(true);
  expect(sameValue({ a: 1 }, { a: 1, b: undefined })).toBe(false);
  expect(sameValue({ a: 1 }, { b: 1 })).toBe(false);
});

it("counts the order of a list, and tells an empty list from none", () => {
  expect(sameValue(["a", "b"], ["b", "a"])).toBe(false);
  expect(sameValue([], null)).toBe(false);
  expect(sameValue([], {})).toBe(false);
});

it("does not look into what is the very same object", () => {
  const unreadable = new Proxy(
    {},
    {
      ownKeys: () => {
        throw new Error("looked into it");
      },
    },
  );

  expect(sameValue({ a: unreadable }, { a: unreadable })).toBe(true);
});
