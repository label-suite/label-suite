/**
 * The Email address rule (spec 01-05 §Email 的識別規則), mirroring the
 * backend's shared `NormalizedEmail` field: the registration form and the
 * profile page's Email change both check it before sending, so it lives here
 * (frontend-agent-rules F1). The backend normalises and decides; this only
 * keeps a request that is bound to fail from being sent.
 */
import { characterCount } from "./password-policy";

/** The longest Email accepted, in characters (spec 01-05 §Email 的識別規則). */
export const MAX_EMAIL_LENGTH = 254;

/** The backend's shape rule `[^@\s]+@[^@\s]+`, matched against the whole value. */
const EMAIL_SHAPE = /^[^@\s]+@[^@\s]+$/u;

/** Whether the whole of `value` is some text, one `@` and more text, with no whitespace. */
export function emailHasValidShape(value: string): boolean {
  return EMAIL_SHAPE.test(value);
}

/** Whether `raw`, trimmed, is a non-empty Email of the right shape and length. */
export function emailAccepted(raw: string): boolean {
  const email = raw.trim();
  return email !== "" && characterCount(email) <= MAX_EMAIL_LENGTH && emailHasValidShape(email);
}
