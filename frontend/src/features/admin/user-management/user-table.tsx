import { useId } from "react";
import { useTranslation } from "react-i18next";

import type { ManagedUserData } from "@/api/generated/label-suite.schemas";
import { Badge } from "@/components/ui/badge";
import {
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableHead,
  DataTableHeader,
  DataTableRow,
} from "@/components/ui/data-table";
import { formatLocalDate } from "@/lib/date";

import type { PendingRow } from "./use-user-actions";
import { USER_COLUMNS } from "./user-columns";
import { UserRowActions, type RowHandlers } from "./user-row-actions";

/** Props of {@link UserTable}. */
export interface UserTableProps extends RowHandlers {
  /** This page's accounts, newest first. */
  users: readonly ManagedUserData[];
  /** A newer read is on the way; the rows shown are the previous answer. */
  busy: boolean;
  /** The row action in flight, or null. */
  pending: PendingRow | null;
}

/**
 * The account table (user-management ui-design §元件樹 UserTable; spec 06-01
 * §帳號列表, §資料欄位): name, Email, system role, status, creation date in
 * the device's time zone, and the row actions. Roles and statuses are screen
 * words, never the API values (E-6). 「信未寄出」 follows the backend's
 * `setupMailUnsent` alone; the page never works the condition out itself.
 */
export function UserTable({ users, busy, pending, ...handlers }: UserTableProps) {
  const { t } = useTranslation("admin");

  return (
    <DataTable label={t("table.label")} busy={busy}>
      <DataTableHeader>
        <DataTableRow>
          {USER_COLUMNS.map((column) => (
            <DataTableHead key={column}>{t(`table.${column}`)}</DataTableHead>
          ))}
        </DataTableRow>
      </DataTableHeader>
      <DataTableBody>
        {users.map((user) => (
          <UserRow key={user.id} user={user} pending={pending} {...handlers} />
        ))}
      </DataTableBody>
    </DataTable>
  );
}

/** Props of {@link UserRow}. */
interface UserRowProps extends RowHandlers {
  /** The row's account. */
  user: ManagedUserData;
  /** The row action in flight, or null. */
  pending: PendingRow | null;
}

/** One account's row. */
function UserRow({ user, pending, ...handlers }: UserRowProps) {
  const { t } = useTranslation("admin");
  const nameId = useId();

  return (
    <DataTableRow data-user-id={user.id}>
      <DataTableCell id={nameId} className="font-semibold">
        {user.name}
      </DataTableCell>
      <DataTableCell muted>{user.email}</DataTableCell>
      <DataTableCell>
        <Badge variant={user.role === "super_admin" ? "role" : "success"}>
          {t(`roles.${user.role}`)}
        </Badge>
      </DataTableCell>
      <DataTableCell>
        <span className="inline-flex items-center gap-(--space-xs)">
          <Badge variant={user.status === "active" ? "success" : "neutral"}>
            {t(`statuses.${user.status}`)}
          </Badge>
          {user.setupMailUnsent ? (
            <Badge variant="warning" title={t("row.mailUnsentHint")}>
              {t("row.mailUnsent")}
            </Badge>
          ) : null}
        </span>
      </DataTableCell>
      <DataTableCell muted>{formatLocalDate(user.createdAt)}</DataTableCell>
      <DataTableCell>
        <UserRowActions user={user} nameId={nameId} pending={pending} {...handlers} />
      </DataTableCell>
    </DataTableRow>
  );
}
