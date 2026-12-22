/**
 * The task detail's unsaved work and its one leave question
 * (task-settings-edit design D12; clarification Q12; ui-design §進入、離開與返回;
 * spec workspace-tabs 「關閉有未儲存變更的頁籤時沿用該頁的確認對話」).
 *
 * - The tab reports unsaved work while a settings section in edit differs
 *   from what is stored, or a publication is not finished: revision notes
 *   typed, a send still out, or no result yet. Closing it asks through the
 *   settings tab's dialog.
 * - The browser asks before a reload only while there is unsaved work.
 * - The breadcrumb, tab switches, section switches and 「取消」 go through the
 *   same guard; a sidebar click or another workspace tab does not ask, and
 *   the edit is still there on return.
 * - Edits of workspace tabs that no longer exist are dropped on mount and
 *   whenever the tab list changes.
 */
import { useEffect, useSyncExternalStore } from "react";

import {
  registerUnsavedConfirm,
  reportUnsaved,
  useWorkspaceTabsSnapshot,
} from "@/features/app-shell";
import {
  hasUnsavedWork,
  pruneUnsavedWork,
  subscribeUnsavedWork,
  useSettingsLeave,
  type SettingsLeave,
} from "@/features/task-management";

/** Wires the unsaved work under `key` to the workspace tab and the browser. */
export function useTaskDetailUnsaved(key: string): SettingsLeave {
  const leave = useSettingsLeave(key);
  const dirty = useSyncExternalStore(subscribeUnsavedWork, () => hasUnsavedWork(key));
  const tabIds = useWorkspaceTabsSnapshot()
    .state.tabs.map((tab) => tab.id)
    .join("\n");

  useEffect(() => {
    reportUnsaved(dirty);
  }, [dirty]);

  const { ask } = leave;
  useEffect(() => registerUnsavedConfirm(ask), [ask]);

  useEffect(() => {
    if (!dirty) return;
    const confirm = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", confirm);
    return () => {
      window.removeEventListener("beforeunload", confirm);
    };
  }, [dirty]);

  useEffect(() => {
    pruneUnsavedWork(tabIds === "" ? [] : tabIds.split("\n"));
  }, [tabIds]);

  return leave;
}
