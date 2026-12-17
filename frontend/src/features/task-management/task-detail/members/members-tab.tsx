import { useEffect } from "react";

import type { TaskDetailData } from "@/api/generated/label-suite.schemas";
import type { ToastNotice } from "@/components/ui/toast";

import { TabLoadError } from "../tab-load-error";
import { AddMembersPanel } from "./add-members-panel";
import { MemberListPanel } from "./member-list-panel";
import { MembersSkeleton } from "./members-skeleton";
import { ReviewAssignmentPanel } from "./review-assignment-panel";
import { useMemberActions } from "./use-member-actions";
import { useMemberList } from "./use-member-list";
import { useMemberListParams } from "./use-member-list-params";

/** Props of {@link MembersTab}. */
export interface MembersTabProps {
  /** The task read: id and the caller's cells. */
  task: TaskDetailData;
  /** Reads the whole page again, from the error card. */
  onRetry: () => void;
  /** A read or an action found the permission gone. */
  onAccessLoss: () => void;
  /** Raises the shell's notice. */
  notify: (notice: ToastNotice) => void;
}

/**
 * The member management tab (ui-design §元件樹 MembersTab, §畫面狀態; spec
 * task-members 「成員管理分頁由上而下是加入成員、目前成員清單與審核指派」「成員
 * 管理的載入中、載入失敗與沒有未儲存變更」): its own read's skeleton, its own
 * load error with the page's Retry, the page's lost-permission handling, and
 * once read, the cards from top to bottom. Nothing typed here counts as an
 * unsaved change.
 */
export function MembersTab({ task, onRetry, onAccessLoss, notify }: MembersTabProps) {
  const pages = useMemberListParams();
  const read = useMemberList(task.id, pages);
  const actions = useMemberActions(task.id);
  const lost = read.status === "accessLoss";

  useEffect(() => {
    if (lost) onAccessLoss();
  }, [lost, onAccessLoss]);

  if (read.status === "loading") return <MembersSkeleton />;
  if (read.status === "failed") return <TabLoadError onRetry={onRetry} />;
  if (read.overview === null || lost) return null;
  const { overview } = read;

  return (
    <div className="flex min-w-0 flex-col gap-(--space-md)">
      <AddMembersPanel
        taskId={task.id}
        searchMinLength={overview.searchMinLength}
        invitationAvailable={overview.invitationAvailable}
        actions={actions}
        notify={notify}
        onAccessLoss={onAccessLoss}
      />
      <MemberListPanel
        taskId={task.id}
        members={overview.members}
        paging={read.paging}
        pages={pages}
        canManageMembers={task.viewer.canManageMembers}
        actions={actions}
        notify={notify}
        onAccessLoss={onAccessLoss}
      />
      <ReviewAssignmentPanel assignments={overview.reviewAssignments} />
    </div>
  );
}
