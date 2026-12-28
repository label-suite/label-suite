/**
 * Where focus goes after 「清除篩選」 (list-page-stays-mounted system-design
 * §捲動與焦點). The button belongs to the empty state and goes away with it,
 * so focus falls to `body`; once the rows are back it moves to the table's
 * scroll region. Focus the person has moved elsewhere meanwhile is left
 * alone, and an answer that is still empty, or a failure, moves nothing.
 */
import { useCallback, useEffect, useRef } from "react";

import type { UserListState } from "./use-user-list";

/** Whether focus is nowhere: the element that had it is gone. */
function focusIsAdrift(): boolean {
  const active = document.activeElement;
  return active === null || active === document.body || !active.isConnected;
}

/** Hands focus on once the list read after 「清除篩選」 is there; returns what to call when it is pressed. */
export function useClearFocus(list: UserListState): () => void {
  const pending = useRef<{ readStarted: boolean } | null>(null);

  useEffect(() => {
    const handoff = pending.current;
    if (handoff === null) return;
    // The list was empty when the button was pressed, so any row is a new one.
    if (list.status === "ready" && list.users.length > 0) {
      pending.current = null;
      if (!focusIsAdrift()) return;
      document
        .querySelector<HTMLElement>('[data-slot="data-table"]')
        ?.focus({ preventScroll: true });
      return;
    }
    if (list.status === "loading" || (list.status === "ready" && list.busy)) {
      handoff.readStarted = true;
    } else if (handoff.readStarted) {
      pending.current = null;
    }
  }, [list]);

  return useCallback(() => {
    pending.current = { readStarted: false };
  }, []);
}
