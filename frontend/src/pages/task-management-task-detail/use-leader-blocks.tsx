/**
 * The project leader's two blocks of 「標記進度」 (leader-rulings ui-design §元件樹):
 * they belong to the annotation feature, and the task detail only has a place for
 * them, so the page puts them in.
 */
import { useCallback, useState, type ReactNode } from "react";

import { FinalExceptionCard, LeaderRulingCard, type LeaderScope } from "@/features/annotation";
import type { TaskDetailModel } from "@/features/task-management";

/** What the blocks need of the page. */
export interface LeaderBlocksOptions {
  /** The task as it was read. */
  detail: TaskDetailModel;
  /** The workspace tab; null before there is one. */
  tabId: string | null;
  /** The task or the role may be gone: the page finds out. */
  onAccessLoss: () => void;
}

/** The two, for their places in the tab; null while the task has no run. */
export interface LeaderBlocks {
  rulings: ReactNode;
  exceptions: ReactNode;
}

/** What the blocks are of: the task as it is now. A draft has no run. */
function scopeOf(detail: TaskDetailModel): LeaderScope | null {
  if (detail.kind !== "ready" || detail.task.annotationStage === null) return null;
  return { taskId: detail.task.id, runType: detail.task.annotationStage };
}

/** Makes the two blocks of the task on the page. */
export function useLeaderBlocks({
  detail,
  tabId,
  onAccessLoss,
}: LeaderBlocksOptions): LeaderBlocks {
  const scope = scopeOf(detail);
  // Another workspace tab may show the same task in the same place: it starts from its own reads.
  const key = `${tabId ?? ""}:${scope?.taskId ?? ""}`;
  const [readKey, setReadKey] = useState<string | null>(null);
  const noteRead = useCallback(() => {
    setReadKey(key);
  }, [key]);
  if (scope === null) return { rulings: null, exceptions: null };
  return {
    rulings: (
      <LeaderRulingCard
        key={key}
        {...{ scope, onAccessLoss }}
        tabId={tabId ?? ""}
        isHeld={false}
        onRead={noteRead}
      />
    ),
    exceptions: (
      <FinalExceptionCard key={key} {...{ scope, onAccessLoss }} isAboveReady={readKey === key} />
    ),
  };
}
