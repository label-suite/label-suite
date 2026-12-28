import { useCallback, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import type { TaskDetailData } from "@/api/generated/label-suite.schemas";
import { Card } from "@/components/ui/card";
import type { ToastNotice } from "@/components/ui/toast";
import type { ListSort } from "@/lib/list-sort";
import { useSortFocus, type SortRead } from "@/lib/use-sort-focus";

import { TabLoadError } from "../tab-load-error";
import { AddMembersPanel } from "./add-members-panel";
import { MemberListPanel } from "./member-list-panel";
import { MembersSkeleton } from "./members-skeleton";
import { ReviewAssignmentPanel } from "./review-assignment-panel";
import { useMemberActions } from "./use-member-actions";
import { useMemberList, type MemberListRead } from "./use-member-list";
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
 * Member management refused (spec task-members 「成員管理的載入中、載入失敗與沒有
 * 未儲存變更」; the 無權限 rule of ui-design §畫面狀態): a project leader whose
 * member management cell is closed still sees the tab, so its content says
 * there is no permission instead of drawing nothing. No member data, no Retry.
 */
function MembersDenied() {
  const { t } = useTranslation("taskDetail");
  return (
    <Card className="items-start gap-(--space-sm) px-(--space-lg)">
      <h2 className="text-(length:--text-body) font-bold text-foreground">
        {t("members.denied.title")}
      </h2>
      <p className="text-(length:--text-meta) text-muted-foreground">
        {t("members.denied.description")}
      </p>
    </Card>
  );
}

/** The read as far as the focus after a change of order is concerned. */
function sortRead({ status, reading }: MemberListRead): SortRead {
  if (status === "failed") return "failed";
  // An order seen before shows its rows from the cache while they are read again.
  return reading ? "reading" : "done";
}

/**
 * The member management tab (ui-design §元件樹 MembersTab, §畫面狀態; spec
 * task-members 「成員管理分頁由上而下是加入成員、成員清單與審核指派」「成員
 * 管理的載入中、載入失敗與沒有未儲存變更」): its own read's skeleton, its own
 * load error with the page's Retry, the page's lost-permission handling, and
 * once read, the cards from top to bottom. Nothing typed here counts as an
 * unsaved change. A refused read says so in the tab while the page reads
 * the task again, never a blank tab. When the read after a change of order
 * fails, the list goes away with the head that was pressed, and Retry takes
 * the focus.
 */
function MembersContent({ task, onRetry, onAccessLoss, notify }: MembersTabProps) {
  const pages = useMemberListParams();
  const read = useMemberList(task.id, pages);
  const actions = useMemberActions(task.id);
  const lost = read.status === "accessLoss";
  const retryRef = useRef<HTMLButtonElement>(null);
  const watchSort = useSortFocus(
    sortRead(read),
    pages.sort,
    useCallback(() => retryRef.current, []),
  );
  const sorted = {
    ...pages,
    setSort: (sort: ListSort) => {
      watchSort(sort);
      pages.setSort(sort);
    },
  };

  useEffect(() => {
    if (lost) onAccessLoss();
  }, [lost, onAccessLoss]);

  if (read.status === "loading") return <MembersSkeleton />;
  if (read.status === "failed") return <TabLoadError onRetry={onRetry} retryRef={retryRef} />;
  if (read.overview === null || lost) return <MembersDenied />;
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
        pages={sorted}
        canManageMembers={task.viewer.canManageMembers}
        invitationAvailable={overview.invitationAvailable}
        actions={actions}
        notify={notify}
        onAccessLoss={onAccessLoss}
      />
      <ReviewAssignmentPanel assignments={overview.reviewAssignments} />
    </div>
  );
}

/**
 * The member management tab: the no-permission card without a read when the
 * caller's member management cell is closed (`viewer.canManageMembers`),
 * otherwise its content. Hiding the content never stands in for the backend's
 * refusal, which the read still gets.
 */
export function MembersTab(props: MembersTabProps) {
  if (!props.task.viewer.canManageMembers) return <MembersDenied />;
  return <MembersContent {...props} />;
}
