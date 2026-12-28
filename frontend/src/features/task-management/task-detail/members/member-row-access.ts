/**
 * Which actions a row of the member list offers (task-members-settings design
 * D13; ui-design §成員操作的狀態; spec task-members 「成員管理分頁由上而下是加入
 * 成員、成員清單與審核指派」「最後一位啟用中的專案負責人不能停用或移除」; spec
 * task-invitations 「重寄邀請的畫面」). Pure: the row's status, `lastActiveLeader`
 * and whether mail can be sent from the overview read, and
 * `viewer.canManageMembers` from the task read. Hiding or blocking a button
 * never stands in for the backend's refusal.
 */
import type { TaskMemberData } from "@/api/generated/label-suite.schemas";

/** What a missing value shows. */
export const NO_VALUE = "—";

/** How one button shows: usable, shown but blocked with a reason, or absent. */
export type MemberButtonState = "available" | "blocked" | "hidden";

/** 「停用」 or 「啟用」, or none for an invitation, which has 「重寄邀請」 instead. */
export type MemberToggle = "disable" | "enable" | "none";

/** The actions of one row. */
export interface MemberRowAccess {
  /** 「移除」, on the left. */
  remove: MemberButtonState;
  /** Whether the row has 「停用」 or 「啟用」. */
  toggle: MemberToggle;
  /** How that button shows. */
  toggleState: MemberButtonState;
  /** 「重寄邀請」, on the right of an invitation. */
  resend: MemberButtonState;
  /** Why buttons are blocked: every one of the row, or 「重寄邀請」 alone; null when none is. */
  reason: "lastLeader" | "noMail" | null;
}

const NONE: MemberRowAccess = {
  remove: "hidden",
  toggle: "none",
  toggleState: "hidden",
  resend: "hidden",
  reason: null,
};

/**
 * The actions `row` offers.
 *
 * @param row The row's status, and whether it is the last active project leader.
 * @param canManageMembers The caller's member management cell.
 * @param invitationAvailable Whether the platform can send mail.
 */
export function memberRowAccess(
  row: Pick<TaskMemberData, "status" | "lastActiveLeader">,
  canManageMembers: boolean,
  invitationAvailable: boolean,
): MemberRowAccess {
  if (!canManageMembers) return NONE;
  if (row.status === "invited" || row.status === "invitation_expired") {
    return invitationAvailable
      ? { ...NONE, remove: "available", resend: "available" }
      : { ...NONE, remove: "available", resend: "blocked", reason: "noMail" };
  }
  if (row.status === "disabled") {
    return { ...NONE, remove: "available", toggle: "enable", toggleState: "available" };
  }
  if (row.lastActiveLeader) {
    return {
      ...NONE,
      remove: "blocked",
      toggle: "disable",
      toggleState: "blocked",
      reason: "lastLeader",
    };
  }
  return { ...NONE, remove: "available", toggle: "disable", toggleState: "available" };
}

/** The ids of one row's buttons and reason line, so focus can return to them. */
export function memberRowIds(
  rowId: string,
): Record<"remove" | "toggle" | "resend" | "reason", string> {
  return {
    remove: `member-${rowId}-remove`,
    toggle: `member-${rowId}-toggle`,
    resend: `member-${rowId}-resend`,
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
