/**
 * A read that belongs to the sign-in it started under (annotation-list-shell
 * ui-design §資料來源; system-design §頁籤 「登入的檢查」): once that session has
 * ended, the request is cancelled and an answer that still arrives is dropped
 * instead of entering the cache or the screen (lib/session-signal).
 */
import type { QueryClient } from "@tanstack/react-query";

import { ApiError } from "@/api/api-error";
import { sessionSignal } from "@/lib/session-signal";

/**
 * Runs `read` with a signal that ends with the query or with the session.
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
  const answer = await read(AbortSignal.any([signal, session]));
  if (session.aborted) {
    throw new ApiError({
      kind: "aborted",
      message: "The session ended before the read came back.",
    });
  }
  return answer;
}
