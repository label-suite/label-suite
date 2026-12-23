/**
 * Where focus goes after an action on a list (annotation-list-shell ui-design
 * §狀態管理, §響應式與 a11y). Changing the address takes the page down for a
 * moment and puts it up again, so the answer to "who gets focus" cannot live in
 * a component; it lives here, in memory only, and is handed over once.
 *
 * A request belongs to the ADDRESS its action leads to. It is made at the
 * address the person is on; the first address the list is shown under that is a
 * different one is the one it waits for (an action that does not change the
 * address, `stay`, waits at this one). It survives the short unmount, is served
 * by the first mount under that address, and is dropped as soon as the list is
 * shown under any other address.
 */
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { useLocation } from "react-router";

/** A request: what to focus, where, and where the focus was when it was made. */
interface Request {
  /** The target, in the list's own words. */
  target: string;
  /** The element that had focus when the action was taken; null for none. */
  from: Element | null;
  /** The address the action was taken at. */
  at: string;
  /** The action does not change the address: it is served at `at`. */
  stay: boolean;
  /** The address the action led to, once the list has been shown under one; null before. */
  arrived: string | null;
}

/** The requests waiting, by the key of the list that will take them. */
const waiting = new Map<string, Request>();

/** Counts the changes, so a list that is already on screen can react to a new request. */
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

/** Options of a request. */
export interface RequestOptions {
  /** The action does not change the address (a retry); the request is served where it was made. */
  stay?: boolean;
}

/**
 * Asks the list under `key` to focus `target` after the action just taken at
 * `at`. A newer request for the same key replaces the older one.
 *
 * @param key Names the list.
 * @param target What the list should focus, in the list's own words.
 * @param at The address (path and query) the action is taken at.
 * @param options Whether the action leaves the address as it is.
 */
export function requestListFocusAt(
  key: string,
  target: string,
  at: string,
  options: RequestOptions = {},
): void {
  const active = typeof document === "undefined" ? null : document.activeElement;
  waiting.set(key, {
    target,
    from: active === document.body ? null : active,
    at,
    stay: options.stay === true,
    arrived: null,
  });
  changed();
}

/**
 * The function that asks for focus from where the page is now: it reads the
 * address when called, so a handler never holds a stale one.
 *
 * @param key Names the list.
 */
export function useRequestListFocus(
  key: string,
): (target: string, options?: RequestOptions) => void {
  const { pathname, search } = useLocation();
  const at = useRef(`${pathname}${search}`);
  at.current = `${pathname}${search}`;
  return useCallback(
    (target, options) => {
      requestListFocusAt(key, target, at.current, options);
    },
    [key],
  );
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

/**
 * Reads the request for `key` without taking it.
 *
 * @param key Names the list.
 * @returns The target, or null when nothing was asked.
 */
export function peekListFocus(key: string): string | null {
  return waiting.get(key)?.target ?? null;
}

/** Drops the request for `key`, when nobody can serve it any more. */
export function dropListFocus(key: string): void {
  waiting.delete(key);
}

/** Forgets every request; for a session that ends and for tests. */
export function clearListFocus(): void {
  waiting.clear();
  changed();
}

/**
 * Tells the request for `key` which address the list is shown under, and drops
 * it when that is not the address it waits for.
 *
 * @returns Whether the request is for this address now.
 */
function observe(key: string, url: string): boolean {
  const request = waiting.get(key);
  if (request === undefined) return false;
  if (request.stay) {
    if (url === request.at) return true;
    waiting.delete(key);
    return false;
  }
  if (request.arrived === null && url !== request.at) request.arrived = url;
  if (request.arrived === null) return false;
  if (request.arrived === url) return true;
  waiting.delete(key);
  return false;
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
}

/**
 * Focuses what the list was asked to. Every part of a list that has focus
 * targets calls this with the targets it accepts: a request is taken, and
 * deleted, only by a part that accepts it, so another part never throws a
 * request away. A list that is on screen reacts to a new request at once; one
 * that mounts later (the page goes down and up when the address changes) takes
 * the request then, if it is shown under the address the action led to. While
 * `ready` is false the request waits, so the rows of the page being left are
 * never what it finds; once ready, a target that is not on screen is dropped.
 */
export function useRestoreListFocus({
  key,
  accepts,
  find,
  ready = true,
}: RestoreListFocusOptions): void {
  const requests = useSyncExternalStore(subscribe, snapshot);
  const { pathname, search } = useLocation();
  const url = `${pathname}${search}`;

  useEffect(() => {
    const here = observe(key, url);
    if (!here || !ready) return;
    const target = peekListFocus(key);
    if (target === null || !accepts(target)) return;
    const mine = focusIsStillHis(key);
    dropListFocus(key);
    if (mine) find(target)?.focus();
  }, [key, url, accepts, find, ready, requests]);
}
