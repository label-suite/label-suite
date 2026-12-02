/**
 * The set-password form's checks (spec password-reset「設定密碼頁的兩欄檢查」;
 * reset-password ui-design §元件樹 › 重設頁, §畫面狀態 › 表單與送出; design
 * D13). The composition rule and the length limit are the register form's own
 * (spec 01-03 Q3), so they are only spot-checked here.
 */
import { describe, expect, it } from "vitest";

import { MAX_PASSWORD_LENGTH } from "../registration/register-rules";
import {
  NO_SET_PASSWORD_ERRORS,
  checkSetPassword,
  firstSetPasswordError,
  type SetPasswordErrors,
  type SetPasswordFieldError,
  type SetPasswordValues,
} from "./set-password-rules";

const STRONG = "NewSecret123";

/** The two fields' sentences, in form order. */
function errors(
  first: SetPasswordFieldError | null,
  second: SetPasswordFieldError | null,
): SetPasswordErrors {
  return { newPassword: first, confirmPassword: second };
}

/** The two fields with the given values. */
function values(first: string, second: string): SetPasswordValues {
  return { newPassword: first, confirmPassword: second };
}

describe("checkSetPassword", () => {
  it("新密碼沒填: the new password is required, the confirmation alone is fine", () => {
    expect(checkSetPassword(values("", STRONG))).toEqual(errors("newPasswordRequired", null));
  });

  it("確認密碼沒填: the confirmation is required", () => {
    expect(checkSetPassword(values(STRONG, ""))).toEqual(errors(null, "confirmPasswordRequired"));
  });

  it("兩次密碼不一致: only the confirmation reports the mismatch", () => {
    expect(checkSetPassword(values(STRONG, "NewSecret124"))).toEqual(
      errors(null, "passwordMismatch"),
    );
  });

  it("新密碼不符組成規則: six characters break the rule", () => {
    expect(checkSetPassword(values("Ab1cde", "Ab1cde"))).toEqual(errors("passwordRule", null));
  });

  it.each([
    ["no upper-case letter", "newsecret123"],
    ["no lower-case letter", "NEWSECRET123"],
    ["no digit", "NewSecretAbc"],
  ])("refuses a password with %s", (_case, value) => {
    expect(checkSetPassword(values(value, value)).newPassword).toBe("passwordRule");
  });

  it("refuses a password over the backend's limit with the rule sentence, and accepts one at it", () => {
    const atLimit = `Aa1${"x".repeat(MAX_PASSWORD_LENGTH - 3)}`;
    const overLimit = `${atLimit}x`;

    expect(checkSetPassword(values(atLimit, atLimit))).toEqual(NO_SET_PASSWORD_ERRORS);
    expect(checkSetPassword(values(overLimit, overLimit)).newPassword).toBe("passwordRule");
  });

  it("送出時只帶權杖與新密碼: does not trim, so surrounding spaces count as typed", () => {
    const spaced = ` ${STRONG} `;

    expect(checkSetPassword(values(spaced, spaced))).toEqual(NO_SET_PASSWORD_ERRORS);
    expect(checkSetPassword(values(spaced, STRONG)).confirmPassword).toBe("passwordMismatch");
  });

  it("reports both empty fields at once", () => {
    expect(checkSetPassword(values("", ""))).toEqual(
      errors("newPasswordRequired", "confirmPasswordRequired"),
    );
  });
});

describe("firstSetPasswordError", () => {
  it("names the first field in form order that has a sentence, or null", () => {
    expect(firstSetPasswordError(checkSetPassword(values("", "")))).toBe("newPassword");
    expect(firstSetPasswordError(checkSetPassword(values(STRONG, "")))).toBe("confirmPassword");
    expect(firstSetPasswordError(NO_SET_PASSWORD_ERRORS)).toBeNull();
  });
});
