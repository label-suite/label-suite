/**
 * Reading a one-time link's value from the URL fragment (reset-password design
 * D13, clarification D24; ui-design §元件樹 › 重設頁). Shared by the
 * verification-link landing page and the set-password page: only `token` is
 * read, whatever else the fragment carries.
 */
import { describe, expect, it } from "vitest";

import { MAX_TOKEN_LENGTH, readOneTimeLinkToken } from "./one-time-link-token";

/** A made-up link value; not a real credential. */
const LINK_VALUE = "q9X-link_value";

/** The fragment a link carries for `value`. */
function fragment(value: string): string {
  return `#token=${value}`;
}

describe("readOneTimeLinkToken", () => {
  it("reads the fragment's token", () => {
    expect(readOneTimeLinkToken(fragment(LINK_VALUE))).toBe(LINK_VALUE);
  });

  it("returns only the token when the fragment also carries purpose=invite", () => {
    expect(readOneTimeLinkToken(`${fragment(LINK_VALUE)}&purpose=invite`)).toBe(LINK_VALUE);
    expect(readOneTimeLinkToken(`#purpose=invite&token=${LINK_VALUE}`)).toBe(LINK_VALUE);
  });

  it("returns null without a fragment or without a token in it", () => {
    expect(readOneTimeLinkToken("")).toBeNull();
    expect(readOneTimeLinkToken("#purpose=invite")).toBeNull();
  });

  it("returns null for an empty token", () => {
    expect(readOneTimeLinkToken(fragment(""))).toBeNull();
  });

  it("accepts 512 characters and refuses 513", () => {
    expect(MAX_TOKEN_LENGTH).toBe(512);
    const longest = "a".repeat(MAX_TOKEN_LENGTH);
    expect(readOneTimeLinkToken(fragment(longest))).toBe(longest);
    expect(readOneTimeLinkToken(fragment(`${longest}a`))).toBeNull();
  });
});
