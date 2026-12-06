import { useId } from "react";
import { History } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { ManagedUserData } from "@/api/generated/label-suite.schemas";
import { Button } from "@/components/ui/button";

import { accountLabel } from "../deleted-user-label";
import { asLiveUser, type LiveUser, type PendingRow } from "./use-user-actions";

/** What a row's buttons do; each gets the row's account. */
export interface RowHandlers {
  /** Opens the edit dialog. */
  onEdit: (user: LiveUser) => void;
  /** Opens the change history panel, of any account including a deleted one. */
  onHistory: (user: ManagedUserData) => void;
  /** Resends the set-password mail. */
  onResend: (user: LiveUser) => void;
  /** Opens the disable confirmation. */
  onDisable: (user: LiveUser) => void;
  /** Enables the account. */
  onEnable: (user: LiveUser) => void;
  /** Opens the delete confirmation of a deactivated account. */
  onDelete: (user: LiveUser) => void;
}

/** Props of {@link UserRowActions}. */
export interface UserRowActionsProps extends RowHandlers {
  /** The row's account. */
  user: ManagedUserData;
  /** The id of the cell holding the account's name, so each button's name says which row. */
  nameId: string;
  /** The row action in flight anywhere on the page, or null. */
  pending: PendingRow | null;
}

/**
 * A row's actions (user-management ui-design §元件樹 RowActions, §無障礙要點):
 * 編輯, the icon-only change history button, 重發設定密碼信 only for an active
 * account still waiting for a link (clarification Q5), and 停用 or 啟用, always
 * last. Every button's accessible name carries the row's name. The Seeder
 * admin's 停用 is aria-disabled, so it can still be reached and read out
 * (E-5), and does nothing. While one of this row's actions is in flight, that
 * button shows its spinner and the row's other buttons are disabled. A
 * deactivated account also gets 「刪除」 after 「啟用」, the last button, in
 * text only (S65); a deleted account keeps only the history button, named
 * with DL-10 (account-deletion ui-design §元件樹 UserRowActions; S71).
 */
export function UserRowActions({ user, nameId, pending, ...handlers }: UserRowActionsProps) {
  const { t } = useTranslation("admin");
  const ids = useId();
  const live = asLiveUser(user);
  const history = <HistoryButton user={user} onHistory={handlers.onHistory} />;
  if (live === null) {
    return <div className="inline-flex items-center gap-(--space-sm)">{history}</div>;
  }
  const busy = pending !== null && pending.userId === user.id;
  const loading = (operation: PendingRow["operation"]) => busy && pending.operation === operation;
  const lockedFor = (operation: PendingRow["operation"]) => busy && pending.operation !== operation;
  const labelled = (part: string) => `${ids}-${part} ${nameId}`;

  return (
    <div className="inline-flex items-center gap-(--space-sm) max-md:flex-wrap">
      <Button
        type="button"
        size="xs"
        aria-labelledby={labelled("edit")}
        disabled={busy}
        onClick={() => {
          handlers.onEdit(live);
        }}
      >
        <span id={`${ids}-edit`}>{t("row.edit")}</span>
      </Button>
      {history}
      {live.passwordSetupPending && live.status === "active" ? (
        <Button
          type="button"
          size="xs"
          variant="neutral-outline"
          aria-labelledby={labelled("resend")}
          loading={loading("resend")}
          disabled={lockedFor("resend")}
          onClick={() => {
            handlers.onResend(live);
          }}
        >
          <span id={`${ids}-resend`}>{t("row.resend")}</span>
        </Button>
      ) : null}
      <StatusButton
        user={live}
        labelId={labelled("status")}
        textId={`${ids}-status`}
        {...handlers}
        loading={loading(live.status === "active" ? "disable" : "enable")}
        locked={lockedFor(live.status === "active" ? "disable" : "enable")}
      />
      {live.status === "inactive" ? (
        <Button
          type="button"
          size="xs"
          variant="error-soft"
          aria-labelledby={labelled("delete")}
          loading={loading("delete")}
          disabled={lockedFor("delete")}
          onClick={() => {
            handlers.onDelete(live);
          }}
        >
          <span id={`${ids}-delete`}>{t("row.delete")}</span>
        </Button>
      ) : null}
    </div>
  );
}

/** Props of {@link HistoryButton}. */
interface HistoryButtonProps {
  /** The row's account, deleted or not. */
  user: ManagedUserData;
  /** Opens the change history panel. */
  onHistory: (user: ManagedUserData) => void;
}

/** The icon-only change history button, named with the row's name or DL-10. */
function HistoryButton({ user, onHistory }: HistoryButtonProps) {
  const { t } = useTranslation("admin");
  const name = t("row.history", { name: accountLabel(user, t) });
  return (
    <Button
      type="button"
      size="xs"
      variant="info-soft"
      aria-label={name}
      title={name}
      onClick={() => {
        onHistory(user);
      }}
    >
      <History aria-hidden="true" />
    </Button>
  );
}

/** Props of {@link StatusButton}. */
interface StatusButtonProps extends RowHandlers {
  /** The row's account, not deleted. */
  user: LiveUser;
  /** The ids that name the button: its text and the row's name. */
  labelId: string;
  /** The id of the button's own text. */
  textId: string;
  /** This button's request is in flight. */
  loading: boolean;
  /** Another action of this row is in flight. */
  locked: boolean;
}

/** 停用 (or the Seeder's explained, inert 停用) for an active account; 啟用 otherwise. */
function StatusButton({ user, labelId, textId, loading, locked, ...handlers }: StatusButtonProps) {
  const { t } = useTranslation("admin");

  if (user.status === "inactive") {
    return (
      <Button
        type="button"
        size="xs"
        variant="success-soft"
        aria-labelledby={labelId}
        loading={loading}
        disabled={locked}
        onClick={() => {
          handlers.onEnable(user);
        }}
      >
        <span id={textId}>{t("row.enable")}</span>
      </Button>
    );
  }
  if (user.isSeeder) {
    return (
      <Button
        type="button"
        size="xs"
        variant="error-soft"
        aria-disabled="true"
        aria-label={t("row.seederProtected")}
        title={t("row.seederProtected")}
      >
        {t("row.disable")}
      </Button>
    );
  }
  return (
    <Button
      type="button"
      size="xs"
      variant="error-soft"
      aria-labelledby={labelId}
      disabled={locked}
      onClick={() => {
        handlers.onDisable(user);
      }}
    >
      <span id={textId}>{t("row.disable")}</span>
    </Button>
  );
}
