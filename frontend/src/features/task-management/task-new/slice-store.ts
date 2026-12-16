/**
 * A small module-level store for one slice of the New Task page (design D4):
 * steps three and four and the create attempt each keep one, apart from
 * `task-new-draft-store.ts`. Read it with `useSyncExternalStore`; it lives
 * only in memory.
 */

/** One slice's value, its listeners and how to change it. */
export interface SliceStore<T> {
  /** The current value. */
  get: () => T;
  /** Applies a change; listeners hear of it only when the value changed. */
  set: (change: (current: T) => T) => void;
  /** Subscribes to changes; returns the unsubscribe function. */
  subscribe: (listener: () => void) => () => void;
  /** Goes back to the initial value. */
  reset: () => void;
}

/** Creates a slice starting at `initial`. */
export function createSliceStore<T>(initial: T): SliceStore<T> {
  let value = initial;
  const listeners = new Set<() => void>();
  const set = (change: (current: T) => T): void => {
    const next = change(value);
    if (Object.is(next, value)) return;
    value = next;
    for (const listener of listeners) listener();
  };
  return {
    get: () => value,
    set,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    reset: () => {
      set(() => initial);
    },
  };
}
