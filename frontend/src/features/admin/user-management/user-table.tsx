import { useId } from "react";
import { useTranslation } from "react-i18next";

import type { ManagedUserData } from "@/api/generated/label-suite.schemas";
import { Badge } from "@/components/ui/badge";
import { SortableHead } from "@/components/list-controls/sortable-head";
import {
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableHead,
  DataTableHeader,
  DataTableRow,
} from "@/components/ui/data-table";
import { formatLocalDate } from "@/lib/date";

import { accountLabel } from "../deleted-user-label";
import type { PendingRow } from "./use-user-actions";
import { USER_COLUMNS } from "./user-columns";
import { UserRowActions, type RowHandlers } from "./user-row-actions";
import { UserSkeletonRows } from "./user-table-skeleton";

/** Props of {@link UserTable}. */
export interface UserTableProps extends RowHandlers {
  /** This page's accounts, or null for the skeleton rows. */
  users: readonly ManagedUserData[] | null;
  /** A read is on the way; the rows shown are the previous answer or the skeleton. */
  busy: boolean;
  /** The row action in flight, or null. */
  pending: PendingRow | null;
}

/**
 * The account table (user-management ui-design §元件樹 UserTable; spec 06-01
 * §帳號列表, §資料欄位): the name, the Email and the creation date sort the
 * list from their heads. The columns are name, Email, system role, status, creation date in
 * the device's time zone, and the row actions. Roles and statuses are screen
 * words, never the API values (E-6). 「信未寄出」 follows the backend's
 * `setupMailUnsent` alone; the page never works the condition out itself.
 * 已刪除 shares 停用's neutral badge and is told apart by its words.
 */
export function UserTable({ users, busy, pending, ...handlers }: UserTableProps) {
  const { t } = useTranslation("admin");

  return (
    // The head row has the tint here, so its cells have none (user-list-controls design D7).
    <DataTable label={t("table.label")} busy={busy} sortable className="[&_th]:bg-transparent">
      <DataTableHeader>
        <DataTableRow>
          {USER_COLUMNS.map((column) => {
            if (column === "name" || column === "email")
              return <SortableHead key={column} column={column} />;
            if (column === "createdAt") return <SortableHead key={column} column="created_at" />;
            return <DataTableHead key={column}>{t(`table.${column}`)}</DataTableHead>;
          })}
        </DataTableRow>
      </DataTableHeader>
      <DataTableBody>
        {users === null ? (
          <UserSkeletonRows />
        ) : (
          users.map((user) => <UserRow key={user.id} user={user} pending={pending} {...handlers} />)
        )}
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

/**
 * One account's row. A deleted account shows DL-10 in regular weight and
 * secondary text, and 「—」 for its Email (account-deletion ui-design §元件樹
 * UserRow; spec 06-01 S71); it never reads the name or Email.
 */
function UserRow({ user, pending, ...handlers }: UserRowProps) {
  const { t } = useTranslation("admin");
  const nameId = useId();
  const deleted = user.status === "deleted";

  return (
    <DataTableRow data-user-id={user.id}>
      <DataTableCell id={nameId} muted={deleted} className={deleted ? undefined : "font-semibold"}>
        {accountLabel(user, t)}
      </DataTableCell>
      <DataTableCell muted>{deleted ? "—" : user.email}</DataTableCell>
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
