/**
 * Where focus goes when the read after a change of order fails (specs
 * user-management and task-members 「換排序時讀取失敗」). The list goes away with
 * the head that was pressed, so focus falls to `body`; it moves to the error's
 * 「重試」. While the list stays, focus is still on the head and nothing is
 * moved, nor is focus the person has moved elsewhere, such as to the search
 * box, nor when another read fails.
 */
import { useCallback, useEffect, useRef } from "react";

import { sortValue, type ListSort } from "./list-sort";

/**
 * The list's read as far as focus is concerned: on its way (old rows may
 * still be shown), answered, or failed with 「重試」 on the page.
 */
export type SortRead = "reading" | "done" | "failed";

/** Whether focus is nowhere: the element that had it is gone. */
export function focusIsNowhere(): boolean {
  const active = document.activeElement;
  return active === null || active === document.body || !active.isConnected;
}

/**
 * Watches the read of a new order.
 *
 * @param read The state of the list's read for `sort`.
 * @param sort The order in the URL.
 * @param retry Finds 「重試」 once the read has failed; keep its identity between renders.
 * @returns What to call with the order that was chosen, before the URL has it.
 */
export function useSortFocus(
  read: SortRead,
  sort: ListSort,
  retry: () => HTMLElement | null,
): (chosen: ListSort) => void {
  const pending = useRef<string | null>(null);
  const current = sortValue(sort);

  useEffect(() => {
    // Until the URL has the chosen order, the read is still the one before it.
    if (pending.current !== current || read === "reading") return;
    pending.current = null;
    if (read === "failed" && focusIsNowhere()) retry()?.focus();
  }, [read, current, retry]);

  return useCallback((chosen: ListSort) => {
    pending.current = sortValue(chosen);
  }, []);
}
