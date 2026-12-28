/**
 * Turns what the annotation list hook decided into the tab operations it needs
 * (annotation-list-shell system-design §頁籤), as the task list page does but
 * without leaving: a task that cannot be seen is drawn as not found or denied
 * where it is, in a tab that was just opened too, and the tab is never closed.
 * It lives in the page layer because the tab marks belong to features/app-shell
 * and features/annotation must not import it (frontend-agent-rules F1).
 */
import { useEffect } from "react";

import type { AnnotationListModel } from "@/features/annotation";
import { consumeFresh, getWorkspaceTabsSnapshot, reportBlocked } from "@/features/app-shell";

/**
 * Marks the tab blocked while the task cannot be seen and lifts the mark once a
 * read has come back with the task, and ends the "freshly opened" mark once the
 * reads have a final answer.
 *
 * @param model What the annotation list hook decided.
 * @param fresh Whether the active tab was opened by this arrival.
 * @param blocked Whether the active tab was marked as stopped on a blocked screen.
 */
export function useAnnotationListTabMarks(
  model: AnnotationListModel,
  fresh: boolean,
  blocked: boolean,
): void {
  const refused = model.blocked;
  const settled = model.settled;

  useEffect(() => {
    if (refused) reportBlocked(true);
    else if (blocked && settled) reportBlocked(false);
  }, [refused, blocked, settled]);

  // The reads' final answer ends "freshly opened"; a refusal is one too.
  useEffect(() => {
    if (!fresh || !settled) return;
    const { activeId } = getWorkspaceTabsSnapshot().state;
    if (activeId !== null) consumeFresh(activeId);
  }, [fresh, settled]);
}
