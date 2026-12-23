/**
 * Where focus goes once a list page mounts again (annotation-list-shell
 * ui-design §狀態管理, §響應式與 a11y). Changing the URL or switching tabs mounts
 * the page again, so the answer to "who gets focus" cannot live in a
 * component; it lives here, in memory only, and is handed over once.
 */
import { useEffect, useSyncExternalStore } from "react";

/** The requests waiting, by the key of the list that will take them. */
const waiting = new Map<string, string>();

/** Counts the requests made, so a list that is already on screen can react to a new one. */
let version = 0;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function snapshot(): number {
  return version;
}

function changed(): void {
  version += 1;
  for (const listener of listeners) listener();
}

/**
 * Asks the list under `key` to focus `target` when it next shows. A newer
 * request for the same key replaces the older one.
 *
 * @param key Names the list; its URL without the parts that change.
 * @param target What the list should focus, in the list's own words.
 */
export function requestListFocus(key: string, target: string): void {
  waiting.set(key, target);
  changed();
}

/**
 * Takes the request for `key`, once.
 *
 * @param key Names the list.
 * @returns The target, or null when nothing was asked.
 */
export function takeListFocus(key: string): string | null {
  const target = waiting.get(key) ?? null;
  waiting.delete(key);
  return target;
}

/** Forgets every request; for a session that ends and for tests. */
export function clearListFocus(): void {
  waiting.clear();
  changed();
}

/**
 * Focuses what the list was asked to. A list that is on screen reacts to a new
 * request at once (the address changing does not mount it again); one that
 * mounts later takes the request then. While `ready` is false the request
 * waits, so the rows of the page being left are never what it finds; once
 * ready, a target that is not on screen is dropped, so it cannot fire at a
 * later, unrelated time. A request meant for this mount only (`sameMount`)
 * is dropped, too, when the list goes away.
 *
 * @param key Names the list.
 * @param find Finds the element for a target, or null.
 * @param ready True once the elements a target may name are on screen.
 * @param sameMount True for a target that only makes sense while this list stays.
 */
export function useRestoreListFocus(
  key: string,
  find: (target: string) => HTMLElement | null,
  ready = true,
  sameMount: (target: string) => boolean = () => false,
): void {
  const requests = useSyncExternalStore(subscribe, snapshot);

  useEffect(() => {
    if (!ready) return;
    const target = takeListFocus(key);
    if (target !== null) find(target)?.focus();
  }, [key, find, ready, requests]);

  useEffect(
    () => () => {
      const pending = waiting.get(key);
      if (pending !== undefined && sameMount(pending)) waiting.delete(key);
    },
    // The predicate is read when the list goes away; a changing one changes nothing earlier.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );
}
