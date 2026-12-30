/**
 * Turns what the workspace's hook decided into the tab operations it needs
 * (annotation-workspace-open ui-design §進來, §開著的時候情況變了;
 * system-design §共用外殼的配合). A tab that was only just opened, or in which
 * the browser was reloaded, goes to the task's list when the task cannot be
 * seen, and leaves nothing to come back to; one that was open stays and says
 * that the task was not found. It lives in the page layer because the tab
 * marks belong to features/app-shell and features/annotation must not import
 * it (frontend-agent-rules F1).
 */
import { useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router";

import type {
  AnnotationWorkspaceModel,
  ExceptionWorkspaceModel,
  ReviewWorkspaceModel,
} from "@/features/annotation";
import {
  consumeFresh,
  getWorkspaceTabsSnapshot,
  removeTab,
  reportBlocked,
  reportTaskName,
  useActiveTabFresh,
} from "@/features/app-shell";
import { listHrefFromWorkspace, listHrefWithNotice } from "@/lib/annotation-address";
import { ANNOTATION_LIST_PATH } from "@/lib/route-paths";

/** What a role's hook decided, as far as the tab goes by it. */
type Marked = Pick<
  AnnotationWorkspaceModel | ReviewWorkspaceModel | ExceptionWorkspaceModel,
  "screen"
> & { task: unknown };

/** The task's list; it says why a reviewer has nothing to do here. */
function listOf(screen: Marked["screen"], search: URLSearchParams) {
  // A project leader has no list, and what he is told is a notice of the page.
  const notice = "notice" in screen && typeof screen.notice === "string" ? screen.notice : null;
  return notice === null ? listHrefFromWorkspace(search) : listHrefWithNotice(search, notice);
}

/**
 * Leaves for the list, or marks the tab: its task's name, whether it stands on
 * a blocked screen, and the end of "freshly opened".
 *
 * @param model What the workspace's hook decided.
 * @param backTo Where a role without a list goes back to: only then, and never because the task
 *   cannot be seen.
 * @returns Whether the page is about to go to the list.
 */
export function useWorkspaceTabMarks({ task, screen }: Marked, backTo?: string): boolean {
  const navigate = useNavigate();
  const [search] = useSearchParams();
  const fresh = useActiveTabFresh();
  const { kind } = screen;
  const leaving = kind === "leave" || (kind === "notFound" && fresh && backTo === undefined);
  // Without a task the list itself says that none was chosen; its entry mark would list tasks instead.
  const listHref = backTo ?? (task === null ? ANNOTATION_LIST_PATH : listOf(screen, search));

  useEffect(() => {
    if (!leaving) return;
    const { activeId } = getWorkspaceTabsSnapshot().state;
    if (activeId !== null) removeTab(activeId);
    void navigate(listHref, { replace: true });
  }, [leaving, listHref, navigate]);

  const taskName = screen.kind === "open" ? screen.taskName : null;
  useEffect(() => {
    if (taskName !== null) reportTaskName({ name: taskName });
  }, [taskName]);

  const blocked = !leaving && (kind === "notFound" || kind === "denied");
  const open = kind === "open";
  useEffect(() => {
    if (blocked) reportBlocked(true);
    else if (open) reportBlocked(false);
  }, [blocked, open]);

  // A failure is no result: after a retry the task may still turn out not to be there.
  const settled = open || kind === "denied";
  useEffect(() => {
    if (!fresh || !settled) return;
    const { activeId } = getWorkspaceTabsSnapshot().state;
    if (activeId !== null) consumeFresh(activeId);
  }, [fresh, settled]);

  return leaving;
}
