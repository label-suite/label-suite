/**
 * The project leader's two blocks of 「標記進度」 (leader-rulings ui-design §元件樹):
 * they belong to the annotation feature, and the task detail only has a place for
 * them, so the page puts them in.
 */
import { useCallback, useState, type ReactNode } from "react";

import {
  FinalExceptionCard,
  LeaderRulingCard,
  useRulingResults,
  type LeaderScope,
  type RulingResultsOptions,
} from "@/features/annotation";
import { showToast } from "@/features/app-shell";
import type { TaskDetailModel } from "@/features/task-management";

/** What the blocks need of the page. */
export interface LeaderBlocksOptions {
  /** The task as it was read. */
  detail: TaskDetailModel;
  /** The workspace tab; null before there is one. */
  tabId: string | null;
  /** He is asked whether to give up what he has not confirmed. */
  isAsked: boolean;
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

/** Where this page has its notices: at the bottom, as for everything of the task detail. */
const notify: RulingResultsOptions["notify"] = (notice) => {
  showToast({ ...notice, placement: "bottom-end" });
};

/** Makes the two blocks of the task on the page. */
export function useLeaderBlocks({
  detail,
  tabId,
  isAsked,
  onAccessLoss,
}: LeaderBlocksOptions): LeaderBlocks {
  const scope = scopeOf(detail);
  // Another workspace tab may show the same task in the same place: it starts from its own reads.
  const key = `${tabId ?? ""}:${scope?.taskId ?? ""}`;
  // The page hears of a ruling also while another tab of the task is shown.
  useRulingResults({
    ...{ scope, notify },
    tabId: tabId ?? "",
    isAsked,
    onChanged: onAccessLoss,
  });
  const [readKey, setReadKey] = useState<string | null>(null);
  const noteRead = useCallback(() => {
    setReadKey(key);
  }, [key]);
  if (scope === null) return { rulings: null, exceptions: null };
  return {
    rulings: (
      <LeaderRulingCard
        key={`rulings ${key}`}
        {...{ scope, onAccessLoss }}
        tabId={tabId ?? ""}
        isHeld={isAsked}
        onRead={noteRead}
      />
    ),
    exceptions: (
      <FinalExceptionCard
        key={`exceptions ${key}`}
        {...{ scope, onAccessLoss }}
        isHeld={isAsked}
        isAboveReady={readKey === key}
      />
    ),
  };
}
