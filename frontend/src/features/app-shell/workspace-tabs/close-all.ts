/**
 * Close all (workspace-tabs design D4, D6; spec 07-02 §全部關閉): every tab
 * without unsaved changes closes with no confirmation, left to right, onto
 * the recently closed list; tabs with unsaved changes stay, blocked or not,
 * and are counted. When the active tab closes, the leftmost kept tab becomes
 * active and takes focus.
 */
import {
  findTab,
  pushClosed,
  toClosed,
  withActive,
  withoutTabs,
  type FocusTarget,
  type ModelContext,
  type WorkspaceTabsState,
} from "./tab-model";

/** The result of close all. */
export interface CloseAllResult {
  /** The tabs after it. */
  state: WorkspaceTabsState;
  /** Where focus goes. */
  focus: FocusTarget;
  /** Replace-navigate to the new active tab, or null. */
  navigateTo: string | null;
  /** How many tabs were kept for their unsaved changes. */
  skipped: number;
}

/** Closes every tab without unsaved changes. */
export function closeAll(state: WorkspaceTabsState, context: ModelContext): CloseAllResult {
  const closing = state.tabs.filter((each) => !each.unsaved);
  const kept = state.tabs.filter((each) => each.unsaved);
  const after = pushClosed(
    withoutTabs(
      state,
      closing.map((each) => each.id),
    ),
    closing.map(toClosed),
  );
  const stillActive = findTab(after, state.activeId);
  if (stillActive !== undefined) {
    return {
      state: after,
      focus: { type: "tab", tabId: stillActive.id },
      navigateTo: null,
      skipped: kept.length,
    };
  }
  const first = kept[0];
  if (first === undefined) {
    return {
      state: { ...after, activeId: null },
      focus: { type: "emptyTitle" },
      navigateTo: null,
      skipped: 0,
    };
  }
  return {
    state: withActive(after, first.id, context.now),
    focus: { type: "tab", tabId: first.id },
    navigateTo: first.url,
    skipped: kept.length,
  };
}
