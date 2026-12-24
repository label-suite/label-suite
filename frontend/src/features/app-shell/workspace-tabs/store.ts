/**
 * The workspace-tab store (workspace-tabs design D1, D4): module-level state
 * read through `subscribe` / `getSnapshot` (React reads it with
 * useSyncExternalStore), copied to this browser tab's sessionStorage on every
 * commit. No store library. When sessionStorage throws on read or write, the
 * store falls back to the single-tab mode: only the current page as one tab,
 * no recently closed list, and no error shown.
 *
 * It also holds the four page-facing reports (design D4), which act on the
 * active tab: the page reporting is the one on screen, and the fresh and
 * blocked marks a page reads and clears for its own tab
 * (profile-permission-narrowing design D11).
 */
import { useSyncExternalStore } from "react";

import { parseWorkspaceTabs, serializeWorkspaceTabs } from "./serialization";
import { clearFresh, setBlocked, setTaskName, setUnsaved, type TaskNameReport } from "./tab-flags";
import {
  emptyWorkspaceTabs,
  findTab,
  withoutTabs,
  type WorkspaceTab,
  type WorkspaceTabsState,
} from "./tab-model";

/** The sessionStorage key of the stored copy. */
export const WORKSPACE_TABS_STORAGE_KEY = "labelsuite.workspaceTabs";

/** What the store hands to readers. */
export interface WorkspaceTabsSnapshot {
  /** The tabs. */
  state: WorkspaceTabsState;
  /** Storage is unavailable, so only one tab is kept. */
  singleTab: boolean;
  /** Whose tabs these are, or null before loading and after clearing. */
  ownerId: string | null;
}

/** A page's own "ask the user, resolve whether to discard" confirmation. */
export type UnsavedConfirm = () => Promise<boolean>;

let snapshot: WorkspaceTabsSnapshot = {
  state: emptyWorkspaceTabs,
  singleTab: false,
  ownerId: null,
};
const listeners = new Set<() => void>();
const confirms = new Map<string, UnsavedConfirm>();

function publish(next: WorkspaceTabsSnapshot): void {
  snapshot = next;
  for (const listener of listeners) listener();
}

/** Only the active tab, and no recently closed list. */
function singleTabOf(state: WorkspaceTabsState): WorkspaceTabsState {
  const active = findTab(state, state.activeId) ?? state.tabs[0];
  if (active === undefined) return emptyWorkspaceTabs;
  return {
    tabs: [active],
    activeId: active.id,
    recentlyClosed: [],
    blockedIds: state.blockedIds.filter((id) => id === active.id),
    freshIds: state.freshIds.filter((id) => id === active.id),
  };
}

/** The current snapshot; the same object until the next change. */
export function getWorkspaceTabsSnapshot(): WorkspaceTabsSnapshot {
  return snapshot;
}

