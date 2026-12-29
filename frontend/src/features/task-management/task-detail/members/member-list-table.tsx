import { useTranslation } from "react-i18next";

import type { TaskMemberData } from "@/api/generated/label-suite.schemas";
import { SortableHead } from "@/components/list-controls/sortable-head";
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
/** The columns that sort the list, with the names the URL and the API have for them. */
const SORT_KEYS: Partial<Record<(typeof COLUMNS)[number], string>> = {
  name: "name",
  reviewLoad: "review_load",
  joinedAt: "joined_at",
  lastActivity: "last_active",
};
/** The head row has the tint and the line here, so its cells have none (member-list-sorting ui-design §元件樹). */
const TABLE =
  "min-w-90 whitespace-normal md:min-w-160 md:whitespace-nowrap [&_td]:px-3.5 [&_th]:px-3.5 [&_th]:border-b-0 [&_th]:bg-transparent";

/** Props of {@link MemberListTable}. */
export interface MemberListTableProps {
  /** The page's rows in the backend's order, project leaders first. */
  rows: readonly TaskMemberData[];
  /** True while another page or order is on its way; the old rows stay. */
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

/** The eight heads; four of them sort the list. */
function MemberListHeads() {
  const { t } = useTranslation("taskDetail");

  return (
    <DataTableHeader>
      <DataTableRow className="border-border last:border-b">
        {COLUMNS.map((column) => {
          const sortKey = SORT_KEYS[column];
          return sortKey === undefined ? (
            <DataTableHead key={column}>{t(`members.list.columns.${column}`)}</DataTableHead>
          ) : (
            <SortableHead key={column} column={sortKey} />
          );
        })}
      </DataTableRow>
    </DataTableHeader>
  );
}

/**
 * The member list (ui-design §元件樹 MemberListTable; spec task-members 「成員清單
 * 欄位」「審核負荷對標記員顯示破折號」「邀請中的人只能重寄或移除」「同一人兩個角色
 * 各一列」): eight columns, four of which sort the list from their heads; one row per membership or invitation, so one person with two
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
    <DataTable label={t("members.list.tableLabel")} busy={busy} sortable className={TABLE}>
      <MemberListHeads />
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
