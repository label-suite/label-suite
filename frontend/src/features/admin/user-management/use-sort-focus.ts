/**
 * Where focus goes when the read after a change of order fails
 * (user-list-controls design D6, clarification T5). The table goes away with
 * the head that was pressed, so focus falls to `body`; it moves to the error
 * banner's 「重試」. While the table stays, focus is still on the head and
 * nothing is moved, nor is focus the person has moved elsewhere, such as to
 * the search box, nor when another read fails.
 */
import { useCallback, useEffect, useRef } from "react";

import { sortValue, type ListSort } from "@/lib/list-sort";

import { focusIsNowhere, retryButton } from "./list-focus";
import type { UserListState } from "./use-user-list";

/** Watches the read of a new order; returns what to call with the order that was chosen. */
export function useSortFocus(list: UserListState, sort: ListSort): (chosen: ListSort) => void {
  const pending = useRef<string | null>(null);

  useEffect(() => {
    // Until the URL has the chosen order, the list is still the one before it.
    if (pending.current !== sortValue(sort)) return;
    if (list.status === "loading" || (list.status === "ready" && list.busy)) return;
    pending.current = null;
    if (list.status === "error" && focusIsNowhere()) retryButton()?.focus();
  }, [list, sort]);

  return useCallback((chosen: ListSort) => {
    pending.current = sortValue(chosen);
  }, []);
}
