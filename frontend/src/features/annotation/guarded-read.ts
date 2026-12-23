/**
 * A read that belongs to the sign-in it started under (annotation-list-shell
 * ui-design §資料來源; system-design §頁籤 「登入的檢查」): once that session has
 * ended, the request is cancelled and an answer that still arrives is dropped
 * instead of entering the cache or the screen (lib/session-signal).
 *
 * It is also where a `401` the HTTP boundary could not recover is dealt with
 * (api-contract §畫面怎麼處理每一種回應): every annotation read passes here, so
 * the session is asked for again in one place and the route guards decide, as
 * on every other page. Without that nobody would, and the page would load for
 * ever.
 */
import type { QueryClient } from "@tanstack/react-query";

import { ApiError, isAuthError } from "@/api/api-error";
import { getGetCurrentSessionQueryKey } from "@/api/generated/label-suite";
import { sessionSignal } from "@/lib/session-signal";

/** What a read is rejected with once its session is over. */
function sessionEnded(): ApiError {
  return new ApiError({
    kind: "aborted",
    message: "The session ended before the read came back.",
  });
}

/** Several reads refused together ask for the session once: each joins the check under way. */
async function askForSession(client: QueryClient): Promise<void> {
  await client.invalidateQueries(
    { queryKey: getGetCurrentSessionQueryKey() },
    { cancelRefetch: false },
  );
}

/** A signal that never ends: a write is not given up when its page goes. */
export const NEVER_GIVEN_UP = new AbortController().signal;

/**
 * Runs `read`, which may also be a write, with a signal that ends with the query or with the session.
 *
 * A `401` is thrown on only when the session turned out to be good after all;
 * the read is then a failure like any other.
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
    if (!isAuthError(error)) throw error;
    await askForSession(client);
    if (!session.aborted) throw error;
    throw sessionEnded();
  }
  if (session.aborted) throw sessionEnded();
  return answer;
}
