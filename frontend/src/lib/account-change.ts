/**
 * The moment this page load learns that another account is signed in, without
 * having been signed out in between (dataset-classify design D17). It is told
 * before the new account is known to any page, so whoever holds something of
 * the previous one can let go of it first.
 */

const listeners = new Set<() => void>();

/** Calls `listener` at every such moment; returns the unsubscribe. */
export function onAccountChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Tells everyone; only the session query calls it. */
export function announceAccountChange(): void {
  for (const listener of [...listeners]) listener();
}
