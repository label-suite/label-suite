/**
 * What a location change means for the tabs (workspace-tabs design D3). The
 * shell calls this on its first judgement after mounting and on every
 * location change, then applies the result: the new state, a replace
 * navigation when one is needed, and the notice to show.
 */
import { pathOf } from "./identity";
import { findSameTab, openOrSwitch, type Arrival, type OpenOutcome } from "./open-tab";
import {
  displayFor,
  findTab,
  taskIdFor,
  withActive,
  withFresh,
  type ModelContext,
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

/** Row 3: the active tab's path with another query. */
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
  const taskId = taskIdFor(arrival.declaration, arrival.params, arrival.url);
  const tabs = state.tabs.map((each) =>
    each.id === activeId ? { ...each, url: arrival.url, display, taskId } : each,
  );
  return { action: "update", state: { ...state, tabs }, navigateTo: null, notice: null };
}

/**
 * Decides one location change (design D3, rows in order):
 * 1. the first judgement of this mount, or no active tab: the open rule;
 * 2. the tab layer's own navigation: mark that tab active;
 * 3. the active tab's path with another query, unless a sidebar link was
 *    followed: update it, or switch on a clash;
 * 4. a POP to another path: go back to the active tab;
 * 5. anything else: the open rule.
 */
export function reconcileLocation(input: ReconcileInput, context: ModelContext): ReconcileResult {
  const { state, arrival } = input;
  const options = { singleTab: input.singleTab === true };
  const active = findTab(state, state.activeId);
  if (input.firstInMount || active === undefined) {
    return fromOpen(openOrSwitch(state, arrival, context, options), true);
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
  if (pathOf(arrival.url) === pathOf(active.url) && input.sidebarLink !== true) {
    return withinActivePath(input, active.id, context);
  }
  // In the single-tab mode there is no other tab to protect: a POP opens like any page change.
  if (input.navigationType === "POP" && input.singleTab !== true) {
    return { action: "redirect", state, navigateTo: active.url, notice: null };
  }
  return fromOpen(openOrSwitch(state, arrival, context, options), true);
}
