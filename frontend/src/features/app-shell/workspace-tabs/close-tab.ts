/**
 * Closing one tab (workspace-tabs design D4, D6; spec 07-01 §工作頁籤的位置
 * 第 1–4 條, spec 07-02 §關閉與重開, §未儲存保護). The tab layer never draws a
 * confirmation of its own: a tab with unsaved changes is closed only after
 * its page's registered confirmation, which the shell calls between
 * requestClose and closeTab / closeAfterConfirm.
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

/** Options of a close. */
export interface CloseOptions {
  /** Focus was on the closed tab's own close button (keyboard close). */
  closeButtonFocused?: boolean;
}

/** A finished close: the new state, where focus goes and where to navigate. */
export interface CloseResult {
  /** The tabs after the close. */
  state: WorkspaceTabsState;
  /** Where focus goes. */
  focus: FocusTarget;
  /** Replace-navigate to the new active tab, or null when it did not change. */
  navigateTo: string | null;
}

/** What a user's close request needs. */
export type CloseRequest =
  | ({ type: "closed" } & CloseResult)
  /** The active tab has unsaved changes: ask its page, then closeTab on confirm. */
  | { type: "confirm"; tabId: string }
  /**
   * An inactive tab has unsaved changes: switch to it first (navigate with
   * replace), let its page ask, then closeAfterConfirm with `returnToId`.
   */
  | {
      type: "switchThenConfirm";
      state: WorkspaceTabsState;
      tabId: string;
      navigateTo: string;
      returnToId: string | null;
    }
  | { type: "ignored" };

/** Closes tab `id` unconditionally, moving the active tab and focus by spec 07-01. */
export function closeTab(
  state: WorkspaceTabsState,
  id: string,
  context: ModelContext,
  options: CloseOptions = {},
): CloseResult {
  const index = state.tabs.findIndex((each) => each.id === id);
  const tab = state.tabs[index];
  if (tab === undefined) return { state, focus: { type: "none" }, navigateTo: null };
  const remaining = pushClosed(withoutTabs(state, [id]), [toClosed(tab)]);
  if (state.activeId !== id) {
    const focus: FocusTarget =
      options.closeButtonFocused === true && state.activeId !== null
        ? { type: "tab", tabId: state.activeId }
        : { type: "none" };
    return { state: remaining, focus, navigateTo: null };
  }
  const next = state.tabs[index + 1] ?? state.tabs[index - 1];
  if (next === undefined) {
    return {
      state: { ...remaining, activeId: null },
      focus: { type: "emptyTitle" },
      navigateTo: null,
    };
  }
  return {
    state: withActive(remaining, next.id, context.now),
    focus: { type: "tab", tabId: next.id },
    navigateTo: next.url,
  };
}

/**
 * A user's close of tab `id` (single close, Alt+W, the overview row): direct
 * when it has no unsaved changes or shows the blocked screen, otherwise via
 * its page's confirmation.
 */
export function requestClose(
  state: WorkspaceTabsState,
  id: string,
  context: ModelContext,
  options: CloseOptions = {},
): CloseRequest {
  const tab = findTab(state, id);
  if (tab === undefined) return { type: "ignored" };
  if (!tab.unsaved || state.blockedIds.includes(id)) {
    return { type: "closed", ...closeTab(state, id, context, options) };
  }
  if (state.activeId === id) return { type: "confirm", tabId: id };
  return {
    type: "switchThenConfirm",
    state: withActive(state, id, context.now),
    tabId: id,
    navigateTo: tab.url,
    returnToId: state.activeId,
  };
}

/**
 * Closes tab `id` after its page confirmed, and goes back to `returnToId`
 * when that tab is still open, with focus on it (spec 07-01 Q23).
 */
export function closeAfterConfirm(
  state: WorkspaceTabsState,
  id: string,
  returnToId: string | null,
  context: ModelContext,
): CloseResult {
  const closed = closeTab(state, id, context);
  const back = findTab(closed.state, returnToId);
  if (back === undefined) return closed;
  return {
    state: withActive(closed.state, back.id, context.now),
    focus: { type: "tab", tabId: back.id },
    navigateTo: back.url,
  };
}
