/**
 * Noticing that this browser has another session than the one this page load
 * asked about (dataset-classify design D17; spec frontend-api-client). Every
 * browser tab shares the cookies, so a sign-in in another tab changes what the
 * next request here is sent as. The CSRF cookie belongs to one session and
 * stays the same when that session is renewed, so a different value means a
 * different session: whose it is, is asked before anything else is sent.
 *
 * It says nothing about who is signed in and grants nothing; that is the
 * backend's answer. Without the cookie nothing is noticed here, and the
 * request goes out and is refused as before.
 */
import { readCsrfCookie } from "./csrf-cookie";

/** The CSRF value of the session last asked about; null while signed out. */
let known: string | null = null;
/** Asks who is signed in; true when it is still the same account. */
let ask: (() => Promise<boolean>) | null = null;
/** The question under way, shared by every request held back meanwhile. */
let asking: Promise<boolean> | null = null;

/** The value of the browser's session now; take it before asking who is signed in. */
export function currentSessionValue(): string | null {
  return readCsrfCookie(document.cookie);
}

/** Remembers the session that was asked about, or none after signing out. */
export function rememberSession(value: string | null): void {
  known = value;
}

/** Registers how to ask; returns the function that takes it back. */
export function watchSessionWith(question: () => Promise<boolean>): () => void {
  ask = question;
  return () => {
    if (ask === question) ask = null;
  };
}

/** Whether the browser has another session than the one asked about. */
export function sessionReplaced(): boolean {
  const now = currentSessionValue();
  return ask !== null && known !== null && now !== null && now !== known;
}

/** Asks once for everyone waiting; false when it is another account, nobody, or not known. */
export function stillSameAccount(): Promise<boolean> {
  asking ??= (ask?.() ?? Promise.resolve(true))
    .catch(() => false)
    .finally(() => {
      asking = null;
    });
  return asking;
}
