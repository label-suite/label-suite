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
 *
 * It also decides what happens before a request that stays refused fails
 * (session-expired design D1, D3, D4, D8): who is signed in is asked once more,
 * so a page never shows a failure for a sign-in that is over.
 */
import { readCsrfCookie } from "./csrf-cookie";

/** The CSRF value of the session last asked about; null while signed out. */
let known: string | null = null;
/** Asks who is signed in; true when it is still the same account. */
let ask: (() => Promise<boolean>) | null = null;
/** The question under way, shared by every request held back meanwhile. */
let asking: Promise<boolean> | null = null;

/** Resolves once the screen shows what the last answer made of it. */
let redraw: (() => Promise<void>) | null = null;
/** The session the person is signing out of; its value never comes back. */
let leaving: string | null = null;
/** Asked again because a request failed, and not answered since. */
let unanswered = false;

/** How long a failed request waits for the answer and the screen; as long as a request's own timeout. */
export const ASK_LIMIT_MS = 15_000;

/** The value of the browser's session now; take it before asking who is signed in. */
export function currentSessionValue(): string | null {
  return readCsrfCookie(document.cookie);
}

/** Remembers the session that was asked about, or none after signing out. */
export function rememberSession(value: string | null): void {
  known = value;
  unanswered = false;
}

/** The session this page load goes by; null while nobody is signed in. Take it as a request goes out. */
export function knownSession(): string | null {
  return known;
}

/** The person is signing out: nothing about this session is asked or explained any more. */
export function leaveSession(): void {
  leaving = known ?? leaving;
}

/** Whether the person has signed, or is signing, out of the session `asked`. */
export function isLeaving(asked: string | null): boolean {
  return asked !== null && asked === leaving;
}

/** Whether the session a request was sent in is still the one this page load goes by. */
export function sessionStands(asked: string | null): boolean {
  return asked !== null && asked === known && !isLeaving(asked);
}

/**
 * True from asking again because a request failed until somebody answers:
 * meanwhile no answer means "not known", not "signed out" (design D4).
 */
export function isUnanswered(): boolean {
  return unanswered;
}

/**
 * Registers how to ask, and how to wait until the screen shows the answer;
 * returns the function that takes both back.
 */
export function watchSessionWith(
  question: () => Promise<boolean>,
  redrawn: () => Promise<void>,
): () => void {
  ask = question;
  redraw = redrawn;
  return () => {
    if (ask !== question) return;
    ask = null;
    redraw = null;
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

/**
 * Asks who is signed in before the failure of a request that stayed refused is
 * handed over, once for everyone waiting, and only for the session it was sent
 * in. When that session is over, the page is gone by the time this resolves.
 * No answer in {@link ASK_LIMIT_MS} counts as not known; the question itself
 * goes on, and its answer is followed whenever it comes.
 *
 * @param asked The session known when the request went out.
 * @returns False when another account is signed in now, so nothing is handed over.
 */
export async function mayHandOver(asked: string | null): Promise<boolean> {
  if (asked === null) return true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<true>((resolve) => {
    timer = setTimeout(() => {
      resolve(true);
    }, ASK_LIMIT_MS);
  });
  try {
    return await Promise.race([askBeforeHandingOver(asked), limit]);
  } finally {
    clearTimeout(timer);
  }
}

/** The steps of {@link mayHandOver}, without its limit. */
async function askBeforeHandingOver(asked: string): Promise<boolean> {
  if (sessionStands(asked)) {
    unanswered = true;
    const same = await stillSameAccount();
    if (!same && known !== null && known !== asked) return false;
  }
  if (known === null) await redraw?.();
  return true;
}
