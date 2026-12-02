/**
 * The set-password form's checks (reset-password ui-design §元件樹 › 重設頁,
 * §畫面狀態 › 表單與送出; design D13; spec 01-03 §設定新密碼 第 2–4 條, Q3).
 * The composition rule and the length limit are imported from the register
 * form, because spec 01-03 Q3 requires the very same rule; neither field is
 * trimmed.
 */
import { MAX_PASSWORD_LENGTH, passwordMeetsPolicy } from "../registration/register-rules";

/** The two fields of the set-password form, in form order. */
export const setPasswordFieldValues = ["newPassword", "confirmPassword"] as const;

export type SetPasswordField = (typeof setPasswordFieldValues)[number];

/** What the two fields hold. */
export type SetPasswordValues = Record<SetPasswordField, string>;

/** The sentences a field may show (ui-design §元件樹 › 重設頁). */
export const setPasswordFieldErrorValues = [
  "newPasswordRequired",
  "passwordRule",
  "confirmPasswordRequired",
  "passwordMismatch",
] as const;

/** Which sentence a field shows. */
export type SetPasswordFieldError = (typeof setPasswordFieldErrorValues)[number];

/** Each field's sentence, or null when the field is fine. */
export type SetPasswordErrors = Record<SetPasswordField, SetPasswordFieldError | null>;

/** No field has a sentence. */
export const NO_SET_PASSWORD_ERRORS: SetPasswordErrors = {
  newPassword: null,
  confirmPassword: null,
};

/** Counts characters (code points), as the backend's `len()` does. */
function characterCount(value: string): number {
  return Array.from(value).length;
}

function newPasswordError(raw: string): SetPasswordFieldError | null {
  if (raw === "") {
    return "newPasswordRequired";
  }
  // Over the backend's limit shares the rule sentence, as on the register page.
  return characterCount(raw) <= MAX_PASSWORD_LENGTH && passwordMeetsPolicy(raw)
    ? null
    : "passwordRule";
}

function confirmationError(typed: string, confirmation: string): SetPasswordFieldError | null {
  if (confirmation === "") {
    return "confirmPasswordRequired";
  }
  // Compared only once a new password is typed; that field reports its own problem.
  return typed !== "" && confirmation !== typed ? "passwordMismatch" : null;
}

/** Checks both fields at once, so each field with a problem shows its own sentence. */
export function checkSetPassword(values: SetPasswordValues): SetPasswordErrors {
  return {
    newPassword: newPasswordError(values.newPassword),
    confirmPassword: confirmationError(values.newPassword, values.confirmPassword),
  };
}

/** The first field, in form order, that has a sentence, or null when none has. */
export function firstSetPasswordError(errors: SetPasswordErrors): SetPasswordField | null {
  return setPasswordFieldValues.find((field) => errors[field] !== null) ?? null;
}

/**
 * The `auth` key of a field's sentence: the rule sentence is the register
 * page's own (spec 01-03 Q3), the others are the set-password page's.
 */
export function setPasswordErrorKey(
  error: SetPasswordFieldError,
):
  | "register.error.passwordRule"
  | "resetPassword.error.newPasswordRequired"
  | "resetPassword.error.confirmPasswordRequired"
  | "resetPassword.error.passwordMismatch" {
  switch (error) {
    case "passwordRule":
      return "register.error.passwordRule";
    case "newPasswordRequired":
      return "resetPassword.error.newPasswordRequired";
    case "confirmPasswordRequired":
      return "resetPassword.error.confirmPasswordRequired";
    case "passwordMismatch":
      return "resetPassword.error.passwordMismatch";
  }
}
