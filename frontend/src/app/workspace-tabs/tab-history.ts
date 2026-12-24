/**
 * The browser's history and the workspace tabs (tab-history-back system-design
 * §主人記在哪裡, §守門, §寫主人): the only file that touches `window.history`
 * and `popstate`. Every entry carries, beside the router's own fields, the id
 * of the tab it belongs to, so that Back and Forward can tell an entry of the
 * active tab from one that another tab, a closed tab or a page outside the
 * shell left behind. The id is random and says nothing else; it never stands
 * for permission.
 */
import { useLayoutEffect } from "react";
import type { Location } from "react-router";

import { findTab, getWorkspaceTabsSnapshot, ownsEntry } from "@/features/app-shell";
import { isRecord } from "@/lib/type-guards";

/** The field on an entry's state; the router keeps to `usr`, `key` and `idx`. */
const TAB_ID = "tabId";

/** Whether the browser's history is this app's: its router was made after the watch began. */
let watching = false;

/** What the shell on screen gives the guard. */
interface Guard {
  /** The signed-in account the tabs are for. */
  ownerId: string;
  /** The active page's last scroll position, as the shell keeps it. */
  liveScrollY: { current: number };
}

/** Set while the shell is on screen; without it Back and Forward are the router's alone. */
let guard: Guard | null = null;

/** The current entry's state; empty when the browser has none. */
function currentState(): Record<string, unknown> {
  const state: unknown = window.history.state;
  return isRecord(state) ? state : {};
}

/** The current entry's path and query. */
function currentUrl(): string {
  return window.location.pathname + window.location.search;
}

/** The tab the current entry belongs to, or null. */
function currentOwner(): string | null {
  const tabId = currentState()[TAB_ID];
  return typeof tabId === "string" ? tabId : null;
}

/**
 * Whether `location` is the browser's current entry. A memory router's
 * locations are not, though their first key is `default` too; an entry made by
 * a page load has no key, which the router reads as `default`.
 */
function isCurrentEntry(location: Location): boolean {
  const { key = "default" } = currentState();
  return watching && key === location.key && currentUrl() === location.pathname + location.search;
}

/** How many frames {@link holdScroll} looks at; one is not enough on a busy page. */
const HELD_FRAMES = 3;

/** The position being held and the frames left; a second press must not take the browser's for the page's. */
let held: { y: number; frames: number; tabId: string } | null = null;

/** Looks at the position once a frame until the hold is over. */
function keepHolding(): void {
  requestAnimationFrame(() => {
    if (held === null) return;
    // Another tab came on screen meanwhile: its position is the shell's business.
    if (getWorkspaceTabsSnapshot().state.activeId !== held.tabId) {
      held = null;
      return;
    }
    if (window.scrollY !== held.y) window.scrollTo(0, held.y);
    held.frames -= 1;
    if (held.frames > 0) keepHolding();
    else held = null;
  });
}

/**
 * Keeps the page at `y`. After telling of an entry, the browser puts back the
 * position that entry was left at, in a task of its own: mostly before the
 * next frame, sometimes just after it.
 */
function holdScroll(y: number, tabId: string): void {
  if (held?.tabId === tabId) {
    held.frames = HELD_FRAMES;
    return;
  }
  const looking = held !== null;
  held = { y, frames: HELD_FRAMES, tabId };
  if (!looking) keepHolding();
}

/**
 * Back or Forward arrived at an entry. One the active tab may not go to never
 * reaches the router: the entry becomes the active tab's own address, and the
 * page, its focus, its scroll position and everything typed stay as they are.
 */
function onPopState(event: PopStateEvent): void {
  if (guard === null) return;
  const { ownerId, liveScrollY } = guard;
  const { state, singleTab, ownerId: tabsOf } = getWorkspaceTabsSnapshot();
  const active = findTab(state, state.activeId);
  if (singleTab || tabsOf !== ownerId || active === undefined) return;
  if (ownsEntry(state, currentUrl(), currentOwner())) return;

  event.stopImmediatePropagation();
  holdScroll(liveScrollY.current, active.id);
  try {
    const entry = { ...currentState(), usr: null, [TAB_ID]: active.id };
    window.history.replaceState(entry, "", active.url);
  } catch {
    // Refused: only the address bar is the entry's until the next navigation. The
    // router would be refused too, and could then not draw the page at all.
  }
}

/**
 * Watches Back and Forward from now on, once. Call it before the router is
 * made: the browser tells listeners in the order they came, and only the first
 * can keep the router from hearing of an entry.
 */
export function watchTabHistory(): void {
  if (watching) return;
  watching = true;
  window.addEventListener("popstate", onPopState);
}

/** Keeps Back and Forward inside the active tab while the shell of `ownerId` is on screen. */
export function useTabHistoryGuard(ownerId: string | null, liveScrollY: { current: number }): void {
  useLayoutEffect(() => {
    if (ownerId === null) return;
    const mine: Guard = { ownerId, liveScrollY };
    guard = mine;
    return () => {
      if (guard === mine) guard = null;
    };
  }, [ownerId, liveScrollY]);
}

/** The tab the entry at `location` belongs to; null when it has none or is not the current entry. */
export function readEntryTab(location: Location): string | null {
  return isCurrentEntry(location) ? currentOwner() : null;
}

/**
 * Gives the entry at `location` to `tabId`. Nothing happens when it is not the
 * current entry, has that owner already, or the browser refuses the write
 * (WebKit limits how many it takes): the entry then counts as nobody's.
 */
export function markEntry(location: Location, tabId: string): void {
  if (!isCurrentEntry(location) || currentOwner() === tabId) return;
  try {
    window.history.replaceState({ ...currentState(), [TAB_ID]: tabId }, "");
  } catch {
    // Without an owner the entry never rewrites a tab, which is all it is for.
  }
}
