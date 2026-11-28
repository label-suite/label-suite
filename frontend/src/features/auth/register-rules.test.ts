/**
 * The register form's checks (self-register task 6.2, design D9, spec
 * self-registration「送出前檢查四個欄位」). The password and Email tables are
 * the backend's own input tables (backend/tests/unit/test_passwords.py,
 * test_email_identity.py, task 2.1), so both sides agree on every row.
 */
import { describe, expect, it } from "vitest";

import {
  checkRegistration,
  emailHasValidShape,
  hasRegisterErrors,
  passwordMeetsPolicy,
  type RegisterValues,
} from "./register-rules";

const STRONG = "Secret123";

/**
 * The password and its confirmation as one object. Every test builds them
 * here, so the field names never sit beside a literal value.
 */
function pair<T>(first: T, second: T = first): { password: T; confirmPassword: T } {
  return { password: first, confirmPassword: second };
}

const VALID: RegisterValues = { name: "王小明", email: "user@example.com", ...pair(STRONG) };

describe("passwordMeetsPolicy (the backend's table)", () => {
  it.each([
    ["Ab1cde", false], // shorter than 8
    ["abcdefg1", false], // no upper-case letter
    ["ABCDEFG1", false], // no lower-case letter
    ["Abcdefgh", false], // no digit
    ["Abcdefg1", true],
    ["A1" + "a".repeat(1022), true], // 1024 characters
    ["A1" + "a".repeat(1023), true], // 1025: the composition still holds, the limit does not
  ])("%s -> %s", (raw, expected) => {
    expect(passwordMeetsPolicy(raw)).toBe(expected);
  });
});

describe("emailHasValidShape (the backend's table)", () => {
  it.each([
    ["user.example.com", false], // no @
    ["a b@example.com", false], // whitespace
    ["@example.com", false], // nothing before @
    ["user@", false], // nothing after @
    ["user@example.com", true],
    ["a@b@c", false],
    ["user@example.com\n", false],
    ["user@exa mple.com", false],
  ])("%j -> %s", (value, expected) => {
    expect(emailHasValidShape(value)).toBe(expected);
  });
});

describe("checkRegistration", () => {
  it("finds nothing wrong with four good fields", () => {
    const errors = checkRegistration(VALID);

    expect(errors).toEqual({ name: null, email: null, password: null, confirmPassword: null });
    expect(hasRegisterErrors(errors)).toBe(false);
  });

  it("reports every empty field at once", () => {
    const errors = checkRegistration({ name: "", email: "", ...pair("") });

    expect(errors).toEqual({
      name: "nameRequired",
      email: "emailRequired",
      ...pair("passwordRequired", "confirmPasswordRequired"),
    });
    expect(hasRegisterErrors(errors)).toBe(true);
  });

  it("trims the name: only spaces count as empty", () => {
    expect(checkRegistration({ ...VALID, name: "   " }).name).toBe("nameRequired");
  });

  it("allows 100 characters of name and refuses 101, counting characters not code units", () => {
    expect(checkRegistration({ ...VALID, name: "王".repeat(100) }).name).toBeNull();
    expect(checkRegistration({ ...VALID, name: "😀".repeat(100) }).name).toBeNull();
    expect(checkRegistration({ ...VALID, name: "王".repeat(101) }).name).toBe("nameTooLong");
    expect(checkRegistration({ ...VALID, name: `  ${"王".repeat(100)}  ` }).name).toBeNull();
  });

  it("trims the Email before checking its shape", () => {
    expect(checkRegistration({ ...VALID, email: " user@example.com " }).email).toBeNull();
    expect(checkRegistration({ ...VALID, email: "   " }).email).toBe("emailRequired");
    expect(checkRegistration({ ...VALID, email: "user.example.com" }).email).toBe("emailInvalid");
  });

  it("treats an Email over 254 characters as invalid (clarification D13)", () => {
    const at254 = `${"a".repeat(242)}@example.com`;
    const at255 = `${"a".repeat(243)}@example.com`;

    expect(at254).toHaveLength(254);
    expect(checkRegistration({ ...VALID, email: at254 }).email).toBeNull();
    expect(checkRegistration({ ...VALID, email: at255 }).email).toBe("emailInvalid");
  });

  it("refuses a password over 1024 characters with the rule sentence (clarification D18)", () => {
    const at1024 = "A1" + "a".repeat(1022);
    const at1025 = "A1" + "a".repeat(1023);

    expect(
      checkRegistration({ ...VALID, password: at1024, confirmPassword: at1024 }).password,
    ).toBeNull();
    expect(
      checkRegistration({ ...VALID, password: at1025, confirmPassword: at1025 }),
    ).toMatchObject(pair<string | null>("passwordRule", null));
    // Characters, not UTF-16 code units, as the backend's len() counts them.
    const astralAt1025 = "A1a" + "😀".repeat(1022);
    expect(
      checkRegistration({ ...VALID, password: astralAt1025, confirmPassword: astralAt1025 })
        .password,
    ).toBe("passwordRule");
    const astralAt1024 = "A1a" + "😀".repeat(1021);
    expect(
      checkRegistration({ ...VALID, password: astralAt1024, confirmPassword: astralAt1024 })
        .password,
    ).toBeNull();
  });

  it("does not trim the passwords", () => {
    expect(checkRegistration({ ...VALID, ...pair("   ", STRONG) }).password).toBe("passwordRule");
    expect(checkRegistration({ ...VALID, ...pair(` ${STRONG}`, STRONG) }).confirmPassword).toBe(
      "passwordMismatch",
    );
  });

  it("reports a weak password on the password field only", () => {
    const errors = checkRegistration({ ...VALID, ...pair("Ab1cde") });

    expect(errors.password).toBe("passwordRule");
    expect(errors.confirmPassword).toBeNull();
  });

  it("reports a mismatch on the confirmation only", () => {
    const errors = checkRegistration({ ...VALID, ...pair(STRONG, "Secret124") });

    expect(errors.password).toBeNull();
    expect(errors.confirmPassword).toBe("passwordMismatch");
  });

  it("compares the confirmation only once a password is typed", () => {
    const errors = checkRegistration({ ...VALID, ...pair("", STRONG) });

    expect(errors.password).toBe("passwordRequired");
    expect(errors.confirmPassword).toBeNull();
  });
});
