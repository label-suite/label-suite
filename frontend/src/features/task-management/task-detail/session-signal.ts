/**
 * Whose session something was started in (spec auth-guard). A read or a write
 * takes the signal when it starts; once that session is over, the signal is
 * aborted for good, also when the same account signs in again. Its answer is
 * then neither put in the cache nor shown.
 *
 * It only listens to the shared "current session" entry, which sign-out, a
 * refused check and another sign-in all change; it never asks the backend.
 */
import { hashKey, type QueryClient } from "@tanstack/react-query";

import { getGetCurrentSessionQueryKey } from "@/api/generated/label-suite";
import { isRecord } from "@/lib/type-guards";

const sessionKey = getGetCurrentSessionQueryKey();
const sessionHash = hashKey(sessionKey);

/** The running session's end, for each page load's cache. */
const running = new WeakMap<QueryClient, { end: AbortController }>();

/** The account's id; null when signed out, undefined while nothing is known. */
function ownerOf(client: QueryClient): unknown {
  const session: unknown = client.getQueryData(sessionKey);
  if (!isRecord(session)) return undefined;
  if (session.kind === "signedOut") return null;
  return isRecord(session.user) ? session.user.id : "";
}

/** The signal of the session `client` has now, aborted as soon as that session is over. */
export function sessionSignal(client: QueryClient): AbortSignal {
  const known = running.get(client);
  if (known !== undefined) return known.end.signal;
  const state = { end: new AbortController() };
  running.set(client, state);
  let owner = ownerOf(client);
  client.getQueryCache().subscribe(({ query }) => {
    if (query.queryHash !== sessionHash) return;
    const next = ownerOf(client);
    if (next === owner) return;
    // The first answer about a session nothing was known of does not end it, unless there is none.
    const over = owner !== undefined || next === null;
    owner = next;
    if (!over) return;
    const { end } = state;
    // Replaced first: whatever the end starts belongs to the next session.
    state.end = new AbortController();
    end.abort();
  });
  return state.end.signal;
}
