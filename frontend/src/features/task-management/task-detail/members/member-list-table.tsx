import { useTranslation } from "react-i18next";

import type { TaskMemberData } from "@/api/generated/label-suite.schemas";
import { TaskRoleBadge } from "@/components/task-role-badge";
import {
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableHead,
  DataTableHeader,
  DataTableRow,
} from "@/components/ui/data-table";
import { formatLocalDateTime } from "@/lib/date";

import { NO_VALUE, memberDisplayName, memberRowAccess } from "./member-row-access";
import { MemberRowActions, type MemberRowBusy } from "./member-row-actions";
import { MemberStatusBadge } from "./member-status-badge";

const COLUMNS = [
  "name",
  "email",
  "taskRole",
  "reviewLoad",
  "status",
  "joinedAt",
  "lastActivity",
  "actions",
] as const;
const TABLE =
  "min-w-90 whitespace-normal md:min-w-160 md:whitespace-nowrap [&_td]:px-(--space-md) [&_th]:px-(--space-md)";

/** Props of {@link MemberListTable}. */
export interface MemberListTableProps {
  /** The page's rows, project leaders first (the backend's order). */
  rows: readonly TaskMemberData[];
  /** True while another page is on its way; the old rows stay. */
  busy: boolean;
  /** `viewer.canManageMembers`. */
  canManageMembers: boolean;
  /** Whether the platform can send mail; without it 「重寄邀請」 is blocked. */
  invitationAvailable: boolean;
  /** The row and button waiting for an answer. */
  pending: { rowId: string; button: Exclude<MemberRowBusy, null> } | null;
  /** The ids of the rows whose invitation is being sent again. */
  resending: ReadonlySet<string>;
  /** 「移除」 on a row. */
  onRemove: (row: TaskMemberData) => void;
  /** 「停用」 or 「啟用」 on a row. */
  onToggle: (row: TaskMemberData) => void;
  /** 「重寄邀請」 on a row. */
  onResend: (row: TaskMemberData) => void;
}

/**
 * The member list (ui-design §元件樹 MemberListTable; spec task-members 「成員清單
 * 欄位」「審核負荷對標記員顯示破折號」「邀請中的人只能重寄或移除」「同一人兩個角色
 * 各一列」): eight columns; one row per membership or invitation, so one person with two
 * roles has two rows; an invitation shows its Email as the name; the review
 * load only for reviewers and `—` otherwise; the role is a label, never a
 * control. It scrolls sideways inside its own frame.
 */
export function MemberListTable({
  rows,
  busy,
  canManageMembers,
  invitationAvailable,
  pending,
  resending,
  onRemove,
  onToggle,
  onResend,
}: MemberListTableProps) {
  const { t } = useTranslation("taskDetail");
  const roleName = (role: TaskMemberData["taskRole"]) => t(`taskRole.${role}`, { ns: "common" });
  const nameOf = (row: TaskMemberData) =>
    memberDisplayName(row, (code) => t("members.list.deletedUser", { code }));

  const reviewLoad = ({ reviewLoad: load }: TaskMemberData) =>
    load === null
      ? NO_VALUE
      : t("members.list.reviewLoad", { assigned: load.assigned, pending: load.pending });

  return (
    <DataTable label={t("members.list.tableLabel")} busy={busy} className={TABLE}>
      <DataTableHeader>
        <DataTableRow>
          {COLUMNS.map((column) => (
            <DataTableHead key={column}>{t(`members.list.columns.${column}`)}</DataTableHead>
          ))}
        </DataTableRow>
      </DataTableHeader>
      <DataTableBody>
        {rows.map((row) => {
          const name = nameOf(row);
          return (
            <DataTableRow key={`${row.kind}-${row.id}`}>
              {/* From lg the frame is wide enough for the prototype's desktop table, whose
                  long names and addresses wrap instead of pushing it past its frame. */}
              <DataTableCell className="font-semibold [overflow-wrap:anywhere] lg:whitespace-normal">
                {name}
              </DataTableCell>
              <DataTableCell muted className="[overflow-wrap:anywhere] lg:whitespace-normal">
                {row.email ?? NO_VALUE}
              </DataTableCell>
              <DataTableCell>
                <TaskRoleBadge role={row.taskRole} label={roleName(row.taskRole)} />
              </DataTableCell>
              <DataTableCell>{reviewLoad(row)}</DataTableCell>
              <DataTableCell>
                <MemberStatusBadge status={row.status} />
              </DataTableCell>
              <DataTableCell muted>{formatLocalDateTime(row.joinedAt)}</DataTableCell>
              <DataTableCell muted>
                {row.lastActivityAt === null ? NO_VALUE : formatLocalDateTime(row.lastActivityAt)}
              </DataTableCell>
              <DataTableCell>
                <MemberRowActions
                  rowId={row.id}
                  label={{ name, role: roleName(row.taskRole) }}
                  access={memberRowAccess(row, canManageMembers, invitationAvailable)}
                  busy={pending?.rowId === row.id ? pending.button : null}
                  resending={resending.has(row.id)}
                  onRemove={() => {
                    onRemove(row);
                  }}
                  onToggle={() => {
                    onToggle(row);
                  }}
                  onResend={() => {
                    onResend(row);
                  }}
                />
              </DataTableCell>
            </DataTableRow>
          );
        })}
      </DataTableBody>
    </DataTable>
  );
}
