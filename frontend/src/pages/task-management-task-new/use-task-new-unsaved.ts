/**
 * New Task's unsaved work and its one leave question (task-new-basics design
 * 決策 6; clarification Q12; ui-design §離開確認視窗). The tab reports unsaved
 * work while the page differs from a blank step one; closing the tab and
 * 「取消」 both ask through the same dialog. Leaving through 「取消」 clears
 * the kept content, removes the tab and replaces the location with the task
 * list; closing the tab is finished by the shell, and the app clears the
 * content once no New Task tab is left (design 決策 4).
 */
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useNavigate } from "react-router";

import {
  getWorkspaceTabsSnapshot,
  registerUnsavedConfirm,
  removeTab,
  reportUnsaved,
} from "@/features/app-shell";
import {
  clearTaskNewDraft,
  isTaskNewDirty,
  subscribeTaskNewDraft,
} from "@/features/task-management";
import { TASK_LIST_HREF } from "@/lib/route-paths";

/** The page's side of the leave question. */
export interface TaskNewUnsaved {
  /** 「取消」: asks first when there is unsaved work, then leaves for the task list. */
  cancel: () => void;
  /** The dialog's state and its two answers. */
  leave: { open: boolean; onKeepEditing: () => void; onLeave: () => void };
}

/** Reports unsaved work, registers the close confirmation and wires 「取消」. */
export function useTaskNewUnsaved(): TaskNewUnsaved {
  const navigate = useNavigate();
  const dirty = useSyncExternalStore(subscribeTaskNewDraft, isTaskNewDirty);
  const [answer, setAnswer] = useState<((leave: boolean) => void) | null>(null);

  useEffect(() => {
    reportUnsaved(dirty);
  }, [dirty]);

  const ask = useCallback(
    () =>
      new Promise<boolean>((resolve) => {
        setAnswer(() => resolve);
      }),
    [],
  );

  useEffect(() => registerUnsavedConfirm(ask), [ask]);

  const reply = (leave: boolean) => {
    answer?.(leave);
    setAnswer(null);
  };

  const cancel = () => {
    void (isTaskNewDirty() ? ask() : Promise.resolve(true)).then((leave) => {
      if (!leave) return;
      clearTaskNewDraft();
      const { activeId } = getWorkspaceTabsSnapshot().state;
      if (activeId !== null) removeTab(activeId);
      void navigate(TASK_LIST_HREF, { replace: true });
    });
  };

  return {
    cancel,
    leave: {
      open: answer !== null,
      onKeepEditing: () => {
        reply(false);
      },
      onLeave: () => {
        reply(true);
      },
    },
  };
}
