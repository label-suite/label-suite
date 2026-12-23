/**
 * Where focus goes once a list page mounts again (annotation-list-shell
 * ui-design §狀態管理, §響應式與 a11y). Changing the URL or switching tabs mounts
 * the page again, so the answer to "who gets focus" cannot live in a
 * component; it lives here, in memory only, and is handed over once.
 */
import { useEffect, useSyncExternalStore } from "react";

/** A request: what to focus, and where the focus was when it was made. */
interface Request {
  /** The target, in the list's own words. */
  target: string;
  /** The element that had focus when the action was taken; null for none. */
  from: Element | null;
}

/** The requests waiting, by the key of the list that will take them. */
const waiting = new Map<string, Request>();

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
  const active = typeof document === "undefined" ? null : document.activeElement;
  waiting.set(key, { target, from: active === document.body ? null : active });
  changed();
}

/**
 * Takes the request for `key`, once.
 *
 * @param key Names the list.
 * @returns The target, or null when nothing was asked.
 */
export function takeListFocus(key: string): string | null {
  const target = waiting.get(key)?.target ?? null;
  waiting.delete(key);
  return target;
}

/** Forgets every request; for a session that ends and for tests. */
export function clearListFocus(): void {
  waiting.clear();
  changed();
}

/**
 * Reads the request for `key` without taking it.
 *
 * @param key Names the list.
 * @returns The target, or null when nothing was asked.
 */
export function peekListFocus(key: string): string | null {
  return waiting.get(key)?.target ?? null;
}

/**
 * True while the focus is still where it was when the request was made, or on
 * the page itself (the control that was pressed may be gone). A person who has
 * moved the focus since keeps it.
 */
function focusIsStillHis(key: string): boolean {
  const active = document.activeElement;
  if (active === null || active === document.body) return true;
  return waiting.get(key)?.from === active;
}

/** Drops the request for `key`, when nobody can serve it any more. */
export function dropListFocus(key: string): void {
  waiting.delete(key);
}

/** What {@link useRestoreListFocus} needs. */
export interface RestoreListFocusOptions {
  /** Names the list. Several parts of one list share a key. */
  key: string;
  /** True for a target this part serves; only a part that accepts takes the request. */
  accepts: (target: string) => boolean;
  /** Finds the element for a target this part accepts, or null. */
  find: (target: string) => HTMLElement | null;
  /** True once the elements a target may name are on screen. Waiting while false. */
  ready?: boolean;
  /** True for a target that only makes sense while this part stays. */
  sameMount?: (target: string) => boolean;
}

/**
 * Focuses what the list was asked to. Every part of a list that has focus
 * targets calls this with the targets it accepts: a request is taken, and
 * deleted, only by a part that accepts it, so another part never throws a
 * request away. A list that is on screen reacts to a new request at once (the
 * address changing does not mount it again); one that mounts later takes the
 * request then. While `ready` is false the request waits, so the rows of the
 * page being left are never what it finds; once ready, a target that is not
 * on screen is dropped, so it cannot fire at a later, unrelated time. A request
 * meant for this mount only (`sameMount`) is dropped, too, when the part goes away.
 */
export function useRestoreListFocus({
  key,
  accepts,
  find,
  ready = true,
  sameMount = () => false,
}: RestoreListFocusOptions): void {
  const requests = useSyncExternalStore(subscribe, snapshot);

  useEffect(() => {
    if (!ready) return;
    const target = peekListFocus(key);
    if (target === null || !accepts(target)) return;
    const mine = focusIsStillHis(key);
    dropListFocus(key);
    if (mine) find(target)?.focus();
  }, [key, accepts, find, ready, requests]);

  useEffect(
    () => () => {
      const pending = waiting.get(key)?.target;
      if (pending !== undefined && accepts(pending) && sameMount(pending)) waiting.delete(key);
    },
    // The predicates are read when the part goes away; a changing one changes nothing earlier.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );
}
