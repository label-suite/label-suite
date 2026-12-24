import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { memberRowIds, type MemberRowAccess } from "./member-row-access";

/** Which of a row's buttons is waiting for an answer. */
export type MemberRowBusy = "remove" | "toggle" | null;

/** Props of {@link MemberRowActions}. */
export interface MemberRowActionsProps {
  /** The row's id, for the buttons' ids. */
  rowId: string;
  /** The row's name and role, as the buttons' accessible names carry them. */
  label: { name: string; role: string };
  /** Which buttons show and how. */
  access: MemberRowAccess;
  /** The button waiting for an answer, if any. */
  busy: MemberRowBusy;
  /** True while this row's invitation is being sent again. */
  resending: boolean;
  /** 「移除」 was pressed. */
  onRemove: () => void;
  /** 「停用」 or 「啟用」 was pressed. */
  onToggle: () => void;
  /** 「重寄邀請」 was pressed. */
  onResend: () => void;
}

/**
 * A row's actions (ui-design §元件樹 MemberRowActions, §成員操作的狀態; spec
 * task-members 「操作欄的順序固定」「最後一位啟用中的專案負責人不能停用或移除」;
 * spec task-invitations 「重寄邀請的畫面」): 「移除」 on the left, then 「停用」 or
 * 「啟用」, or 「重寄邀請」 for an invitation. A blocked button stays in the tab
 * order with `aria-disabled` and the reason below: the last active project
 * leader's describes both buttons, a missing mail service only 「重寄邀請」.
 * While the mail is being sent 「移除」 takes no press: the invitation would be
 * gone before the mail that carries its link. Each name carries the person and
 * role, so two rows of one person differ.
 */
export function MemberRowActions({
  rowId,
  label,
  access,
  busy,
  resending,
  onRemove,
  onToggle,
  onResend,
}: MemberRowActionsProps) {
  const { t } = useTranslation("taskDetail");
  const ids = memberRowIds(rowId);
  const lastLeader = access.reason === "lastLeader" ? ids.reason : undefined;
  const toggle = access.toggle === "none" ? null : access.toggle;

  return (
    <div className="flex flex-col items-start gap-(--space-xs)">
      {/* One line, as the prototype's .inline-actions: the pair sets the column's width. */}
      <div className="flex flex-nowrap gap-(--space-sm) whitespace-nowrap">
        {access.remove === "hidden" ? null : (
          <Button
            id={ids.remove}
            type="button"
            variant="error-soft"
            size="xs"
            loading={busy === "remove"}
            aria-label={t("members.list.removeLabel", label)}
            aria-disabled={access.remove === "blocked" || resending ? true : undefined}
            aria-describedby={lastLeader}
            onClick={onRemove}
          >
            {t("members.list.remove")}
          </Button>
        )}
        {toggle === null || access.toggleState === "hidden" ? null : (
          <Button
            id={ids.toggle}
            type="button"
            variant={toggle === "disable" ? "warning-soft" : "success-soft"}
            size="xs"
            loading={busy === "toggle"}
            aria-label={t(`members.list.${toggle}Label`, label)}
            aria-disabled={access.toggleState === "blocked" ? true : undefined}
            aria-describedby={lastLeader}
            onClick={onToggle}
          >
            {t(`members.list.${toggle}`)}
          </Button>
        )}
        <ResendButton
          ids={ids}
          label={label}
          access={access}
          resending={resending}
          onResend={onResend}
        />
      </div>
      <BlockedReason id={ids.reason} reason={access.reason} />
    </div>
  );
}

/** Props of {@link ResendButton}. */
interface ResendButtonProps extends Pick<
  MemberRowActionsProps,
  "label" | "access" | "resending" | "onResend"
> {
  /** The row's element ids. */
  ids: ReturnType<typeof memberRowIds>;
}

/** 「重寄邀請」, for an invitation nobody has accepted. */
function ResendButton({ ids, label, access, resending, onResend }: ResendButtonProps) {
  const { t } = useTranslation("taskDetail");
  if (access.resend === "hidden") return null;
  return (
    <Button
      id={ids.resend}
      type="button"
      variant="neutral-outline"
      size="xs"
      loading={resending}
      aria-label={t("members.list.resendLabel", label)}
      aria-disabled={access.resend === "blocked" ? true : undefined}
      aria-describedby={access.reason === "noMail" ? ids.reason : undefined}
      onClick={onResend}
    >
      {t("members.list.resend")}
    </Button>
  );
}

/** Props of {@link BlockedReason}. */
interface BlockedReasonProps {
  /** The line's id, which the blocked buttons point to. */
  id: string;
  /** Why buttons are blocked; null draws nothing. */
  reason: MemberRowAccess["reason"];
}

/** The line below the buttons that says why they are blocked. */
function BlockedReason({ id, reason }: BlockedReasonProps) {
  const { t } = useTranslation("taskDetail");
  if (reason === null) return null;
  const noMail = reason === "noMail";
  return (
    <p
      id={id}
      data-testid={noMail ? "member-resend-no-mail" : undefined}
      className={cn(
        "text-(length:--text-label) whitespace-normal text-muted-foreground",
        // The reason must not widen its column: the address beside it would break mid-word.
        noMail && "max-w-44",
      )}
    >
      {t(noMail ? "members.list.resendUnavailable" : "members.list.lastLeader")}
    </p>
  );
}
