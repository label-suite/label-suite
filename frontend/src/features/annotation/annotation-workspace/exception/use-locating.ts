/**
 * Where the open exception is once the left column was read and does not have it
 * (final-exceptions ui-design §資料來源): what others did before it moved it to
 * another page. Until it is known nothing leads on from it.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import { failureOf } from "../../read-failure";
import { pageOf } from "../workspace-rules";
import { readException, refusalOf } from "./exception-reads";
import { tellOf } from "./unsaved-exceptions";
import type { ExceptionEvents } from "./use-exception-events";
import { useIsSendingException } from "./use-exception";

/**
 * Finds the open exception again. When it is not left any more itself, or he
 * cannot open it, he stays with what he wrote and has to read it again; when its
 * place cannot be read, the left column has failed, and its 「重試」 looks again.
 *
 * @param events The workspace.
 * @param version Changes with every reading of the left column; null while one is under way.
 */
export function useLocating(events: ExceptionEvents, version: string | null): void {
  const { scope, exceptionId, key, isOpen, isListed, closed, change, reads, stage } = events;
  const client = useQueryClient();
  const isSending = useIsSendingException(key);
  const isAbsent = closed === null && isOpen && !isListed && !isSending;
  const latest = useRef({ range: stage.range, pages: reads.pages });
  latest.current = { range: stage.range, pages: reads.pages };
  /** The page it should be on was read again already, and still did not have it. */
  const hasReread = useRef(false);
  useEffect(() => {
    if (isAbsent) return;
    hasReread.current = false;
    // The next time it is missing it is looked for first.
    change((now) => (now.lost === null ? {} : { lost: null }));
  }, [isAbsent, exceptionId, change]);

  useEffect(() => {
    if (!isAbsent || version === null || exceptionId === null) return;
    const given = new AbortController();
    readException(client, scope, exceptionId, given.signal).then(
      ({ content }) => {
        if (given.signal.aborted) return;
        const page = pageOf(content.position);
        const { range, pages } = latest.current;
        if (range === null || page < range.first || page > range.last) {
          change(() => ({ range: { first: page, last: page }, lost: null }));
        } else if (hasReread.current) {
          change(() => ({ lost: exceptionId }));
        } else {
          // It came back to a page that was read before it did.
          hasReread.current = true;
          for (const each of pages) void each.refetch();
        }
      },
      (error: unknown) => {
        // Given up, or his session is over: nothing is told of it any more.
        if (given.signal.aborted || failureOf(error) === "pending") return;
        if (refusalOf({ isError: true, error }) === null) {
          change(() => ({ lost: exceptionId }));
          return;
        }
        tellOf(key, { isChanged: true });
        change(() => ({ settled: exceptionId, lost: null }));
      },
    );
    return () => {
      given.abort();
    };
  }, [isAbsent, version, exceptionId, key, client, scope, change]);
}
