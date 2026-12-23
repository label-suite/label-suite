/**
 * Small updates to one tab (workspace-tabs design D1, D4, D7): switching to
 * it, its unsaved flag, its blocked and "just opened" marks, its reported task
 * name and its remembered scroll position. Each returns a new state and leaves the others
 * as they were; an unknown id changes nothing.
 */
import { findTab, withActive, type WorkspaceTabsState } from "./tab-model";

/** What a page reports about its task name: the name, or that it cannot find it. */
export type TaskNameReport = { name: string } | "unavailable";

function updateTab(
  state: WorkspaceTabsState,
  id: string,
  change: (tab: WorkspaceTabsState["tabs"][number]) => WorkspaceTabsState["tabs"][number],
): WorkspaceTabsState {
  if (findTab(state, id) === undefined) return state;
  return { ...state, tabs: state.tabs.map((each) => (each.id === id ? change(each) : each)) };
}

/** The user switches to tab `id`; navigate to the returned URL with replace. */
export function activateTab(
  state: WorkspaceTabsState,
  id: string,
  now: number,
): { state: WorkspaceTabsState; navigateTo: string | null } {
  const tab = findTab(state, id);
  if (tab === undefined) return { state, navigateTo: null };
  return {
    state: withActive(state, id, now),
    navigateTo: state.activeId === id ? null : tab.url,
  };
}

/** Sets or clears the unsaved flag; the flag stays until the page itself clears it. */
export function setUnsaved(
  state: WorkspaceTabsState,
  id: string,
  unsaved: boolean,
): WorkspaceTabsState {
  return updateTab(state, id, (tab) => (tab.unsaved === unsaved ? tab : { ...tab, unsaved }));
}

/**
 * Marks the tab as showing (or no longer showing) the blocked screen. A
 * blocked tab closes without confirmation when the user closes it; its
 * unsaved flag is kept, so eviction and close-all still protect it (design D4).
 */
export function setBlocked(
  state: WorkspaceTabsState,
  id: string,
  blocked: boolean,
): WorkspaceTabsState {
  if (findTab(state, id) === undefined || state.blockedIds.includes(id) === blocked) return state;
  const blockedIds = blocked
    ? [...state.blockedIds, id]
    : state.blockedIds.filter((each) => each !== id);
  return { ...state, blockedIds };
}

/**
 * Records the task name a page reported. "unavailable" keeps the name
 * recorded earlier, which the title falls back to (spec 07-02 §頁籤的標題 第 6 條).
 */
export function setTaskName(
  state: WorkspaceTabsState,
  id: string,
  report: TaskNameReport,
): WorkspaceTabsState {
  if (report === "unavailable") return state;
  const taskName = report.name;
  return updateTab(state, id, (tab) => (tab.taskName === taskName ? tab : { ...tab, taskName }));
}

/** Remembers the window scroll position of the tab being left (design D7). */
export function rememberScroll(
  state: WorkspaceTabsState,
  id: string,
  scrollY: number,
): WorkspaceTabsState {
  return updateTab(state, id, (tab) => (tab.scrollY === scrollY ? tab : { ...tab, scrollY }));
}

/**
 * Takes the "just opened" mark off tab `id`: its page has a final result, or
 * the user went to another tab, after which coming back is not an arrival
 * (workspace-tab-content design D5).
 */
export function clearFresh(state: WorkspaceTabsState, id: string): WorkspaceTabsState {
  if (!state.freshIds.includes(id)) return state;
  return { ...state, freshIds: state.freshIds.filter((each) => each !== id) };
}
