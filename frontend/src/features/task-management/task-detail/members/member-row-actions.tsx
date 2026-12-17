import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";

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
  /** 「移除」 was pressed. */
  onRemove: () => void;
  /** 「停用」 or 「啟用」 was pressed. */
  onToggle: () => void;
}

/**
 * A row's actions (ui-design §元件樹 MemberRowActions, §成員操作的狀態; spec
 * task-members 「操作欄的順序固定」「最後一位啟用中的專案負責人不能停用或移除」):
 * 「移除」 on the left, then 「停用」 or 「啟用」; an invitation has only
 * 「移除」. The last active project leader's two buttons stay in the tab order
 * with `aria-disabled` and the reason below, which describes both. Each name
 * carries the person and role, so two rows of one person differ.
 */
export function MemberRowActions({
  rowId,
  label,
  access,
  busy,
  onRemove,
  onToggle,
}: MemberRowActionsProps) {
  const { t } = useTranslation("taskDetail");
  const ids = memberRowIds(rowId);
  const reason = access.reason === null ? undefined : ids.reason;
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
            aria-disabled={access.remove === "blocked" ? true : undefined}
            aria-describedby={reason}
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
            aria-describedby={reason}
            onClick={onToggle}
          >
            {t(`members.list.${toggle}`)}
          </Button>
        )}
      </div>
      {reason === undefined ? null : (
        <p
          id={reason}
          className="text-(length:--text-label) whitespace-normal text-muted-foreground"
        >
          {t("members.list.lastLeader")}
        </p>
      )}
    </div>
  );
}
