/**
 * The signed-in session, as far as this page load's cache is concerned. A read
 * or a write takes the signal when it starts; once the signal is aborted, its
 * answer is neither put in the cache nor shown.
 *
 * Whoever drops the cached data of an account ends the session first
 * ({@link endSession}), so nothing can be written in between or afterwards.
 * The same account found with a new session ends nothing: nothing is dropped
 * then, and the data belongs to the same person.
 */
import type { QueryClient } from "@tanstack/react-query";

/** The running session's end, for each page load's cache. */
const running = new WeakMap<QueryClient, AbortController>();

/** The signal of the session `client` has now, aborted as soon as that session ends. */
export function sessionSignal(client: QueryClient): AbortSignal {
  const known = running.get(client);
  if (known !== undefined) return known.signal;
  const started = new AbortController();
  running.set(client, started);
  return started.signal;
}

/** Ends the running session at once; call it before dropping what the cache holds of its account. */
export function endSession(client: QueryClient): void {
  const ended = running.get(client);
  // Replaced first: whatever the end starts belongs to the next session.
  running.set(client, new AbortController());
  ended?.abort();
}
