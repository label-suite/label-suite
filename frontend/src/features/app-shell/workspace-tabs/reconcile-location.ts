/**
 * What a location change means for the tabs (workspace-tabs design D3). The
 * shell calls this on its first judgement after mounting and on every
 * location change, then applies the result: the new state, a replace
 * navigation when one is needed, and the notice to show.
 */
import { isSameParamsTab, pathOf } from "./identity";
import { arriveAt, findSameTab, openOrSwitch, type Arrival, type OpenOutcome } from "./open-tab";
import {
  displayFor,
  findTab,
  taskIdFor,
  withActive,
  withFresh,
  type ModelContext,
  type WorkspaceTab,
  type WorkspaceTabsState,
} from "./tab-model";

/** The notices the tab layer shows (clarification D1); eviction shows none (D3). */
export type TabNotice = "switchedToExisting" | "capBlocked";

/** React Router's navigation types. */
export type NavigationKind = "POP" | "PUSH" | "REPLACE";

/** What reconcileLocation reads. */
export interface ReconcileInput {
  /** The tabs before this location. */
  state: WorkspaceTabsState;
  /** The new location with its declaration and params. */
  arrival: Arrival;
  /** How the location was reached. */
  navigationType: NavigationKind;
  /** This shell instance has not judged any location yet. */
  firstInMount: boolean;
  /** The URL the tab layer itself navigated to, or null. */
  expectedUrl: string | null;
  /** Storage is unavailable: one tab only (design D1). */
  singleTab?: boolean;
  /**
   * The location was reached by a plain click on a sidebar link, which opens
   * or switches by the identity rule even on the active tab's path
   * (07-02 §開啟頁籤與去重 第 1 條); left out, a change of query on that
   * path is the page's own (第 4 條).
   */
  sidebarLink?: boolean;
  /**
   * The tab the history entry arrived at belongs to; null or left out when it
   * is not known. It counts only for Back and Forward (tab-history-back
   * system-design §判斷).
   */
  entryTabId?: string | null;
}

/** What to do. */
export interface ReconcileResult {
  /** Which row applied: nothing, mark active, update, switch, open, refuse, or go back. */
  action: "none" | "sync" | "update" | "switch" | "open" | "block" | "redirect";
  /** The tabs after this location. */
  state: WorkspaceTabsState;
  /** Replace-navigate here, or null. */
  navigateTo: string | null;
  /** The notice to show, or null. */
  notice: TabNotice | null;
}

function fromOpen(outcome: OpenOutcome, silentSwitch: boolean): ReconcileResult {
  if (outcome.type === "opened") {
    return {
      action: "open",
      state: withFresh(outcome.state, outcome.tabId),
      navigateTo: null,
      notice: null,
    };
  }
  if (outcome.type === "blocked") {
    return {
      action: "block",
      state: outcome.state,
      navigateTo: outcome.navigateTo,
      notice: "capBlocked",
    };
  }
  return {
    action: "switch",
    state: outcome.state,
    navigateTo: outcome.navigateTo,
    notice: silentSwitch ? null : "switchedToExisting",
  };
}

/**
 * Whether the location is still the active tab's page: the same identity when
 * it is told apart by named params, whose task may be in the query, and the
 * same path otherwise (workspace-tab-content design D4).
 */
function staysOnPage(active: WorkspaceTab, arrival: Arrival): boolean {
  return typeof arrival.declaration.identity === "string"
    ? pathOf(arrival.url) === pathOf(active.url)
    : isSameParamsTab(active, arrival.declaration, arrival.url);
}

/**
 * Row 1: the open rule. A whole page load that lands on an open page told
 * apart by named params counts as just opened, so the page can leave when it
 * cannot be entered (workspace-tab-content design D5); a judgement made only
 * because no tab is active does not.
 */
function firstJudgement(input: ReconcileInput, context: ModelContext): ReconcileResult {
  const { arrival } = input;
  const outcome = openOrSwitch(input.state, arrival, context, {
    singleTab: input.singleTab === true,
  });
  const result = fromOpen(outcome, true);
  const arrived =
    input.firstInMount &&
    outcome.type === "switched" &&
    typeof arrival.declaration.identity !== "string";
  return arrived ? { ...result, state: withFresh(result.state, outcome.tabId) } : result;
}

/** Row 3: the active tab's page with other content. */
function withinActivePath(
  input: ReconcileInput,
  activeId: string,
  context: ModelContext,
): ReconcileResult {
  const { state, arrival } = input;
  const display = displayFor(arrival.declaration, arrival.url);
  const other = findSameTab(state, display, arrival.url, activeId);
  if (other !== undefined) {
    return {
      action: "switch",
      state: withActive(state, other.id, context.now),
      navigateTo: other.url === arrival.url ? null : other.url,
      notice: "switchedToExisting",
    };
  }
  const tabs = state.tabs.map((each) => (each.id === activeId ? arriveAt(each, arrival) : each));
  return { action: "update", state: { ...state, tabs }, navigateTo: null, notice: null };
}

/**
 * Whether Back or Forward arrived at an entry known not to be the active
 * tab's. The shell handles such an entry before the router hears of it; this
 * is the second line, which keeps the tab from being rewritten.
 */
