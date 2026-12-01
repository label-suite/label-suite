import { describe, expect, it } from "vitest";

import { emailAccepted, MAX_EMAIL_LENGTH } from "./email-policy";

describe("emailAccepted", () => {
  it.each([
    ["new@example.com", true],
    ["  New@Example.com  ", true],
    ["amy.example.com", false],
    ["", false],
    ["   ", false],
    ["a b@example.com", false],
    ["a@b@c", false],
  ])("judges %j as %s", (value, expected) => {
    expect(emailAccepted(value)).toBe(expected);
  });

  it("refuses an address over the length limit", () => {
    const local = "a".repeat(MAX_EMAIL_LENGTH - "@x".length);
    expect(emailAccepted(`${local}@x`)).toBe(true);
    expect(emailAccepted(`${local}a@x`)).toBe(false);
  });
});
