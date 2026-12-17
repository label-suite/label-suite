/**
 * Which actions a row of the member list offers (task-members-settings design
 * D13; ui-design §成員操作的狀態; spec task-members 「成員管理分頁由上而下是加入
 * 成員、目前成員清單與審核指派」「最後一位啟用中的專案負責人不能停用或移除」).
 * Pure: the row's status and `lastActiveLeader` from the overview read, and
 * `viewer.canManageMembers` from the task read. Hiding or blocking a button
 * never stands in for the backend's refusal.
 */
import type { TaskMemberData } from "@/api/generated/label-suite.schemas";

/** What a missing value shows. */
export const NO_VALUE = "—";

/** How one button shows: usable, shown but blocked with a reason, or absent. */
export type MemberButtonState = "available" | "blocked" | "hidden";

/** The second button of a row: 「停用」 or 「啟用」, or none for an invitation. */
export type MemberToggle = "disable" | "enable" | "none";

/** The actions of one row. */
export interface MemberRowAccess {
  /** 「移除」, on the left. */
  remove: MemberButtonState;
  /** Which second button the row has. */
  toggle: MemberToggle;
  /** How the second button shows. */
  toggleState: MemberButtonState;
  /** Why the buttons are blocked; null when they are not. */
  reason: "lastLeader" | null;
}

const NONE: MemberRowAccess = {
  remove: "hidden",
  toggle: "none",
  toggleState: "hidden",
  reason: null,
};

/** The actions `row` offers to a caller whose member management cell is `canManageMembers`. */
export function memberRowAccess(
  row: Pick<TaskMemberData, "status" | "lastActiveLeader">,
  canManageMembers: boolean,
): MemberRowAccess {
  if (!canManageMembers) return NONE;
  if (row.status === "invited") {
    return { remove: "available", toggle: "none", toggleState: "hidden", reason: null };
  }
  if (row.status === "disabled") {
    return { remove: "available", toggle: "enable", toggleState: "available", reason: null };
  }
  if (row.lastActiveLeader) {
    return { remove: "blocked", toggle: "disable", toggleState: "blocked", reason: "lastLeader" };
  }
  return { remove: "available", toggle: "disable", toggleState: "available", reason: null };
}

/** The ids of one row's buttons and reason line, so focus can return to them. */
export function memberRowIds(rowId: string): { remove: string; toggle: string; reason: string } {
  return {
    remove: `member-${rowId}-remove`,
    toggle: `member-${rowId}-toggle`,
    reason: `member-${rowId}-reason`,
  };
}

/**
 * The name a row shows: an invitation's Email, the account's name, or the
 * deleted account's code through `deleted` — never blank.
 */
export function memberDisplayName(
  row: Pick<TaskMemberData, "kind" | "name" | "email" | "deletedCode">,
  deleted: (code: string) => string,
): string {
  if (row.kind === "invitation") return row.email ?? NO_VALUE;
  return row.name ?? deleted(row.deletedCode ?? "");
}
