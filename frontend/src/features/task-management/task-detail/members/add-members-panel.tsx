import { useId } from "react";
import { useTranslation } from "react-i18next";

import { Card } from "@/components/ui/card";
import type { ToastNotice } from "@/components/ui/toast";

import { EmailInviteEntry } from "./email-invite-entry";
import { MemberSearchEntry } from "./member-search-entry";
import type { MemberActions } from "./use-member-actions";

/** Props of {@link AddMembersPanel}. */
export interface AddMembersPanelProps {
  /** The task. */
  taskId: string;
  /** The fewest characters a search keyword needs. */
  searchMinLength: number;
  /** False when the deployment cannot send invitations. */
  invitationAvailable: boolean;
  /** The member actions. */
  actions: MemberActions;
  /** Raises the shell's notice. */
  notify: (notice: ToastNotice) => void;
  /** A read or an action found the permission gone. */
  onAccessLoss: () => void;
}

/**
 * 「加入成員」 (ui-design §元件樹 AddMembersPanel; spec task-members 「成員管理
 * 分頁由上而下是加入成員、目前成員清單與審核指派」): the title and subtitle, then
 * only the two entries — the search, wider, on the left and the Email invite
 * on the right from 768px, one above the other below. There is no list of
 * candidates to browse.
 */
export function AddMembersPanel({
  taskId,
  searchMinLength,
  invitationAvailable,
  actions,
  notify,
  onAccessLoss,
}: AddMembersPanelProps) {
  const { t } = useTranslation("taskDetail");
  const titleId = useId();
  return (
    <Card
      aria-labelledby={titleId}
      role="region"
      className="min-w-0 gap-(--space-md) px-(--space-lg)"
    >
      <div className="flex flex-col gap-(--space-xs)">
        <h2 id={titleId} className="text-(length:--text-body) font-bold text-foreground">
          {t("members.add.title")}
        </h2>
        <p className="text-(length:--text-meta) text-muted-foreground">
          {t("members.add.subtitle")}
        </p>
      </div>
      <div className="grid grid-cols-1 gap-(--space-md) md:grid-cols-[minmax(0,2fr)_minmax(320px,1fr)]">
        <MemberSearchEntry
          taskId={taskId}
          minLength={searchMinLength}
          actions={actions}
          notify={notify}
          onAccessLoss={onAccessLoss}
        />
        <EmailInviteEntry
          available={invitationAvailable}
          actions={actions}
          notify={notify}
          onAccessLoss={onAccessLoss}
        />
      </div>
    </Card>
  );
}
