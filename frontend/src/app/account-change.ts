/**
 * What the app lets go of when another account is signed in (dataset-classify
 * design D17; spec 07-02 §切換頁籤與狀態還原 第 6 條): the same as at a sign-out,
 * in one place. The address stays; the shell opens it as the only tab of the
 * new account.
 */
import { flushSync } from "react-dom";

import {
  hasLosableReviews,
  hasMarkedReviews,
  hasUnsavedAnswers,
  pruneUnsavedAnswers,
  pruneUnsavedExceptions,
  pruneUnsavedLeaderRulings,
  pruneUnsavedReviews,
} from "@/features/annotation";
import {
  clearWorkspaceTabs,
  dismissToast,
  getWorkspaceTabsSnapshot,
  type WorkspaceTab,
} from "@/features/app-shell";
import { dropTaskInvitation } from "@/features/auth";
import {
  clearTaskNewDraft,
  hasUnsentTaskNew,
  isTaskNewSent,
  pruneUnsavedWork,
} from "@/features/task-management";
import { clearListFocus } from "@/lib/list-focus";
import { hasUnsentContent } from "@/lib/unsent-content";

/**
 * Whether a tab is marked only for a reviewer's decisions the platform already
 * has (spec 04-02 §決策草稿 第 6 條): they are not sent, but nothing of them is lost.
 */
function holdsOnlySavedReviews({ id }: WorkspaceTab): boolean {
  return hasMarkedReviews(id) && !hasLosableReviews(id) && !hasUnsavedAnswers(id);
}

/** Whether `tabs`, New Task or a form on the page hold something the previous account had not sent. */
function anyUnsent(tabs: readonly WorkspaceTab[]): boolean {
  // A creation on its way or done was sent, though New Task's tab is still marked.
  const sent = (tab: WorkspaceTab) => tab.display.kind === "taskNew" && isTaskNewSent();
  const isLost = (tab: WorkspaceTab) => tab.unsaved && !sent(tab) && !holdsOnlySavedReviews(tab);
  return hasUnsentTaskNew() || hasUnsentContent() || tabs.some(isLost);
}

/** Clears everything of the previous account; true when something unsent was among it. */
export function dropPreviousAccount(): boolean {
  const dropped = anyUnsent(getWorkspaceTabsSnapshot().state.tabs);
  // The notice on show may name a task of the previous account.
  dismissToast();
  clearWorkspaceTabs();
  pruneUnsavedWork([]);
  pruneUnsavedAnswers([]);
  pruneUnsavedReviews([]);
  pruneUnsavedExceptions([]);
  pruneUnsavedLeaderRulings([]);
  clearTaskNewDraft();
  clearListFocus();
  // An invitation link the previous account opened is not the new one's to use.
  dropTaskInvitation();
  return dropped;
}

/**
 * Whether the stored tabs of another account, found on a reload, had an unsent
 * New Task: its kept content is deleted instead of put back. Other unsaved
 * edits live in memory only, so the reload itself had already ended them.
 */
export function hadUnsentTaskNew(tabs: readonly WorkspaceTab[]): boolean {
  return tabs.some((tab) => tab.unsaved && tab.display.kind === "taskNew");
}

const pages = new Set<() => void>();

/** Calls `leave` when the previous account's pages have to go; returns the unsubscribe. */
export function onLeavePages(leave: () => void): () => void {
  pages.add(leave);
  return () => {
    pages.delete(leave);
  };
}

/**
 * Takes the previous account's pages down at once, not with the next drawing:
 * their requests are cancelled in the same turn, and none of them may still
 * show that something failed. Ask {@link dropPreviousAccount} first: the forms
 * have to be there to say what they hold.
 */
export function leavePages(): void {
  flushSync(() => {
    for (const leave of [...pages]) leave();
  });
}
