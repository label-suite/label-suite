/**
 * Where a successful creation goes (ui-design §進入、離開與返回 成功; design
 * D5; clarification Q5, Q14 U3): once the page is shown with a created task,
 * New Task's content and its reload save are cleared, its tab is removed and
 * the task's detail address is pushed, so Back returns to a blank New Task.
 * A creation that succeeded while the page was away goes on when the page is
 * shown again. The notice was raised when the answer arrived.
 */
import { useEffect } from "react";
import { useNavigate } from "react-router";

import { getWorkspaceTabsSnapshot, removeTab } from "@/features/app-shell";
import { clearTaskNewDraft, type TaskNewModel } from "@/features/task-management";
import { taskDetailHref } from "@/lib/route-paths";

/** Goes on to the created task while the page is shown. */
export function useTaskNewSuccess(model: TaskNewModel): void {
  const navigate = useNavigate();
  const createdTaskId = model.attempt.phase === "succeeded" ? model.attempt.createdTaskId : null;

  useEffect(() => {
    if (createdTaskId === null) return;
    clearTaskNewDraft();
    const { activeId } = getWorkspaceTabsSnapshot().state;
    if (activeId !== null) removeTab(activeId);
    void navigate(taskDetailHref(createdTaskId));
  }, [createdTaskId, navigate]);
}
