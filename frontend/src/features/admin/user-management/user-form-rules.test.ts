/**
 * The form's checks before sending (spec 06-01 §資料欄位; ui-design §互動與表單).
 */
import { describe, expect, it } from "vitest";

import { readRole, toUserRequest } from "./user-form-rules";

const VALID = { name: "Mei Lin", email: "mei@example.com", role: "user" } as const;

describe("toUserRequest", () => {
  it("trims the name and the Email", () => {
    expect(
      toUserRequest({ name: "  Mei  ", email: " mei@example.com ", role: "super_admin" }),
    ).toEqual({
      name: "Mei",
      email: "mei@example.com",
      role: "super_admin",
    });
  });

  it("accepts a 100-character name and a 254-character Email", () => {
    const email = `${"a".repeat(242)}@example.com`;
    expect(email).toHaveLength(254);
    expect(toUserRequest({ ...VALID, name: "名".repeat(100), email })).not.toBeNull();
  });

  it.each([
    ["an empty name", { name: "   " }],
    ["a 101-character name", { name: "名".repeat(101) }],
    ["an empty Email", { email: "" }],
    ["a 255-character Email", { email: `${"a".repeat(243)}@example.com` }],
    ["an Email without @", { email: "mei.example.com" }],
    ["no system role", { role: "" }],
  ] as const)("refuses %s", (_label, change) => {
    expect(toUserRequest({ ...VALID, ...change })).toBeNull();
  });
});

describe("readRole", () => {
  it("keeps the two system roles and turns anything else into none", () => {
    expect(readRole("user")).toBe("user");
    expect(readRole("super_admin")).toBe("super_admin");
    expect(readRole("annotator")).toBe("");
  });
});
