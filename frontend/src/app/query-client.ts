/**
 * TanStack Query defaults, the whole set:
 *
 * - Failed queries and writes are never retried automatically (design D6,
 *   clarification Q4); the user or the caller decides whether to try again. A
 *   feature that needs retries sets `retry` in its own hook options and
 *   excludes isAuthError.
 * - A query is not read again when the window regains focus or the connection
 *   comes back, after a failure either (spec 07-02 §權限或資料失效 第 4 條,
 *   Q12): access is checked again only when the person acts or switches back
 *   to the tab.
 * - Mounting a page again (entering it, switching back to its tab) still reads
 *   a stale query: `refetchOnMount`, `staleTime` and `gcTime` keep the library
 *   defaults.
 *
 * A read may turn focus or reconnect reads back on only when the
 * frontend-api-client spec lists it as an exception (today only /dev/health);
 * it sets them in its own hook options, with a comment saying why.
 */
import { QueryClient } from "@tanstack/react-query";

/** Builds a QueryClient with retries off, and no reads on window focus or reconnect. */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false },
      mutations: { retry: false },
    },
  });
}
