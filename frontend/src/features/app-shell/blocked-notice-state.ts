/**
 * The navigation state a blocked sidebar click carries to its landing page
 * (sidebar-nav design D5, clarification Q4). It travels in router state, never
 * the URL, so a reload, Back or Forward does not bring it back.
 */

/**
 * The explanations: one per blocked sidebar item, one for a profile page that
 * could not be entered, one for a task list that could not be entered
 * (task-list clarification D6), and one for a task creation page that could
 * not be entered (task-new-basics design D5).
 */
export const blockedNoticeKinds = [
  "annotation",
  "datasetAnalysis",
  "profileView",
  "taskListView",
  "taskCreate",
] as const;

/** Which explanation the landing page shows. */
export type BlockedNoticeKind = (typeof blockedNoticeKinds)[number];

/** The router state of a blocked arrival. */
export interface BlockedNoticeState {
  /** Which item was blocked. */
  blockedNotice: BlockedNoticeKind;
}

/** The state to navigate with when `kind` is blocked. */
export function blockedNoticeState(kind: BlockedNoticeKind): BlockedNoticeState {
  return { blockedNotice: kind };
}

/** Reads a known kind from any router state; anything else is null. */
export function readBlockedNoticeKind(state: unknown): BlockedNoticeKind | null {
  if (typeof state !== "object" || state === null || !("blockedNotice" in state)) {
    return null;
  }
  const kind: unknown = state.blockedNotice;
  return blockedNoticeKinds.find((known) => known === kind) ?? null;
}