/** Calls `listener` after every change; returns the unsubscribe. */
export function subscribeWorkspaceTabs(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The current snapshot, re-rendering on every change. */
export function useWorkspaceTabsSnapshot(): WorkspaceTabsSnapshot {
  return useSyncExternalStore(subscribeWorkspaceTabs, getWorkspaceTabsSnapshot);
}

/**
 * Loads the stored copy for the signed-in `ownerId`. Another owner's copy,
 * an unreadable one, or none reads as empty; storage that throws switches
 * to the single-tab mode.
 *
 * @returns The tabs another owner had left, which are dropped.
 */
export function loadWorkspaceTabs(ownerId: string): readonly WorkspaceTab[] {
  confirms.clear();
  try {
    const restored = parseWorkspaceTabs(window.sessionStorage.getItem(WORKSPACE_TABS_STORAGE_KEY));
    const own = restored?.ownerId === ownerId;
    publish({ state: own ? restored.state : emptyWorkspaceTabs, singleTab: false, ownerId });
    return own ? [] : (restored?.state.tabs ?? []);
  } catch {
    publish({ state: emptyWorkspaceTabs, singleTab: true, ownerId });
    return [];
  }
}

/** Replaces the tabs with `next` and writes the stored copy. */
export function commitWorkspaceTabs(next: WorkspaceTabsState): void {
  const { singleTab, ownerId } = snapshot;
  if (singleTab) {
    publish({ ...snapshot, state: singleTabOf(next) });
    return;
  }
  try {
    if (ownerId !== null) {
      window.sessionStorage.setItem(
        WORKSPACE_TABS_STORAGE_KEY,
        serializeWorkspaceTabs(next, ownerId),
      );
    }
    publish({ ...snapshot, state: next });
  } catch {
    publish({ ...snapshot, state: singleTabOf(next), singleTab: true });
  }
}

/**
 * Forgets every tab, scroll position, recently closed entry and the owner,
 * in memory and in storage (design D10). Safe to call repeatedly.
 */
export function clearWorkspaceTabs(): void {
  confirms.clear();
  try {
    window.sessionStorage.removeItem(WORKSPACE_TABS_STORAGE_KEY);
  } catch {
    // Storage refused: there is no stored copy to remove.
  }
  if (snapshot.state === emptyWorkspaceTabs && snapshot.ownerId === null) return;
  publish({ ...snapshot, state: emptyWorkspaceTabs, ownerId: null });
}

/** Applies `change` to the active tab and commits, when there is one. */
function changeActive(change: (state: WorkspaceTabsState, id: string) => WorkspaceTabsState): void {
  const { state } = snapshot;
  if (state.activeId === null) return;
  const next = change(state, state.activeId);
  if (next !== state) commitWorkspaceTabs(next);
}

/** The page reports its task name, or "unavailable" to keep the recorded one. */
export function reportTaskName(report: TaskNameReport): void {
  changeActive((state, id) => setTaskName(state, id, report));
}

/** The page sets or clears its unsaved flag; unmounting does not clear it. */
export function reportUnsaved(unsaved: boolean): void {
  changeActive((state, id) => setUnsaved(state, id, unsaved));
}

/** The page shows (true) or stops showing (false) the blocked screen. */
export function reportBlocked(blocked: boolean): void {
  changeActive((state, id) => setBlocked(state, id, blocked));
}

/** The page's first final result arrived: the active tab no longer counts as freshly opened. */
export function consumeFresh(id: string): void {
  const { state } = snapshot;
  const next = clearFresh(state, id);
  if (next !== state) commitWorkspaceTabs(next);
}

/**
 * Drops tab `id` because its page cannot be entered: no entry on the
 * recently closed list, and its fresh and blocked marks go with it. When it
 * was the active tab nothing is active until the next location is judged.
 */
export function removeTab(id: string): void {
  const { state } = snapshot;
  if (findTab(state, id) === undefined) return;
  const next = withoutTabs(state, [id]);
  commitWorkspaceTabs(state.activeId === id ? { ...next, activeId: null } : next);
}

/** Whether the active tab was freshly opened and its page has no final result yet. */
export function useActiveTabFresh(): boolean {
  const { state } = useWorkspaceTabsSnapshot();
  return state.activeId !== null && state.freshIds.includes(state.activeId);
}

/** Whether the active tab's page last stopped on the blocked screen. */
export function useActiveTabBlocked(): boolean {
  const { state } = useWorkspaceTabsSnapshot();
  return state.activeId !== null && state.blockedIds.includes(state.activeId);
}

/**
 * The page registers its own confirmation for the active tab; call the
 * returned function on unmount to unregister.
 */
export function registerUnsavedConfirm(confirm: UnsavedConfirm): () => void {
  const id = snapshot.state.activeId;
  if (id === null) return () => undefined;
  confirms.set(id, confirm);
  // A new snapshot, so the shell waiting to close this tab hears of it (design D4).
  publish({ ...snapshot });
  return () => {
    if (confirms.get(id) !== confirm) return;
    confirms.delete(id);
    publish({ ...snapshot });
  };
}

/** The confirmation tab `id`'s page registered, if any. */
export function unsavedConfirmFor(id: string): UnsavedConfirm | undefined {
  return confirms.get(id);
}
