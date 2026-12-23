/**
 * What the app lets go of when another account is signed in (dataset-classify
 * design D17; spec 07-02 §切換頁籤與狀態還原 第 6 條): the same as at a sign-out,
 * in one place. The address stays; the shell opens it as the only tab of the
 * new account.
 */
import {
  clearWorkspaceTabs,
  dismissToast,
  getWorkspaceTabsSnapshot,
  type WorkspaceTab,
} from "@/features/app-shell";
import {
  clearTaskNewDraft,
  hasUnsentTaskNew,
  isTaskNewSent,
  pruneUnsavedWork,
} from "@/features/task-management";

/** Whether `tabs` hold something the previous account had not sent. */
function anyUnsent(tabs: readonly WorkspaceTab[]): boolean {
  // A creation on its way or done was sent, though New Task's tab is still marked.
  const sent = (tab: WorkspaceTab) => tab.display.kind === "taskNew" && isTaskNewSent();
  return hasUnsentTaskNew() || tabs.some((tab) => tab.unsaved && !sent(tab));
}

/** Clears everything of the previous account; true when something unsent was among it. */
export function dropPreviousAccount(): boolean {
  const dropped = anyUnsent(getWorkspaceTabsSnapshot().state.tabs);
  // The notice on show may name a task of the previous account.
  dismissToast();
  clearWorkspaceTabs();
  pruneUnsavedWork([]);
  clearTaskNewDraft();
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
