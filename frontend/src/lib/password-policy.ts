/**
 * The password composition rule (spec 01-02 Q5; spec 01-04 §密碼設定 第 4 條),
 * mirroring the backend's `password_meets_policy` in `app/core/passwords.py`.
 * The sign-in pages and the profile settings page both check it before
 * sending, so it lives here (frontend-agent-rules F1).
 */

/**
 * The longest password accepted, in characters: the backend's
 * `MAX_PASSWORD_LENGTH` (self-register clarification D18).
 */
export const MAX_PASSWORD_LENGTH = 1024;

const MIN_PASSWORD_LENGTH = 8;

/**
 * Counts characters (code points), as the backend's `len()` does, not UTF-16
 * units. The form rules that check lengths share it.
 */
export function characterCount(value: string): number {
  return Array.from(value).length;
}

/**
 * Whether `raw` has at least 8 characters with an upper-case letter, a
 * lower-case letter and a digit. Like the backend's `password_meets_policy`,
 * it leaves the upper limit to the caller.
 */
export function passwordMeetsPolicy(raw: string): boolean {
  return (
    characterCount(raw) >= MIN_PASSWORD_LENGTH &&
    /[A-Z]/.test(raw) &&
    /[a-z]/.test(raw) &&
    /[0-9]/.test(raw)
  );
}

/** Whether the backend accepts `raw` as a new password: the rule and the upper limit. */
export function passwordAccepted(raw: string): boolean {
  return characterCount(raw) <= MAX_PASSWORD_LENGTH && passwordMeetsPolicy(raw);
}
