/**
 * Turns what the New Task read decided into the tab operations it needs
 * (task-new-basics design 決策 5; ui-design §工作頁籤的行為), as the task list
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
import type { TaskNewModel } from "@/features/task-management";
import { TASK_LIST_HREF } from "@/lib/route-paths";

/** Which screen the page draws for the model. */
export type TaskNewScreen = "blockedScreen" | "leaving" | "content";

/**
 * Decides the screen and carries out the tab side of it: a tab opened by this
 * arrival whose read lost access is removed and the location is replaced with
 * the task list, carrying `taskCreate` (S03); an already open tab shows the
 * blocked screen and says so; a final result ends the tab's "freshly opened"
 * mark, and the wizard drawn again lifts the blocked mark. A tab that last
 * stopped on the blocked screen draws it again until the new read answers.
 *
 * @param model What the New Task read decided.
 * @param fresh Whether the active tab was opened by this arrival.
 * @param blocked Whether the active tab was marked as stopped on the blocked screen.
 */
export function useTaskNewTabMarks(
  model: TaskNewModel,
  fresh: boolean,
  blocked: boolean,
): TaskNewScreen {
  const navigate = useNavigate();
  const denied = model.status === "denied";
  const { settled } = model;
  const leaving = denied && fresh;

  useEffect(() => {
    if (!leaving) return;
    const { activeId } = getWorkspaceTabsSnapshot().state;
    if (activeId !== null) removeTab(activeId);
    void navigate(TASK_LIST_HREF, { replace: true, state: blockedNoticeState("taskCreate") });
  }, [leaving, navigate]);

  useEffect(() => {
    if (denied && !fresh) reportBlocked(true);
    else if (blocked && settled && !denied) reportBlocked(false);
  }, [denied, fresh, blocked, settled]);

  useEffect(() => {
    if (!fresh || !settled || denied) return;
    const { activeId } = getWorkspaceTabsSnapshot().state;
    if (activeId !== null) consumeFresh(activeId);
  }, [settled, fresh, denied]);

  if (leaving) return "leaving";
  if (denied || (blocked && !settled)) return "blockedScreen";
  return "content";
}
