/**
 * The mark that an invitation link had stopped working (invitation-expiry
 * system-design §代碼與記號什麼時候丟掉). The link is handled right after the
 * sign-in, before any page is drawn; the dashboard is the page that says it,
 * whenever the person gets there. In memory only, and it says nothing about the
 * link: no task, no sender, no reason.
 */
import { useSyncExternalStore } from "react";

let marked = false;
const listeners = new Set<() => void>();

function set(next: boolean): void {
  if (marked === next) return;
  marked = next;
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The link just handled had stopped working. */
export function markInvalidInvitation(): void {
  set(true);
}

/** Forgets it: whoever it was meant for is no longer signed in. */
export function clearInvalidInvitation(): void {
  set(false);
}

/** Takes the mark, so it is said once; true when it was there. */
export function takeInvalidInvitation(): boolean {
  const taken = marked;
  set(false);
  return taken;
}

/** Whether there is something to say, drawing again when that changes. */
export function useInvalidInvitation(): boolean {
  return useSyncExternalStore(subscribe, () => marked);
}
