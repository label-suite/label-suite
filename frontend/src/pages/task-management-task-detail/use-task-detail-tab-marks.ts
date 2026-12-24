/**
 * Turns the task detail's read into the workspace tab's side (task-detail-overview
 * design D4; ui-design §進入、離開與返回). It lives in the page layer because
 * the tab marks belong to features/app-shell (frontend-agent-rules F1).
 *
 * - `403` on a task this tab has not drawn since the page loaded (a first
 *   visit or a reload): the tab is removed and the location replaced with the
 *   task list, carrying `taskDetailDenied`; the shell's open rule switches to
 *   an open task list tab or opens one (Q7).
 * - `403` on a task this tab has drawn: the page stays and shows the denied
 *   screen, and the tab is marked blocked.
 * - `404`: the not-found screen, and the tab is marked blocked too, so the
 *   shell draws the page anew at the next address and the task is read again.
 * - `200`: the task counts as drawn here, its name goes to the tab, and the
 *   tab's fresh and blocked marks end. Before that the recorded name stays.
 */
import { useEffect } from "react";
import { useNavigate } from "react-router";

import { consumeFresh, removeTab, reportBlocked, reportTaskName } from "@/features/app-shell";
import type { TaskDetailModel } from "@/features/task-management";
import { TASK_LIST_HREF } from "@/lib/route-paths";

import { hasShown, markShown } from "./shown-tasks";

/** Which screen the page draws for the model. */
export type TaskDetailScreen = "leaving" | "denied" | "content";

/**
 * Decides the screen and carries out the tab side of it.
 *
 * @param model What the task detail hook decided.
 * @param tabId The active workspace tab, or null before one is judged.
 */
export function useTaskDetailTabMarks(
  model: TaskDetailModel,
  tabId: string | null,
): TaskDetailScreen {
  const navigate = useNavigate();
  const deniedTask = model.kind === "denied" ? model.taskId : null;
  const leaving = deniedTask !== null && tabId !== null && !hasShown(tabId, deniedTask);
  const missing = model.kind === "notFound";
  const readyTask = model.kind === "ready" ? model.task : null;
  const readyId = readyTask?.id ?? null;
  const readyName = readyTask?.name ?? null;

  useEffect(() => {
    if (!leaving) return;
    removeTab(tabId);
    void navigate(TASK_LIST_HREF, { replace: true, state: { taskDetailDenied: true } });
  }, [leaving, tabId, navigate]);

  useEffect(() => {
    if (missing || (deniedTask !== null && !leaving)) reportBlocked(true);
  }, [missing, deniedTask, leaving]);

  useEffect(() => {
    if (readyName === null) {
      reportTaskName("unavailable");
      return;
    }
    reportTaskName({ name: readyName });
  }, [readyName]);

  useEffect(() => {
    if (readyId === null || tabId === null) return;
    markShown(tabId, readyId);
    reportBlocked(false);
    consumeFresh(tabId);
  }, [readyId, tabId]);

  if (leaving) return "leaving";
  return deniedTask !== null ? "denied" : "content";
}
