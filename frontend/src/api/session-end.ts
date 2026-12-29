/**
 * Why this page load's sign-in ended (session-expired design D2). The platform
 * says it once, to whichever request asks for a renewal first; every later
 * answer is only "sign-in required". So the first answer is kept here until the
 * sign-in page has shown its sentence.
 *
 * Only the code is kept, and only in memory: not in the URL, the history, the
 * browser's storage or a log, and other browser tabs are not told.
 */
import { isApiError } from "./api-error";
import { currentSessionValue, sessionStands } from "./session-watch";

/** The two answers that say why a sign-in ended. */
const END_CODES = ["ACCOUNT_SESSION_EXPIRED", "ACCOUNT_SESSION_INVALID"] as const;

/** Timed out, or no longer valid (revoked). */
export type SessionEndCode = (typeof END_CODES)[number];

let known: SessionEndCode | null = null;

/**
 * Keeps the reason a refused renewal gives; the first one stays. Any other
 * failure says nothing about the reason, and a session that is no longer the
 * one here, or that the person is signing out of, has none to show.
 *
 * @param asked The session known when the refused request was sent.
 * @param error What the renewal failed with.
 */
export function noteSessionEnd(asked: string | null, error: unknown): void {
  if (known !== null || !isApiError(error) || !sessionStands(asked)) return;
  // Somebody signed in in another tab and this page has not asked yet: the reason is not theirs.
  const now = currentSessionValue();
  if (now !== null && now !== asked) return;
  known = END_CODES.find((code) => code === error.code) ?? null;
}

/** Why the sign-in ended, or null when this page load has not been told. */
export function sessionEndCode(): SessionEndCode | null {
  return known;
}

/** Forgets the reason: it was shown, the person signed out, or somebody signed in. */
export function forgetSessionEnd(): void {
  known = null;
}
