/**
 * Reopen the most recently closed tab (spec 07-02 §關閉與重開 第 2–5 條): last
 * closed, first reopened, by the open rule; when the same tab is already
 * open it is switched to and the entry is dropped. Focus goes to the tab that
 * becomes active (design D6).
 */
import { findSameTab, insertTab, type OpenOptions } from "./open-tab";
import {
  withActive,
  withFresh,
  type FocusTarget,
  type ModelContext,
  type WorkspaceTabsState,
} from "./tab-model";

/** The result of a reopen. */
export type ReopenResult =
  | { type: "empty" }
  | {
      type: "switched" | "opened";
      state: WorkspaceTabsState;
      /** Replace-navigate here, or null when the tab was already active. */
      navigateTo: string | null;
      focus: FocusTarget;
    }
  /** The cap refused it; the entry stays on the list. */
  | { type: "blocked"; state: WorkspaceTabsState; navigateTo: string | null };

/** Reopens the most recently closed entry, or reports that the list is empty. */
export function reopenTab(
  state: WorkspaceTabsState,
  context: ModelContext,
  options: OpenOptions = {},
): ReopenResult {
  const [entry, ...rest] = state.recentlyClosed;
  if (entry === undefined) return { type: "empty" };
  const popped = { ...state, recentlyClosed: rest };
  const open = findSameTab(popped, entry.display, entry.url);
  if (open !== undefined) {
    return {
      type: "switched",
      state: withActive(popped, open.id, context.now),
      navigateTo: state.activeId === open.id ? null : open.url,
      focus: { type: "tab", tabId: open.id },
    };
  }
  const outcome = insertTab(
    popped,
    { ...entry, id: context.createId(), lastActiveAt: context.now, unsaved: false, scrollY: 0 },
    context,
    options,
  );
  if (outcome.type === "blocked") {
    return { type: "blocked", state, navigateTo: outcome.navigateTo };
  }
  return {
    type: "opened",
    state: withFresh(outcome.state, outcome.tabId),
    navigateTo: entry.url,
    focus: { type: "tab", tabId: outcome.tabId },
  };
}
