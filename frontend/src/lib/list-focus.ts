/**
 * Where focus goes once a list page mounts again (annotation-list-shell
 * ui-design §狀態管理, §響應式與 a11y). Changing the URL or switching tabs mounts
 * the page again, so the answer to "who gets focus" cannot live in a
 * component; it lives here, in memory only, and is handed over once.
 */
import { useEffect } from "react";

/** The requests waiting, by the key of the list that will take them. */
const waiting = new Map<string, string>();

/**
 * Asks the list under `key` to focus `target` when it next shows. A newer
 * request for the same key replaces the older one.
 *
 * @param key Names the list; its URL without the parts that change.
 * @param target What the list should focus, in the list's own words.
 */
export function requestListFocus(key: string, target: string): void {
  waiting.set(key, target);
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
}

/**
 * Focuses what the list was asked to once it is ready. A request whose element
 * is not on screen is dropped, so it cannot fire at a later, unrelated time.
 *
 * @param key Names the list.
 * @param find Finds the element for a target, or null.
 * @param ready True once the elements a target may name are on screen.
 */
export function useRestoreListFocus(
  key: string,
  find: (target: string) => HTMLElement | null,
  ready = true,
): void {
  useEffect(() => {
    if (!ready) return;
    const target = takeListFocus(key);
    if (target !== null) find(target)?.focus();
  }, [key, find, ready]);
}
