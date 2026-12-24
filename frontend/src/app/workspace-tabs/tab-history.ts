/**
 * The browser's history and the workspace tabs (tab-history-back system-design
 * §主人記在哪裡, §守門, §寫主人): the only file that touches `window.history`
 * and `popstate`. Every entry carries, beside the router's own fields, the id
 * of the tab it belongs to, so that Back and Forward can tell an entry of the
 * active tab from one that another tab, a closed tab or a page outside the
 * shell left behind. The id is random and says nothing else; it never stands
 * for permission.
 */
import type { Location } from "react-router";

import { isRecord } from "@/lib/type-guards";

/** The field on an entry's state; the router keeps to `usr`, `key` and `idx`. */
const TAB_ID = "tabId";

/** Whether the browser's history is this app's: its router was made after the watch began. */
let watching = false;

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

/** Watches Back and Forward from now on, once; call it before the router is made. */
export function watchTabHistory(): void {
  watching = true;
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
