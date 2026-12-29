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

import type { AnnotationWorkspaceModel, ReviewWorkspaceModel } from "@/features/annotation";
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

/** The task's list; it says why when a reviewer has to annotate the item himself first. */
function listOf(
  screen: ReviewWorkspaceModel["screen"] | { kind: string },
  search: URLSearchParams,
) {
  const isOwed = "isOwed" in screen && screen.isOwed;
  return isOwed
    ? listHrefWithNotice(search, "own_annotation_first")
    : listHrefFromWorkspace(search);
}

/**
 * Leaves for the list, or marks the tab: its task's name, whether it stands on
 * a blocked screen, and the end of "freshly opened".
 *
 * @param model What the workspace's hook decided.
 * @returns Whether the page is about to go to the list.
 */
export function useWorkspaceTabMarks({
  task,
  screen,
}: Pick<AnnotationWorkspaceModel | ReviewWorkspaceModel, "task" | "screen">): boolean {
  const navigate = useNavigate();
  const [search] = useSearchParams();
  const fresh = useActiveTabFresh();
  const { kind } = screen;
  const leaving = kind === "leave" || (kind === "notFound" && fresh);
  // Without a task the list itself says that none was chosen; its entry mark would list tasks instead.
  const listHref = task === null ? ANNOTATION_LIST_PATH : listOf(screen, search);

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
