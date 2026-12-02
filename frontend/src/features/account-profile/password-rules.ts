/**
 * The password section's checks before sending (spec account-password-change
 * 「新密碼送出前檢查一致與組成規則」): the new password follows the same rule
 * as registration and the confirmation matches it exactly. Neither is
 * trimmed. The current password is the backend's to judge.
 */
import { passwordAccepted } from "@/lib/password-policy";

/** The profile locale key of each new-password field's sentence. */
export interface PasswordErrors {
  /** The new password's sentence. */
  next?: "password.weak";
  /** The confirmation's sentence. */
  confirm?: "password.mismatch";
}

/**
 * Checks the two new-password fields.
 *
 * @param next The new password as typed.
 * @param confirm The confirmation as typed.
 * @returns The sentence of each field in error; empty when both pass.
 */
export function checkNewPassword(next: string, confirm: string): PasswordErrors {
  const errors: PasswordErrors = {};
  if (!passwordAccepted(next)) errors.next = "password.weak";
  if (confirm !== next) errors.confirm = "password.mismatch";
  return errors;
}
