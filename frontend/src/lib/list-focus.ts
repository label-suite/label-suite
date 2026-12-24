/**
 * Where focus goes after an action on a list (annotation-list-shell ui-design
 * §狀態管理, §響應式與 a11y). The part that takes the focus is often not the one
 * that was acted on, and picking another task puts up a new page, so the answer
 * to "who gets focus" cannot live in a component; it lives here, in memory only,
 * and is handed over once.
 *
 * A request belongs to the ADDRESS its action leads to, and the action names it
 * when it is taken (`to`, the exact path and query; an action that leaves the
 * address as it is says `stay`). The request waits for the rows of that
 * address, on the page that stays or on a new one, and is dropped as soon as
 * the list is shown under any other address than the one it was made at or the
 * one it waits for. It is also dropped when the window has lost the focus.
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
  /** The address the action leads to; the one it was made at for an action that stays. */
  to: string;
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

/** Where an action leads: to an address it names exactly, or nowhere (a retry). */
export type RequestOptions = { stay: true } | { to: string };

/**
 * Asks the list under `key` to focus `target` after the action just taken at
 * `at`. A newer request for the same key replaces the older one.
 *
 * @param key Names the list.
 * @param target What the list should focus, in the list's own words.
 * @param at The address (path and query) the action is taken at.
 * @param options The exact address (path and query) the action leads to, or `stay`.
 */
export function requestListFocusAt(
  key: string,
  target: string,
  at: string,
  options: RequestOptions,
): void {
  const active = typeof document === "undefined" ? null : document.activeElement;
  waiting.set(key, {
    target,
    from: active === document.body ? null : active,
    at,
    to: "stay" in options ? at : options.to,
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
): (target: string, options: RequestOptions) => void {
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
 * it when that is neither the address it was made at (where the page may still
 * be while the action is under way) nor the one it waits for.
 *
 * @returns Whether the request is for this address now.
 */
function observe(key: string, url: string): boolean {
  const request = waiting.get(key);
  if (request === undefined) return false;
  if (url === request.to) return true;
  if (url !== request.at) waiting.delete(key);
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
 * that mounts later (the page of another task) takes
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
    // The window may have lost the focus (the address bar, another browser tab) while the answer was awaited.
    const mine = document.hasFocus() && focusIsStillHis(key);
    dropListFocus(key);
    if (mine) find(target)?.focus();
  }, [key, url, accepts, find, ready, requests]);
}
