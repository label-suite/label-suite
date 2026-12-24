/**
 * A read that belongs to the sign-in it started under (annotation-list-shell
 * ui-design §資料來源; system-design §頁籤 「登入的檢查」): once that session has
 * ended, the request is cancelled and an answer that still arrives is dropped
 * instead of entering the cache or the screen (lib/session-signal).
 *
 * A `401` comes here only after the HTTP boundary has asked who is signed in
 * (session-expired design D1): either the session is over by now, and the page
 * is about to go, or it is good after all.
 */
import type { QueryClient } from "@tanstack/react-query";

import { ApiError, isAuthError } from "@/api/api-error";
import { sessionSignal } from "@/lib/session-signal";

/** What a read is rejected with once its session is over. */
function sessionEnded(): ApiError {
  return new ApiError({
    kind: "aborted",
    message: "The session ended before the read came back.",
  });
}

/** A signal that never ends: a write is not given up when its page goes. */
export const NEVER_GIVEN_UP = new AbortController().signal;

/**
 * Runs `read`, which may also be a write, with a signal that ends with the query or with the session.
 *
 * A `401` is thrown on only when the session is good after all; the read is
 * then a failure like any other.
 *
 * @param client The app's query cache, which names the session.
 * @param signal The query's own signal.
 * @param read Sends the request with the signal it is given.
 * @throws ApiError of kind `aborted` when the session ended before the answer was used.
 */
export async function guardedRead<Answer>(
  client: QueryClient,
  signal: AbortSignal,
  read: (signal: AbortSignal) => Promise<Answer>,
): Promise<Answer> {
  const session = sessionSignal(client);
  let answer: Answer;
  try {
    answer = await read(AbortSignal.any([signal, session]));
  } catch (error: unknown) {
    throw isAuthError(error) && session.aborted ? sessionEnded() : error;
  }
  if (session.aborted) throw sessionEnded();
  return answer;
}