function entersOthersHistory({
  state,
  arrival,
  navigationType,
  singleTab,
  entryTabId = null,
}: ReconcileInput): boolean {
  if (navigationType !== "POP" || singleTab === true || entryTabId === null) return false;
  return !ownsEntry(state, arrival, entryTabId);
}

/**
 * Decides one location change (design D3, rows in order):
 * 1. the first judgement of this mount, or no active tab: the open rule;
 * 2. the tab layer's own navigation: mark that tab active;
 * 3. the active tab's page with another query, unless a sidebar link was
 *    followed: update it, or switch on a clash; but Back or Forward to an
 *    entry the active tab does not own goes back to the active tab;
 * 4. a POP to another page: go back to the active tab;
 * 5. anything else: the open rule.
 */
export function reconcileLocation(input: ReconcileInput, context: ModelContext): ReconcileResult {
  const { state, arrival } = input;
  const options = { singleTab: input.singleTab === true };
  const active = findTab(state, state.activeId);
  if (input.firstInMount || active === undefined) {
    return firstJudgement(input, context);
  }
  if (input.expectedUrl !== null && input.expectedUrl === arrival.url) {
    const target = state.tabs.find((each) => each.url === arrival.url);
    if (target !== undefined) {
      return {
        action: "sync",
        state: withActive(state, target.id, context.now),
        navigateTo: null,
        notice: null,
      };
    }
  }
  if (arrival.url === active.url) {
    return { action: "none", state, navigateTo: null, notice: null };
  }
  if (entersOthersHistory(input)) {
    return { action: "redirect", state, navigateTo: active.url, notice: null };
  }
  if (staysOnPage(active, arrival) && input.sidebarLink !== true) {
    return withinActivePath(input, active.id, context);
  }
  // In the single-tab mode there is no other tab to protect: a POP opens like any page change.
  if (input.navigationType === "POP" && input.singleTab !== true) {
    return { action: "redirect", state, navigateTo: active.url, notice: null };
  }
  return fromOpen(openOrSwitch(state, arrival, context, options), true);
}

/**
 * Whether the location is `tab`'s own page with, at most, another view: the
 * same identity when it is told apart by named params, and the same path and
 * task otherwise. The task is read from both addresses; a route parameter is
 * the same on the same path.
 */
function isOwnPage(tab: WorkspaceTab, { url, declaration, params }: Arrival): boolean {
  if (typeof declaration.identity !== "string") return isSameParamsTab(tab, declaration, url);
  return (
    pathOf(url) === pathOf(tab.url) &&
    taskIdFor(declaration, params, url) === taskIdFor(declaration, params, tab.url)
  );
}

/**
 * Whether Back or Forward may take the active tab to the entry arrived at,
 * which belongs to tab `entryTabId` (tab-history-back system-design §規則):
 * the entry is the active tab's own, and no other tab stands at that view
 * state now. An entry without an owner is one the shell had no time to mark,
 * or a page outside the shell: it counts as the active tab's when it is that
 * tab's page. At the active tab's own address there is nothing to change, and
 * without an active tab the open rule decides.
 */
export function ownsEntry(
  state: WorkspaceTabsState,
  arrival: Arrival,
  entryTabId: string | null,
): boolean {
  const { url } = arrival;
  const active = findTab(state, state.activeId);
  if (active === undefined || active.url === url) return true;
  const own = entryTabId === null ? isOwnPage(active, arrival) : entryTabId === active.id;
  return own && findSameTab(state, active.display, url, active.id) === undefined;
}

/** What {@link pageStays} reads. */
export interface PageStaysInput {
  /** The tabs, which may not have taken the new location yet. */
  state: WorkspaceTabsState;
  /** The location now, with its declaration and params. */
  arrival: Arrival;
  /**
   * The tab the page on screen belongs to since the last judgement; null
   * while the tab layer still has to navigate itself.
   */
  pageTabId: string | null;
  /** The location was reached by a plain click on a sidebar link. */
  sidebarLink: boolean;
  /** How the location was reached. */
  navigationType: NavigationKind;
}

/**
 * Whether the page may be drawn at this location, judged or not
 * (list-page-stays-mounted system-design §一條規則). At the active tab's own
 * address it always may. At another one it stays only when reconcileLocation
 * is sure to do no more than rewrite the tab the page belongs to: the same
 * tab, path and task, no other tab open at that view state, no sidebar link,
 * and no blocked screen, which has to be checked anew. A page told apart by
 * named params (workspace-tab-content design D1) keeps its blocked screen while it
 * replaces its own address: refused at the next item, it goes back to the one
 * it came from, which is not a person asking again.
 */
export function pageStays({
  state,
  arrival,
  pageTabId,
  sidebarLink,
  navigationType,
}: PageStaysInput): boolean {
  const { url, declaration } = arrival;
  const active = findTab(state, state.activeId);
  if (active === undefined) return false;
  if (active.url === url) return true;
  if (pageTabId !== active.id || sidebarLink) return false;
  const blocked = state.blockedIds.includes(active.id);
  if (typeof declaration.identity !== "string") {
    const asked = blocked && navigationType !== "REPLACE";
    return !asked && isOwnPage(active, arrival);
  }
  return (
    !blocked &&
    isOwnPage(active, arrival) &&
    findSameTab(state, displayFor(declaration, url), url, active.id) === undefined
  );
}
