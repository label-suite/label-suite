/**
 * The open rule (workspace-tabs design D1–D4; spec 07-02 §開啟頁籤與去重,
 * §數量上限與淘汰): a location whose identity is already open switches to that
 * tab; otherwise a new tab goes to the right of the active one. At the cap,
 * the tab that became active longest ago and has no unsaved changes is
 * evicted onto the recently closed list, judged once at this moment; when
 * every tab has unsaved changes, the open is refused. A blocked mark does not
 * count here: only the unsaved flag protects a tab.
 */
import type { WorkspaceTabDeclaration } from "./declaration";
import { identityKey } from "./identity";
import {
  TAB_CAP,
  displayFor,
  findTab,
  pushClosed,
  taskIdFor,
  toClosed,
  withActive,
  withoutTabs,
  type ModelContext,
  type TabDisplay,
  type WorkspaceTab,
  type WorkspaceTabsState,
} from "./tab-model";

/** Where the user arrived: the URL, its route's declaration and the route params. */
export interface Arrival {
  /** Path and query. */
  url: string;
  /** The deepest route's `handle.workspaceTab`. */
  declaration: WorkspaceTabDeclaration;
  /** The matched route's params. */
  params: Readonly<Record<string, string | undefined>>;
}

/** Options of the open rule. */
export interface OpenOptions {
  /** Storage is unavailable: keep only the current page as the one tab (design D1). */
  singleTab?: boolean;
}

/** What the open rule did. */
export type OpenOutcome =
  | {
      type: "switched";
      state: WorkspaceTabsState;
      tabId: string;
      /** Replace-navigate here when the open tab's URL differs from the arrival's. */
      navigateTo: string | null;
    }
  | { type: "opened"; state: WorkspaceTabsState; tabId: string }
  | {
      type: "blocked";
      state: WorkspaceTabsState;
      /** Replace-navigate back to the tab that stays active. */
      navigateTo: string | null;
    };

/** The open tab other than `exceptId` that is the same tab as `display` at `url`. */
export function findSameTab(
  state: WorkspaceTabsState,
  display: TabDisplay,
  url: string,
  exceptId: string | null = null,
): WorkspaceTab | undefined {
  const key = identityKey(display, url);
  return state.tabs.find(
    (each) => each.id !== exceptId && identityKey(each.display, each.url) === key,
  );
}

/** A new tab for `arrival`, active from now. */
export function newTabFrom(arrival: Arrival, context: ModelContext): WorkspaceTab {
  return {
    id: context.createId(),
    url: arrival.url,
    display: displayFor(arrival.declaration, arrival.url),
    taskName: { zh: null, en: null },
    taskId: taskIdFor(arrival.declaration, arrival.params, arrival.url),
    lastActiveAt: context.now,
    unsaved: false,
    scrollY: 0,
  };
}

/** The tab to evict at the cap: longest since active, without unsaved changes. */
function pickEvictee(state: WorkspaceTabsState): WorkspaceTab | undefined {
  return state.tabs
    .filter((each) => !each.unsaved)
    .reduce<WorkspaceTab | undefined>(
      (oldest, each) =>
        oldest === undefined || each.lastActiveAt < oldest.lastActiveAt ? each : oldest,
      undefined,
    );
}

/** The refused open: the active tab (or the most recent one) stays and is navigated back to. */
function refuse(state: WorkspaceTabsState, context: ModelContext): OpenOutcome {
  const active = findTab(state, state.activeId);
  if (active !== undefined) return { type: "blocked", state, navigateTo: active.url };
  const recent = [...state.tabs].sort((a, b) => b.lastActiveAt - a.lastActiveAt)[0];
  if (recent === undefined) return { type: "blocked", state, navigateTo: null };
  return {
    type: "blocked",
    state: withActive(state, recent.id, context.now),
    navigateTo: recent.url,
  };
}

/** Inserts `tab` to the right of the active tab, evicting or refusing at the cap. */
export function insertTab(
  state: WorkspaceTabsState,
  tab: WorkspaceTab,
  context: ModelContext,
  options: OpenOptions = {},
): OpenOutcome {
  if (options.singleTab === true) {
    return {
      type: "opened",
      state: {
        tabs: [tab],
        activeId: tab.id,
        recentlyClosed: [],
        blockedIds: [],
        freshIds: [tab.id],
      },
      tabId: tab.id,
    };
  }
  let room = state;
  if (state.tabs.length >= TAB_CAP) {
    const evictee = pickEvictee(state);
    if (evictee === undefined) return refuse(state, context);
    room = pushClosed(withoutTabs(state, [evictee.id]), [toClosed(evictee)]);
  }
  const activeIndex = room.tabs.findIndex((each) => each.id === room.activeId);
  const at = activeIndex === -1 ? room.tabs.length : activeIndex + 1;
  const tabs = [...room.tabs.slice(0, at), tab, ...room.tabs.slice(at)];
  return { type: "opened", state: { ...room, tabs, activeId: tab.id }, tabId: tab.id };
}

/** Switches to `tab`, navigating to its URL when it differs from `arrivedAt`. */
export function switchTo(
  state: WorkspaceTabsState,
  tab: WorkspaceTab,
  arrivedAt: string | null,
  context: ModelContext,
): OpenOutcome {
  return {
    type: "switched",
    state: withActive(state, tab.id, context.now),
    tabId: tab.id,
    navigateTo: tab.url === arrivedAt ? null : tab.url,
  };
}

/** Applies the open rule to `arrival`. */
export function openOrSwitch(
  state: WorkspaceTabsState,
  arrival: Arrival,
  context: ModelContext,
  options: OpenOptions = {},
): OpenOutcome {
  const display = displayFor(arrival.declaration, arrival.url);
  const open = findSameTab(state, display, arrival.url);
  if (open !== undefined) return switchTo(state, open, arrival.url, context);
  return insertTab(state, newTabFrom(arrival, context), context, options);
}
