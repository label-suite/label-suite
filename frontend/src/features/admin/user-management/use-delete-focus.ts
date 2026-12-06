/**
 * Where focus goes after a delete confirmation closes (account-deletion
 * ui-design §互動與表單「刪除後的焦點」, §無障礙要點). The dialog first gives
 * focus back to the row's 「刪除」; once the list has been read again, if focus
 * is still in that row or has fallen to `body` because the row or its button
 * went away, it moves to, in order: (1) the row, still listed, → its last
 * action button; (2) the row gone → the 「編輯」 of the row now in its place,
 * or of the new last row when it was the page's last; (3) the list empty →
 * 「清除篩選」; (4) the read failed → the error banner's 「重試」. Focus the
 * person has moved elsewhere, such as a toast's close button, is left alone.
 */
import { useCallback, useEffect, useRef } from "react";

import type { UserListState } from "./use-user-list";

/** A closed delete confirmation waiting for the list to be read again. */
interface PendingHandoff {
  /** The account the confirmation was for. */
  userId: string;
  /** Its row's position on the page when the confirmation opened. */
  index: number;
  /** The read that follows the delete has started. */
  readStarted: boolean;
}

/** Hands focus on after a delete. */
export interface DeleteFocus {
  /** Remembers the row of a delete confirmation that just closed. */
  arm: (userId: string, index: number) => void;
}

/** The buttons in the actions cell, the last cell, of `row`. */
function actionButtons(row: Element): HTMLButtonElement[] {
  return [...row.querySelectorAll<HTMLButtonElement>("td:last-child button")];
}

/** The element focus should move to once the list is settled, or null. */
function handoffTarget(list: UserListState, handoff: PendingHandoff): HTMLElement | null {
  if (list.status === "error") {
    // 「重試」 is the banner's last button, after the trace id's copy button.
    return [...document.querySelectorAll<HTMLElement>('[data-slot="alert"] button')].at(-1) ?? null;
  }
  if (list.status !== "ready") return null;
  if (list.users.length === 0) {
    return document.querySelector<HTMLElement>('[data-slot="empty"] button');
  }
  const row = document.querySelector(`tr[data-user-id="${handoff.userId}"]`);
  if (row !== null) return actionButtons(row).at(-1) ?? null;
  const rows = [...document.querySelectorAll("tbody tr[data-user-id]")];
  const replacement = rows[Math.min(handoff.index, rows.length - 1)];
  return replacement === undefined ? null : (actionButtons(replacement)[0] ?? null);
}

/** Whether focus is still where the delete left it: in the row, or nowhere. */
function focusIsAdrift(userId: string): boolean {
  const active = document.activeElement;
  if (active === null || active === document.body || !active.isConnected) return true;
  const row = document.querySelector(`tr[data-user-id="${userId}"]`);
  return row !== null && row.contains(active);
}

/** Moves focus on once the list has been read again after a delete. */
export function useDeleteFocus(list: UserListState): DeleteFocus {
  const pending = useRef<PendingHandoff | null>(null);

  useEffect(() => {
    const handoff = pending.current;
    if (handoff === null) return;
    const reading = list.status === "loading" || (list.status === "ready" && list.busy);
    if (reading) {
      handoff.readStarted = true;
      return;
    }
    if (!handoff.readStarted) return;
    pending.current = null;
    if (!focusIsAdrift(handoff.userId)) return;
    handoffTarget(list, handoff)?.focus();
  }, [list]);

  const arm = useCallback((userId: string, index: number) => {
    pending.current = { userId, index, readStarted: false };
  }, []);

  return { arm };
}
