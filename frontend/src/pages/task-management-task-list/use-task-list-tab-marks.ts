/**
 * Turns what the task list hook decided into the tab operations it needs
 * (task-list design decision 9; ui-design §工作頁籤的行為), as the profile
 * page does. It lives in the page layer because the tab marks belong to
 * features/app-shell and features/task-management must not import it
 * (frontend-agent-rules F1).
 */
import { useEffect } from "react";
import { useNavigate } from "react-router";

import {
  blockedNoticeState,
  consumeFresh,
  getWorkspaceTabsSnapshot,
  removeTab,
  reportBlocked,
} from "@/features/app-shell";
import type { TaskListModel } from "@/features/task-management";
import { DASHBOARD_HREF } from "@/lib/route-paths";

/** Which screen the page draws for the model. */
export type TaskListScreen = "blockedScreen" | "leaving" | "content";

/**
 * Decides the screen and carries out the tab side of it: a newly opened tab
 * whose list cannot be viewed is removed and the location is replaced with the
 * dashboard, carrying `taskListView` (S04, S05, S77); an already open tab shows
 * the blocked screen and says so (S69, S78); a final result ends the tab's
 * "freshly opened" mark, and a list drawn again lifts the blocked mark.
 *
 * @param model What the task list hook decided.
 * @param fresh Whether the active tab was opened by this arrival.
 * @param blocked Whether the active tab was marked as stopped on the blocked screen.
 */
export function useTaskListTabMarks(
  model: TaskListModel,
  fresh: boolean,
  blocked: boolean,
): TaskListScreen {
  const navigate = useNavigate();
  const denied = model.status === "denied";
  const settled = model.settled;
  const leaving = denied && fresh;

  useEffect(() => {
    if (!leaving) return;
    const { activeId } = getWorkspaceTabsSnapshot().state;
    if (activeId !== null) removeTab(activeId);
    void navigate(DASHBOARD_HREF, { replace: true, state: blockedNoticeState("taskListView") });
  }, [leaving, navigate]);

  useEffect(() => {
    if (denied && !fresh) reportBlocked(true);
    else if (blocked && settled) reportBlocked(false);
  }, [denied, fresh, blocked, settled]);

  // A final result is an answered list area; a refusal is not one.
  useEffect(() => {
    if (!fresh || !settled) return;
    const { activeId } = getWorkspaceTabsSnapshot().state;
    if (activeId !== null) consumeFresh(activeId);
  }, [settled, fresh]);

  if (leaving) return "leaving";
  return denied ? "blockedScreen" : "content";
}
