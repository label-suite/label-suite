/**
 * The one sentence the sign-in page may show in its error banner
 * (login-auth-guard design D7, ui-design §畫面狀態). The text always comes from
 * the `auth` namespace by this value, never from the backend's `message`.
 */
import { isApiError, isTraceId } from "@/api/api-error";
import type { SessionEndCode } from "@/api/session-end";

/** Which sentence the banner shows; each maps to `login.error.<notice>`. */
export const loginNoticeValues = [
  "invalidCredentials",
  "googleRejected",
  "sessionExpired",
  "sessionInvalid",
  "unavailable",
  "locked",
] as const;

export type LoginNotice = (typeof loginNoticeValues)[number];

/** The navigation state that carries a notice to the sign-in page (never the URL). */
export interface LoginNoticeState {
  /** The sentence to show once. */
  loginNotice: LoginNotice;
  /**
   * The failed request's trace id, written only for the generic sentence
   * and only when there is one (error-trace-id design D5).
   */
  traceId?: string;
}

/** A sentence for the banner together with the failed request's trace id, if any. */
export interface CarriedLoginNotice {
  /** The sentence to show. */
  notice: LoginNotice;
  /** The trace id drawn under it, or null when there is none to show. */
  traceId: string | null;
}

/** The `auth` key of a notice's sentence. */
export function noticeKey(notice: LoginNotice): `login.error.${LoginNotice}` {
  return `login.error.${notice}`;
}

/**
 * Builds the navigation state for `notice`; the trace id key is left out
 * when there is none.
 */
export function noticeState(notice: LoginNotice, traceId: string | null = null): LoginNoticeState {
  return traceId === null ? { loginNotice: notice } : { loginNotice: notice, traceId };
}

/**
 * Reads a notice from a navigation state. The state is whatever the history
 * entry holds, so anything but a known value is ignored (Hard Rule 9). A
 * trace id is read only with the generic sentence, because the state can be
 * edited to pair another sentence with one, and only when it passes
 * `isTraceId` (error-trace-id design D5).
 */
export function readNoticeState(state: unknown): CarriedLoginNotice | null {
  if (typeof state !== "object" || state === null || !("loginNotice" in state)) {
    return null;
  }
  const value = state.loginNotice;
  const notice = loginNoticeValues.find((known) => known === value);
  if (notice === undefined) {
    return null;
  }
  const carried: unknown = "traceId" in state ? state.traceId : null;
  const traceId = notice === "unavailable" && isTraceId(carried) ? carried : null;
  return { notice, traceId };
}

/** True when the request never got a usable answer: offline, timed out, a non-envelope or a 5xx. */
function isNoResponse(error: unknown): boolean {
  if (!isApiError(error)) {
    return true;
  }
  return error.kind !== "http" || (error.status ?? 0) >= 500;
}

/** The two passive sign-out sentences, by the code that says why. */
const SESSION_END_NOTICES: Record<SessionEndCode, LoginNotice> = {
  ACCOUNT_SESSION_EXPIRED: "sessionExpired",
  ACCOUNT_SESSION_INVALID: "sessionInvalid",
};

/**
 * The sentence for a failed "current session" check (ui-design X7, U6): the
 * refresh's own code picks one of the two passive sign-out sentences; without
 * one, the reason a request heard before does, whatever the check says. When
 * neither is there, no session at all (`AUTH_REQUIRED`) or a used-up conflict
 * shows nothing, and no response shows the retry sentence.
 *
 * @param error What the check failed with.
 * @param endCode Why the sign-in ended, when this page load knows (`sessionEndCode`).
 */
export function noticeForSessionError(
  error: unknown,
  endCode: SessionEndCode | null,
): LoginNotice | null {
  if (isApiError(error) && error.code === "ACCOUNT_SESSION_EXPIRED") {
    return "sessionExpired";
  }
  if (isApiError(error) && error.code === "ACCOUNT_SESSION_INVALID") {
    return "sessionInvalid";
  }
  if (endCode !== null) {
    return SESSION_END_NOTICES[endCode];
  }
  if (
    isApiError(error) &&
    (error.code === "AUTH_REQUIRED" || error.code === "ACCOUNT_REFRESH_CONFLICT")
  ) {
    return null;
  }
  return isNoResponse(error) ? "unavailable" : null;
}

/**
 * The sentence for a failed Email-and-password sign-in, picked by the error
 * code and never by the HTTP status or the backend's message: the locked
 * sentence for `ACCOUNT_LOGIN_LOCKED`, one for wrong credentials, else the retry one.
 */
export function noticeForSignInError(error: unknown): LoginNotice {
  if (isApiError(error) && error.code === "ACCOUNT_LOGIN_LOCKED") {
    return "locked";
  }
  return isApiError(error) && error.code === "ACCOUNT_INVALID_CREDENTIALS"
    ? "invalidCredentials"
    : "unavailable";
}
