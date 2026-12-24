/**
 * The browser's history and the workspace tabs (tab-history-back system-design
 * §主人記在哪裡, §守門, §寫主人): the only file of the shell that touches
 * `window.history` and `popstate`; an invitation link marks its own entry
 * (features/auth/task-invitation), and both keep what the other wrote. Every entry carries, beside the router's own fields, the id
 * of the tab it belongs to, so that Back and Forward can tell an entry of the
 * active tab from one that another tab, a closed tab or a page outside the
 * shell left behind. The id is random and says nothing else; it never stands
 * for permission.
 */
import { useLayoutEffect } from "react";
import type { createBrowserRouter, Location } from "react-router";

import {
  findTab,
  getWorkspaceTabsSnapshot,
  ownsEntry,
  pageStays,
  readWorkspaceTabDeclaration,
  type WorkspaceTab,
  type WorkspaceTabsState,
} from "@/features/app-shell";
import { isRecord } from "@/lib/type-guards";

/** The field on an entry's state; the router keeps to `usr`, `key` and `idx`. */
const TAB_ID = "tabId";

/*
 * `watching` and `guard` belong to the module because the browser has one
 * history: the product makes one router per page load, in main.tsx, and only
 * createAppRouter calls watchTabHistory. During development a change of this
 * file or of the router reloads the whole page, as nothing between them and
 * main.tsx accepts hot updates, so no older listener is left behind.
 */

/** Whether the browser's history is this app's: its router was made after the watch began. */
let watching = false;

/** What the shell on screen gives the guard. */
interface Guard {
  /** The signed-in account the tabs are for. */
  ownerId: string;
  /** The active page's last scroll position, as the shell keeps it. */
  liveScrollY: { current: number };
  /** Whether a plain click on a sidebar link leads to this address, which may open a tab of its own. */
  isSidebarTarget: (url: string) => boolean;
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

/** The tabs of the shell on screen and the active one; null while the shell has no say. */
function onScreen(): (Guard & { state: WorkspaceTabsState; active: WorkspaceTab }) | null {
  if (guard === null) return null;
  const { state, singleTab, ownerId } = getWorkspaceTabsSnapshot();
  const active = findTab(state, state.activeId);
  if (singleTab || ownerId !== guard.ownerId || active === undefined) return null;
  return { ...guard, state, active };
}

/**
 * Back or Forward arrived at an entry. One the active tab may not go to never
 * reaches the router: the entry becomes the active tab's own address, and the
 * page, its focus and everything typed stay as they are. The browser may have
 * scrolled to where the entry was left, so the shell's position is put back.
 */
function onPopState(event: PopStateEvent): void {
  const shown = onScreen();
  if (shown === null) return;
  const { state, active, liveScrollY } = shown;
  if (ownsEntry(state, currentUrl(), currentOwner())) return;

  event.stopImmediatePropagation();
  const y = liveScrollY.current;
  try {
    const entry = { ...currentState(), usr: null, [TAB_ID]: active.id };
    window.history.replaceState(entry, "", active.url);
  } catch {
    // Refused: only the address bar is the entry's until the next navigation. The
    // router would be refused too, and could then not draw the page at all.
  }
  requestAnimationFrame(() => {
    window.scrollTo(0, y);
  });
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

/**
 * Gives an entry its owner in the same step that writes it, when it is certain
 * that the step does no more than move the active tab, which is what
 * `pageStays` says: the router tells its subscribers right after writing,
 * before the browser can hear of a Back. Every other owner is known only once
 * the shell has judged the arrival; until then the entry is nobody's
 * (tab-history-back system-design §誰寫主人).
 *
 * @param router The app's router, just made.
 */
export function ownNewEntries(router: ReturnType<typeof createBrowserRouter>): void {
  router.subscribe(({ location, matches, historyAction }) => {
    const shown = onScreen();
    const declaration = readWorkspaceTabDeclaration(
      matches.map(({ route }): unknown => route.handle),
    );
    if (shown === null || declaration === null) return;
    const { state, active, isSidebarTarget } = shown;
    const params = matches[matches.length - 1]?.params ?? {};
    const url = location.pathname + location.search;
    const certain = pageStays({
      state,
      arrival: { url, declaration, params },
      pageTabId: active.id,
      sidebarLink: isSidebarTarget(url),
      navigationType: historyAction,
    });
    if (certain) markEntry(location, active.id);
  });
}

/** Keeps Back and Forward inside the active tab while the shell of `ownerId` is on screen. */
export function useTabHistoryGuard(
  ownerId: string | null,
  liveScrollY: { current: number },
  isSidebarTarget: (url: string) => boolean,
): void {
  useLayoutEffect(() => {
    if (ownerId === null) return;
    const mine: Guard = { ownerId, liveScrollY, isSidebarTarget };
    guard = mine;
    return () => {
      if (guard === mine) guard = null;
    };
  }, [ownerId, liveScrollY, isSidebarTarget]);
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
